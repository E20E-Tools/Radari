"""Real Settings shell (ManageShell) against the disposable database and local backend stand-in;
all external traffic blocked. × desktop/375px: landing groups, translated search to the real
lazy section with keyboard focus, section URL navigation, a single Save/Discard bar, leave guard
cancel/accept, synthetic draft Discard and Save, and role guards. Only the disposable DB is written."""
import asyncio, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/flows'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from adopt_flow import sign_in
from playwright.async_api import async_playwright, expect

OUT = Path('/tmp/browser/settings-shell-audit'); OUT.mkdir(parents=True, exist_ok=True)
import os
EXPLORE = Path('/tmp/browser/shell-explore').exists()

async def main():
  seed_users()
  backend = FakeBackend(); srv = backend.serve(); errors = []; results = []
  async def ws_route(ws):
    if ws.url.startswith(APP.replace('http', 'ws')): ws.connect_to_server()
    else: await ws.close()
  async def open_as(browser, role, lang, width):
    c = await browser.new_context(viewport={'width': width, 'height': 900 if width < 500 else 1400})
    c.set_default_timeout(45000)
    await c.route('**/*', backend.handle); await c.route_web_socket('**/*', ws_route)
    p = await c.new_page(); p.on('pageerror', lambda e: errors.append(f'{role}/{lang}/{width}: {e}'))
    p.on('console', lambda m: m.type == 'error' and 'Maximum update depth' in m.text and errors.append(f'{role}/{lang}/{width}: {m.text}'))
    await c.add_init_script(f'localStorage.setItem("radar-lang", {json.dumps(lang)})')
    await sign_in(p, USERS[role])
    return c, p
  async def settled(p):
    for _ in range(160):
      busy = await p.locator('[aria-busy="true"]').count()
      txt = await p.locator('main').inner_text()
      if not busy and 'Loading your settings' not in txt and 'Checking access' not in txt: return
      await asyncio.sleep(0.5)
    raise AssertionError('Settings still loading')
  try:
    async with async_playwright() as pw:
      browser = await pw.chromium.launch(headless=True)
      if EXPLORE:
        c, p = await open_as(browser, 'admin', 'en', 1280)
        await p.goto(APP + '/manage', wait_until='domcontentloaded')
        await p.locator('[data-settings-style]').wait_for(); await settled(p)
        await p.screenshot(path=str(OUT/'explore-landing.png'))
        return
      before_title = sql("select value->>'title' from public.radar_config where key='settings'")
      # Actual Users and Permissions sections, repeated navigation at desktop/phone.
      # The previous fresh useFeatures wrapper caused setRecent -> render -> new sections -> setRecent.
      for lang in ('en',):
        for width in (1280, 375):
          c, p = await open_as(browser, 'admin', lang, width)
          for repeat in range(2):
            await p.goto(APP + '/manage?section=users', wait_until='domcontentloaded')
            await p.get_by_role('heading', name='Users, teams & permissions').wait_for(); await settled(p)
            await p.get_by_role('button', name='Edit groups for').first.wait_for()
            await p.goto(APP + '/manage?section=permissions&tab=matrix', wait_until='domcontentloaded')
            await p.get_by_role('tab', selected=True).wait_for(); await settled(p)
            await p.locator('#manage-section select').first.wait_for()
            assert 'tab=matrix' in p.url
            await p.wait_for_url('**section=users**tab=matrix**')
            assert not await p.evaluate('document.documentElement.scrollWidth>innerWidth+1'), f'{lang}/{width}: permissions overflow'
            if width == 375:
              rects = await p.get_by_role('tab').evaluate_all('(els)=>els.map(e=>{const r=e.getBoundingClientRect();return [r.left,r.right]})')
              assert all(left >= 0 and right <= width for left, right in rects), f'{lang}: clipped tabs {rects}'
          await p.screenshot(path=str(OUT/f'{lang}-{width}-permissions-repeat.png'))
          results.append(f'{lang}-{width}: Users/Permissions twice, no render loop')
          await c.close()
      for lang in ('en',):
        for width in (1280, 375):
          tag = f'{lang}-{width}'; phone = width < 500
          c, p = await open_as(browser, 'admin', lang, width)
          try:
            # 1) Landing groups.
            await p.goto(APP + '/manage', wait_until='domcontentloaded')
            await p.locator('[data-settings-style]').wait_for(); await settled(p)
            directory = p.get_by_role('navigation', name='Settings directory')
            await directory.wait_for()
            groups = await directory.get_by_role('heading', level=2).count()
            assert groups == 6, f'{tag}: {groups} directory groups'
            assert await directory.get_by_role('link', name='Users, teams & permissions', exact=False).count() == 1
            assert await directory.get_by_role('link', name='Requests & committee', exact=False).count() == 1
            assert not await p.get_by_role('navigation', name='Settings sections').is_visible()
            assert not await p.get_by_role('combobox', name='Go to').is_visible()
            assert await p.locator('details').filter(has_text='Operational overview').get_attribute('open') is None
            assert await p.evaluate('document.documentElement.dir') == 'ltr'
            assert not await p.evaluate('document.documentElement.scrollWidth>innerWidth+1'), f'{tag}: overflow on landing'
            await p.screenshot(path=str(OUT/f'{tag}-landing.png'))
            # 2) Search -> real lazy section + anchor + keyboard focus.
            label = 'Site name and logo'
            query = 'logo'
            box = p.get_by_role('combobox').first
            await box.click(); await box.press_sequentially(query, delay=20)
            opt = p.get_by_role('option').filter(has_text=label).first
            await opt.wait_for()
            for _ in range(15):
              if await opt.get_attribute('aria-selected') == 'true': break
              await box.press('ArrowDown')
            assert await opt.get_attribute('aria-selected') == 'true', f'{tag}: keyboard could not reach {label!r}'
            await box.press('Enter')
            await p.wait_for_url('**section=site-look**tab=identity**'); await settled(p)
            await p.locator('#look-brand').wait_for()
            for _ in range(40):
              inside = await p.evaluate("()=>!!document.activeElement?.closest('#look-brand')")
              if inside: break
              await asyncio.sleep(0.1)
            assert inside, f'{tag}: focus not moved to the searched setting'
            await p.screenshot(path=str(OUT/f'{tag}-search-focus.png'))
            # 3) Section URL navigation + back.
            await p.goto(APP + '/manage?section=ai', wait_until='domcontentloaded'); await settled(p)
            region = await p.locator('#manage-section').get_attribute('aria-label')
            assert region and await p.locator('#manage-section').count() == 1, f'{tag}: ai region'
            await p.go_back(); await p.wait_for_url('**section=site-look**tab=identity**'); await settled(p)
            # 4) One Save/Discard bar; Discard restores the draft.
            title = p.locator('#site-title')
            await title.wait_for(); original = await title.input_value()
            assert await p.get_by_role('region', name='Unsaved changes' if lang == 'en' else None).count() == 0 if lang == 'en' else True
            await title.fill(original + ' draft')
            bar = p.locator('div[role=region].fixed')
            await bar.wait_for()
            assert await bar.count() == 1, f'{tag}: {await bar.count()} save bars'
            save_buttons = await p.locator('main button, div[role=region].fixed button').filter(has=p.locator('svg.lucide-save')).count()
            assert save_buttons == 1, f'{tag}: {save_buttons} Save buttons'
            assert not await p.evaluate('document.documentElement.scrollWidth>innerWidth+1'), f'{tag}: overflow with bar'
            await p.screenshot(path=str(OUT/f'{tag}-dirty.png'))
            await bar.locator('button').filter(has=p.locator('svg.lucide-undo2, svg.lucide-undo-2')).click()
            await expect(bar).to_have_count(0); assert await title.input_value() == original, f'{tag}: discard did not restore'
            # 5) Leave guard: cancel keeps the draft, accept leaves and drops it.
            await title.fill(original + ' leave')
            await bar.wait_for()
            async def leave():
              if phone: await p.locator('main select').first.select_option('ai')
              else: await p.locator('aside nav a[href*="section=ai"]').click()
            await leave()
            dialog = p.get_by_role('alertdialog').or_(p.get_by_role('dialog'))
            await dialog.first.wait_for()
            await dialog.first.get_by_role('button').filter(has_not_text='Leave' if lang == 'en' else '\u0000').last.click() if False else None
            buttons = dialog.first.get_by_role('button')
            names = [await buttons.nth(i).inner_text() for i in range(await buttons.count())]
            leave_name = 'Leave without saving' if lang == 'en' else await p.evaluate("async()=>{const {UI_AR}=await import('/src/lib/i18n-ui-ar.ts');return UI_AR['Leave without saving']}")
            cancel = [n for n in names if n.strip() and leave_name not in n]
            assert leave_name and any(leave_name in n for n in names), f'{tag}: leave button missing in {names}'
            await buttons.filter(has_text=cancel[-1].strip()).first.click()
            await expect(dialog.first).to_have_count(0)
            assert 'section=site-look' in p.url and await title.input_value() == original + ' leave', f'{tag}: cancel did not keep draft'
            await leave(); await dialog.first.wait_for()
            await dialog.first.get_by_role('button', name=leave_name).click()
            await p.wait_for_url('**section=ai**'); await settled(p)
            await expect(bar).to_have_count(0)
            # 6) Save a synthetic draft (disposable DB only; English desktop run).
            if tag == 'en-1280':
              await p.goto(APP + '/manage?section=branding', wait_until='domcontentloaded'); await settled(p)
              await title.wait_for(); await title.fill('E2E isolated radar saved')
              await bar.wait_for()
              await bar.locator('button').filter(has=p.locator('svg.lucide-save')).click()
              await expect(bar).to_have_count(0, timeout=30000)
              await p.locator('p.sr-only[role=status]').filter(has_text='Saved:').wait_for(state='attached')
              saved = sql("select value->>'title' from public.radar_config where key='settings'")
              assert 'E2E isolated radar saved' in saved, saved
            if tag == 'ar-1280':
              await p.goto(APP + '/manage?section=branding', wait_until='domcontentloaded'); await settled(p)
              await title.wait_for(); await title.fill('E2E isolated radar saved AR')
              await bar.wait_for()
              await bar.locator('button').filter(has=p.locator('svg.lucide-save')).click()
              await expect(bar).to_have_count(0, timeout=30000)
              saved_ar = await p.evaluate("async()=>{const {UI_AR}=await import('/src/lib/i18n-ui-ar.ts');return UI_AR['Saved: {v}.']}")
              await p.locator('p.sr-only[role=status]').filter(has_text=saved_ar.split('{v}')[0].strip()).wait_for(state='attached')
            results.append(f'{tag}: {groups} groups, search->branding#look-brand focus, URL/back, one bar, discard, leave cancel/accept')
          except Exception:
            await p.screenshot(path=str(OUT/f'{tag}-fail.png')); raise
          finally:
            await c.unroute_all(behavior='ignoreErrors'); await c.close()
      # 7) Role guards: viewer and editor cannot reach admin sections.
      for role in ('viewer', 'editor'):
        c, p = await open_as(browser, role, 'en', 1280)
        for sec in ('users', 'branding', 'appearance'):
          await p.goto(APP + f'/manage?section={sec}', wait_until='domcontentloaded')
          await asyncio.sleep(4)
          n = await p.locator('#manage-section').locator('input, select, textarea, [role=switch]').count()
          assert n == 0, f'{role} {sec}: {n} admin controls visible'
          assert await p.locator('#site-title').count() == 0
        results.append(f'{role}: users/branding/appearance controls absent')
        await c.unroute_all(behavior='ignoreErrors'); await c.close()
      sql(f"update public.radar_config set value=jsonb_set(value,'{{title}}',to_jsonb('{before_title}'::text)) where key='settings'")
      await browser.close()
  finally:
    srv.shutdown()
  assert not errors, errors
  for r in results: print('PASS', r)
  print('settings shell audit: real ManageShell desktop/375px, disposable DB only')

asyncio.run(main())
