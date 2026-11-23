"""Synthetic-only history/trends acceptance. No provider or hosted data is reachable."""
import asyncio, json, re, sys, base64
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, literal, APP
from playwright.async_api import async_playwright

OUT=Path('/tmp/browser/history-trends'); OUT.mkdir(parents=True,exist_ok=True)
REPORT={'summary':'Synthetic weekly report','technologies':[{'ref':'docker','benefit':'Reproducible environments','currentState':'Mature platform','future':'Human review of new capabilities','radarSuitability':'Retain with review','suggestedRing':'adopt','ringReason':'Proven in projects','applications':['Build reproducible services']}]}

async def main():
  seed_users()
  sql("update public.feature_flags set enabled=true where key in ('ai','ai_trends','history','trends')")
  sql("insert into public.radar_items(id,data,sort) values('docker','{\"id\":\"docker\",\"name\":\"Docker\",\"ring\":\"adopt\",\"quadrant\":\"tools\",\"status\":\"new\",\"tags\":[],\"history\":[{\"date\":\"2025-01-01\",\"ring\":\"assess\"},{\"date\":\"2025-03-10\",\"ring\":\"trial\"}]}',1)")
  sql(f"update public.ai_trends_state set report={literal(json.dumps(REPORT))},updated_at='2026-11-01T12:00:00Z'")
  backend=FakeBackend(); srv=backend.serve(); errors=[]; refreshes=0
  try:
    async with async_playwright() as p:
      browser=await p.chromium.launch(headless=True)
      for width in [1280,390]:
        for role in ['admin','viewer']:
          context=await browser.new_context(viewport={'width':width,'height':1800 if width==1280 else 844})
          async def handle(route):
            nonlocal refreshes
            if route.request.method=='POST' and route.request.url.startswith(APP): print('POST',route.request.url,flush=True)
            if '__server' in route.request.url: print('FN',route.request.url.split('/')[-1],flush=True)
            if '/_serverFn/' in route.request.url and 'refreshAiTrendsNow' in base64.urlsafe_b64decode(route.request.url.split('/_serverFn/')[1].split('?')[0]+'===' ).decode():
              # Exercise UI success/failure with local persistence only, never invoke paid runner.
              refreshes+=1
              if refreshes%2:
                sql("update public.ai_trends_state set updated_at='2026-11-05T18:42:00Z'")
                await route.fulfill(status=200,content_type='application/json',body=json.dumps({'result':{'ok':True}}))
              else:
                await route.fulfill(status=200,content_type='application/json',body=json.dumps({'result':{'ok':False,'error':'Synthetic refresh failed; previous report retained.','code':'model_unpriced'}}))
              return
            await backend.handle(route)
          await context.route('**/*',handle)
          async def ws_route(ws):
            if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
            else: await ws.close()
          await context.route_web_socket('**/*',ws_route)
          page=await context.new_page(); page.on('pageerror',lambda e:errors.append(str(e)))
          await page.goto(APP+'/auth',wait_until='networkidle')
          await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS[role]))
          await page.goto(APP+'/history',wait_until='domcontentloaded')
          # History filters are now a period-length switch plus a slider (no Year/Month/Week menus).
          await page.get_by_role('radiogroup',name='Period length').wait_for(timeout=60000)
          await page.get_by_role('radio',name='Month',exact=True).click()
          slider=page.get_by_role('slider',name='Snapshot period')
          await slider.focus(); await page.keyboard.press('Home')
          first=await slider.get_attribute('aria-valuetext')
          await page.keyboard.press('ArrowRight')
          assert await slider.get_attribute('aria-valuetext')!=first
          await page.get_by_role('radio',name='Week',exact=True).click()
          await page.get_by_role('status').filter(has_text=re.compile(r'\d{4}-\d{2}-\d{2} – \d{4}-\d{2}-\d{2}')).first.wait_for()
          await page.screenshot(path=str(OUT/f'{width}-{role}-history.png'))
          assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
          await page.goto(APP+'/trends',wait_until='domcontentloaded')
          await page.get_by_role('heading',name='AI technology trends',exact=True).wait_for(timeout=60000)
          await page.screenshot(path=str(OUT/f'{width}-{role}-trends-before.png'))
          print('TRENDS',await page.locator('main').inner_text(),flush=True)
          try: await page.get_by_text('Synthetic weekly report',exact=True).wait_for(timeout=60000)
          except Exception:
            print('FAILED STATE',await page.locator('main').inner_text(), 'BACKEND',backend.log[-12:],flush=True)
            raise
          button=page.get_by_role('button',name='Refresh now',exact=True)
          if role=='admin':
            await button.click(); await page.get_by_text('5 November 2026',exact=False).wait_for(timeout=60000)
            await button.click(); await page.get_by_text('Synthetic refresh failed; previous report retained.',exact=True).wait_for(timeout=60000)
            assert await page.get_by_text('Synthetic weekly report',exact=True).is_visible()
          else: assert await button.count()==0
          await page.screenshot(path=str(OUT/f'{width}-{role}-trends.png'))
          assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
          await context.close()
      await browser.close()
    assert not errors,errors
    assert not backend.foreign,backend.foreign
    print('History/trends browser passed: 4 role/viewport flows, period selection, local mocked refresh/read-back and failure retention; no production or AI traffic.')
  finally: srv.shutdown();srv.server_close()

asyncio.run(main())