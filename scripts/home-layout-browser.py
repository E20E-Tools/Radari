"""Current Entry/Radar builder acceptance on its own disposable DB; no hosted writes.
Hidden legacy Welcome data is retained and covered by home-layout.db.test.ts.
"""
import asyncio, json, sys, shutil
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, literal, APP, claims_for
from playwright.async_api import async_playwright, expect

OUT = Path('/tmp/browser/home-layout-isolated')

async def main():
    # This script owns these artifacts and its DB exclusively.
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    seed_users()
    backend = FakeBackend()
    original = backend.answer
    def answer(method, path, headers, raw):
        route = urlparse(path).path
        if route in ('/rest/v1/rpc/home_layout_read', '/rest/v1/rpc/home_layout_save'):
            user = backend.caller(headers)
            if not user: return 401, {'message': 'Unauthorized'}, {}
            data = json.loads(raw or '{}')
            if route.endswith('read'):
                result = sql('select public.home_layout_read()', claims_for(user), 'authenticated')
            else:
                args = ','.join([
                    literal(json.dumps(data['_layout'])) + '::jsonb',
                    'NULL' if data.get('_expected') is None else literal(data['_expected']) + '::timestamptz',
                    literal(data['_action']),
                    'NULL' if not data.get('_version') else literal(data['_version']),
                    'NULL' if not data.get('_confirmation') else literal(data['_confirmation'])])
                result = sql(f'select public.home_layout_save({args})', claims_for(user), 'authenticated')
            return 200, result, {}
        return original(method, path, headers, raw)
    backend.answer = answer
    srv = backend.serve()
    errors = []
    async def ws(route):
        if route.url.startswith(APP.replace('http', 'ws')): route.connect_to_server()
        else: await route.close()
    def stored(): return sql("select value from public.radar_config where key='homeLayout'")
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            ctx = await browser.new_context(viewport={'width': 1280, 'height': 1800})
            await ctx.route('**/*', backend.handle)
            await ctx.route_web_socket('**/*', ws)
            page = await ctx.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            try:
                await page.goto(APP + '/auth', wait_until='domcontentloaded')
                await page.evaluate('s=>{localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s));localStorage.setItem("radar-lang","en")}', backend.issue(USERS['admin']))
                await page.goto(APP + '/manage?section=home-page', wait_until='domcontentloaded')
                save = page.get_by_role('button', name='Save draft', exact=True)
                await expect(save).to_be_enabled(timeout=90000)
                assert await page.get_by_role('group', name='Screen', exact=True).get_by_role('button', name='Welcome', exact=True).count() == 0
                await page.get_by_label('Add block', exact=True).select_option('heading')
                await page.get_by_label('title', exact=True).fill('Isolated home heading')
                await save.click()
                await page.get_by_text('Draft saved — visitors are unchanged.', exact=True).wait_for()
                assert stored()['published'] is None
                draft = stored()['draft']
                assert draft['screens']['entry']['blocks'][-1]['props']['title'] == 'Isolated home heading'
                assert 'welcome' in draft['screens']
                await page.reload(wait_until='domcontentloaded')
                await expect(save).to_be_enabled(timeout=90000)
                assert stored()['draft'] == draft
                await page.get_by_role('button', name='Publish', exact=True).click()
                await page.get_by_role('button', name='Publish layout', exact=True).click()
                await page.get_by_text('Home layout published.', exact=True).last.wait_for()
                published = stored()['published']
                assert published == draft
                projection = sql("select value from public.radar_config_public() where key='homeLayout'", {}, 'anon')
                assert projection == published and 'history' not in projection and 'draft' not in projection
                print('PASS draft/reload/publish/private metadata/public read-back', flush=True)
                await page.get_by_role('button', name='Toggle visibility entry-title', exact=True).click()
                assert await page.locator('[data-home-block="entry-title"]').count() == 0
                await page.get_by_role('button', name='Toggle visibility entry-title', exact=True).click()
                await page.get_by_role('button', name='Delete entry-title', exact=True).click()
                await page.get_by_text('Removed blocks (1)', exact=True).click()
                await page.get_by_role('button', name='Restore', exact=True).click()
                assert await page.locator('[data-home-block="entry-title"]').count() == 1
                await page.get_by_role('button', name='Move up entry-title', exact=True).click()
                await page.get_by_role('button', name='Undo', exact=True).click()
                await page.get_by_role('button', name='Redo', exact=True).click()
                await page.get_by_role('button', name='Discard', exact=True).click()
                async def reset():
                    await page.get_by_role('button', name='Reset to default layout', exact=True).click()
                    await page.get_by_label('Reset confirmation').fill('RESET')
                    await page.get_by_role('button', name='Reset layout', exact=True).click()
                    # The dialog closes once the reset is saved; a cold dev server compiles that
                    # server function first, which took over 5 s on Windows (2 Dec 2026).
                    await expect(page.get_by_label('Reset confirmation')).to_have_count(0, timeout=30000)
                    await expect(save).to_be_enabled()
                await reset()
                assert sql("select to_jsonb(value->'published'=public.home_layout_default()) from public.radar_config where key='homeLayout'") is True
                await page.get_by_role('button', name='History', exact=True).click()
                await page.get_by_role('button', name='Restore', exact=True).last.click()
                await page.get_by_role('button', name='Confirm', exact=True).click()
                await expect(page.get_by_role('dialog', name='Published versions')).to_have_count(0)
                for _ in range(100):
                    if stored()['published'] == published: break
                    await asyncio.sleep(0.1)
                assert stored()['published'] == published
                assert sql("select count(*) from public.admin_activity where action in ('home_layout.publish','home_layout.reset','home_layout.restore')") == 3
                await reset()
                print('PASS visibility/removed tray/reorder/undo/redo/reset/history/audit', flush=True)
                for screen in ('Entry', 'Radar'):
                    await page.get_by_role('group', name='Screen', exact=True).get_by_role('button', name=screen, exact=True).click()
                    for device, width in (('desktop', 1280), ('tablet', 768), ('mobile', 375)):
                        await page.set_viewport_size({'width': width, 'height': 1800})
                        await page.get_by_label('Device preview', exact=True).select_option(device)
                        if width < 1280:
                            await page.get_by_role('button', name='Canvas' if width >= 768 else 'Read-only preview', exact=True).click()
                        await expect(page.get_by_label('Live home canvas', exact=True)).to_be_visible()
                        for dark in (False, True):
                            toggle = page.get_by_role('button', name=__import__('re').compile('^(Dark|Light)$'))
                            if await toggle.get_attribute('aria-pressed') != str(dark).lower(): await toggle.click()
                            for rtl in (False,):  # English-only (LTR) since 2026-11-18
                                assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
                                await page.screenshot(path=str(OUT / f'{screen}-{device}-{dark}-{rtl}.png'))
                print('PASS 12 current Entry/Radar device/theme previews (LTR only), no overflow', flush=True)
                await page.set_viewport_size({'width':1280,'height':1800})
                await page.get_by_role('group', name='Screen', exact=True).get_by_role('button', name='Entry', exact=True).click()
                for kind in ('heading','text','button','image','card','stats','latest','callout','divider','spacer'):
                    await page.get_by_label('Add block', exact=True).select_option(kind)
                    await page.get_by_label('title', exact=True).fill('Styled ' + kind)
                    await page.get_by_label('text', exact=True).fill('Technology Radar styled content')
                    if kind == 'image':
                        await page.get_by_label('Image URL', exact=True).fill('/brand/logo-styletest123.png')
                        await page.get_by_label('Alt text', exact=True).fill('Technology image')
                    for field, value in (('background','#123456'),('color','#ffffff')):
                        await page.get_by_label(field + ' mode', exact=True).select_option('custom')
                        for mode in ('light','dark'):
                            control = page.get_by_label(field + ' ' + mode + ' hex', exact=True)
                            await control.fill(value); await control.press('Tab')
                    target = page.locator('.home-builder-preview [data-home-block]').last.locator(':scope > *').first
                    css = await target.evaluate('(e)=>{const s=getComputedStyle(e);return [s.backgroundColor,s.color]}')
                    assert css == ['rgb(18, 52, 86)','rgb(255, 255, 255)'], (kind, css)
                    await page.get_by_role('button', name='Discard', exact=True).click()
                print('PASS all ten custom root styles', flush=True)
                for role in ('editor','viewer'):
                    await page.goto(APP + '/auth', wait_until='domcontentloaded')
                    await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS[role]))
                    await page.goto(APP + '/manage?section=home-page', wait_until='domcontentloaded')
                    await page.locator('[data-settings-style]').wait_for()
                    await expect(page.get_by_role('heading', name='Home Page Builder', exact=True)).to_have_count(0)
                print('PASS editor/viewer actual page gates', flush=True)
            except BaseException:
                await page.screenshot(path=str(OUT / 'failure.png'))
                raise
            finally:
                # One handler owns each route. Drain before disposing the context.
                await ctx.unroute_all(behavior='wait')
                await ctx.close()
                await browser.close()
    finally:
        srv.shutdown(); srv.server_close()
    assert not errors, errors
    assert not backend.foreign, backend.foreign
    print('Home builder isolated browser acceptance passed', flush=True)

asyncio.run(main())
