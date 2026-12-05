"""New-version notice acceptance on a disposable DB (no hosted traffic). The served build ID is
changed by answering /version.json with a different ID; the page must show the English notice
without stealing focus, keep it dismissed for the session, never auto-reload, and stay silent
(no console errors) while offline. Runs as a guest and as a signed-in admin."""
import asyncio, json, sys, shutil
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, APP
from playwright.async_api import async_playwright

OUT = Path('/tmp/browser/version-notice')
TEXT = 'A new version of Tech Radar is available.'

async def main():
    shutil.rmtree(OUT, ignore_errors=True); OUT.mkdir(parents=True)
    seed_users()
    backend = FakeBackend(); srv = backend.serve()
    async def ws(route):
        if route.url.startswith(APP.replace('http', 'ws')): route.connect_to_server()
        else: await route.close()
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            for who in ('guest', 'admin'):
                ctx = await browser.new_context(viewport={'width': 1280, 'height': 1800})
                await ctx.route('**/*', backend.handle); await ctx.route_web_socket('**/*', ws)
                served = {'id': None}  # None = pass through to the real build ID
                async def version(route):
                    if served['id'] is None: await route.continue_()
                    elif served['id'] == 'ABORT': await route.abort('internetdisconnected')
                    else: await route.fulfill(status=200, content_type='application/json', body=json.dumps({'buildId': served['id']}))
                await ctx.route('**/version.json', version)
                page = await ctx.new_page(); errors = []; loads = []
                page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
                page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' else None)
                page.on('load', lambda: loads.append(1))
                # Resource errors from the blocked-outbound fixture and the offline window belong to
                # other requests; the notice's own request must never fail or log.
                vfail = []
                page.on('requestfailed', lambda r: vfail.append(r.url) if 'version.json' in r.url and served['id'] != 'ABORT' else None)
                page.on('response', lambda r: vfail.append(f'{r.status} {r.url}') if 'version.json' in r.url and r.status >= 400 else None)
                await page.goto(APP + '/auth', wait_until='domcontentloaded')
                if who == 'admin':
                    await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS['admin']))
                await page.goto(APP + '/technologies', wait_until='domcontentloaded')
                await page.wait_for_selector('main', timeout=45000); await page.wait_for_timeout(2500)
                real = await page.evaluate('fetch("/version.json",{cache:"no-store"}).then(r=>r.json())')
                assert real.get('buildId') and set(real) == {'buildId'}, real
                banner = page.locator('[data-new-version-banner]')
                # Same ID: focus check shows nothing.
                await page.evaluate('window.dispatchEvent(new Event("focus"))'); await page.wait_for_timeout(800)
                assert await banner.count() == 0, who
                # Offline. Full browser offline mode would make the dev server's live-reload client
                # reload into an error page, so it is simulated in two parts: (1) navigator.onLine
                # false skips the request entirely; (2) a network failure of /version.json is silent.
                # Go offline first, then let any check already in flight settle before listening:
                # the admin page's failed calls trigger throttled checks, and one could start just
                # before the switch (CI saw exactly that request).
                seen = []
                await page.evaluate("Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false})")
                await page.wait_for_timeout(1000)
                page.on('request', lambda r: seen.append(r.url) if 'version.json' in r.url else None)
                n_loads = len(loads)
                await page.wait_for_timeout(31000)  # past the 30 s gap
                await page.evaluate('window.dispatchEvent(new Event("focus"))'); await page.wait_for_timeout(800)
                assert not seen, ('request while offline', seen, 'page loads', len(loads) - n_loads, page.url)
                await page.evaluate("delete navigator.onLine")
                served['id'] = 'ABORT'
                await page.evaluate('window.dispatchEvent(new Event("focus"))'); await page.wait_for_timeout(1500)
                served['id'] = None
                assert await banner.count() == 0, who
                # Typing in progress: the notice must not take focus.
                # A plain text field stands in for any form the user is filling in.
                await page.evaluate('''()=>{const i=document.createElement("input");i.id="vn-typing";i.setAttribute("aria-label","typing probe");i.style.cssText="position:fixed;top:120px;left:20px;z-index:99";document.body.appendChild(i)}''')
                box = page.locator('#vn-typing')
                await box.click(); await box.type('kub')
                served['id'] = 'new-build-0002'
                # Other checks (e.g. after a failed call) may have just run; the 30 s gap then defers
                # the focus check, so keep regaining focus for up to 75 s.
                for _ in range(15):
                    await page.wait_for_timeout(5000)
                    await page.evaluate('window.dispatchEvent(new Event("focus"))')
                    if await banner.count(): break
                try:
                    await banner.wait_for(timeout=5000)
                except Exception:
                    await page.screenshot(path=str(OUT / f'{who}-no-banner.png'))
                    print('DEBUG served', await page.evaluate('fetch("/version.json",{cache:"no-store"}).then(r=>r.text()).catch(e=>String(e))'), 'online', await page.evaluate('navigator.onLine'), errors[-5:], flush=True)
                    raise
                assert await banner.get_attribute('role') == 'status'
                assert (await banner.inner_text()).strip().startswith(TEXT)
                assert await page.evaluate('document.activeElement && document.activeElement.tagName') == 'INPUT'
                await box.type('ernetes')
                assert 'kubernetes' in (await box.input_value()).lower()
                await banner.get_by_role('button', name='Reload', exact=True).wait_for()
                await page.screenshot(path=str(OUT / f'{who}-banner.png'))
                n = len(loads); await page.wait_for_timeout(2000); assert len(loads) == n, 'auto-reload'
                # Dismiss lasts for the session (survives a reload).
                await banner.get_by_role('button', name='Dismiss new version notice').click()
                assert await banner.count() == 0
                await page.reload(wait_until='domcontentloaded'); await page.wait_for_timeout(3000)
                await page.evaluate('window.dispatchEvent(new Event("focus"))'); await page.wait_for_timeout(1500)
                assert await banner.count() == 0, 'dismissal not kept'
                # The isolated app has no hosted assets (e.g. the help mascot model); unrelated to the notice.
                errors = [e for e in errors if not e.startswith('console: Failed to load resource') and '/__l5e/assets-v1/' not in e]
                assert not errors, (who, errors)
                assert not vfail, (who, vfail)
                print('PASS', who, flush=True)
                await ctx.close()
            await browser.close()
    finally:
        srv.shutdown()
    print('version-notice browser acceptance passed')

asyncio.run(main())
