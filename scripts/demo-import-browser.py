"""Synthetic local SQL only; all external traffic blocked. Tests the demo-import button in Manage > Import."""
import asyncio, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, literal, APP
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/demo-import'); OUT.mkdir(parents=True,exist_ok=True)

async def main():
  seed_users()
  # The test schema carries no registry rows; register the three services this check needs.
  sql("insert into public.feature_registry(key,default_on) values ('excel_import',true),('technologies_list',true),('demo_data',false) on conflict do nothing")
  sql("insert into public.feature_flags(key,enabled) values ('excel_import',true),('technologies_list',true),('demo_data',true) on conflict(key) do update set enabled=true")
  existing={'id':'demo-existing','name':'Existing Tech','ring':'assess','quadrant':'tools','status':'no-change','tags':[],'history':[],'description':'Synthetic existing'}
  sql(f"insert into public.radar_items(id,data,sort) values('demo-existing',{literal(json.dumps(existing))},10)")
  snapshot={'format':'e20e-radar-demo','version':1,'generated_at':'2026-11-05T00:00:00Z',
    'items':[
      {'id':'demo-new','sort':1,'data':{'name':'Demo New Tech','ring':'trial','quadrant':'tools','status':'new','tags':[],'history':[],'description':'Synthetic new'}},
      {'id':'demo-existing','sort':2,'data':{'name':'Existing Tech','ring':'adopt','quadrant':'tools','status':'moved','tags':[],'history':[],'description':'Synthetic updated'}}],
    'categories':[],'settings':{},'stewardship':[]}
  sql(f"insert into public.demo_snapshots(created_by,note,item_count,data) values({literal(USERS['admin'].id)},'Synthetic demo',2,{literal(json.dumps(snapshot))})")
  backend=FakeBackend(); srv=backend.serve(); errors=[]
  try:
    async with async_playwright() as p:
      browser=await p.chromium.launch(headless=True)
      context=await browser.new_context(viewport={'width':1280,'height':1800})
      await context.route('**/*',backend.handle)
      async def ws_route(ws):
        if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
        else: await ws.close()
      await context.route_web_socket('**/*',ws_route)
      page=await context.new_page(); page.on('pageerror',lambda e:errors.append(str(e)))
      await page.goto(APP+'/auth',wait_until='networkidle')
      await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
      await page.goto(APP+'/manage?section=import',wait_until='domcontentloaded')
      # The Demo data panel lives in the Import section (a SettingsCard labelled by its heading).
      section=page.locator('section[data-settings-card]').filter(has=page.get_by_role('heading',name='Demo data',exact=True))
      try:
        await section.wait_for(timeout=60000)
      except Exception:
        await page.screenshot(path=str(OUT/'panel-missing.png')); raise
      btn=section.get_by_role('button',name='Import into radar',exact=True)
      await btn.wait_for(timeout=60000)

      # Cancel path: preview shown, nothing changes.
      await btn.click()
      dialog=page.get_by_role('alertdialog')
      await dialog.wait_for(timeout=60000)
      text=await dialog.inner_text()
      assert '2 technologies' in text and '1 new' in text and '1 updates' in text, text
      await dialog.screenshot(path=str(OUT/'preview.png'))
      await dialog.get_by_role('button',name='Cancel',exact=True).click()
      await dialog.wait_for(state='hidden',timeout=60000)
      assert sql("select count(*) from public.radar_items")==1
      assert sql("select count(*) from public.radar_snapshots")==0

      # Confirm path: merge applies, restorable snapshot saved first.
      snaps_before=sql("select count(*) from public.radar_snapshots")
      await btn.click()
      dialog=page.get_by_role('alertdialog')
      await dialog.wait_for(timeout=60000)
      await dialog.get_by_role('button',name='Confirm',exact=True).click()
      await section.get_by_text('Imported: 1 added, 1 updated, 0 skipped.',exact=True).wait_for(timeout=60000)
      await page.screenshot(path=str(OUT/'done.png'))
      rows=sql("select jsonb_agg(to_jsonb(t)) from (select id, data from public.radar_items order by id) t")
      assert len(rows)==2, rows
      by_id={r['id']:r['data'] for r in rows}
      assert by_id['demo-new']['ring']=='trial'
      assert by_id['demo-existing']['ring']=='adopt'
      snaps=sql("select jsonb_agg(to_jsonb(t)) from (select operation, item_count, items from public.radar_snapshots order by created_at) t")
      assert len(snaps)==snaps_before+1 and snaps[-1]['operation']=='import_merge', snaps
      assert snaps[-1]['items'][0]['ring']=='assess'  # pre-import state restorable
      # Change events recorded for audit.
      events=sql("select count(*) from public.radar_change_events where source='import'")
      assert events>=2, events
      await context.close()
      await browser.close()
  finally:
    srv.shutdown()
  assert not errors, errors
  print('demo-import browser acceptance: cancel, preview, confirm, merge, restorable snapshot and audit events all verified')

asyncio.run(main())
