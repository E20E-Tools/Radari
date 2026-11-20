"""Feature/menu UI acceptance, real disposable SQL, no hosted traffic."""
import asyncio,json,sys,subprocess
from pathlib import Path
from urllib.parse import urlparse,parse_qs
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'e2e/security'))
from fixtures import FakeBackend,USERS,seed_users,sql,literal,APP,claims_for
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/feature-controls'); OUT.mkdir(parents=True,exist_ok=True)
async def main():
 seed_users(); backend=FakeBackend(); srv=backend.serve(); errors=[]
 registry=sql("select jsonb_agg(to_jsonb(r) order by key) from public.feature_registry r")
 assert len(registry)==56,registry
 # Enable prerequisites locally before individual off/on checks. No operation/job is executed.
 sql("update public.feature_flags set enabled=true,audience='everyone'")
 original_answer=backend.answer
 def answer(method,path,headers,raw):
  if urlparse(path).path=='/rest/v1/rpc/feature_actor_names':
   user=backend.caller(headers); assert user is not None
   ids=json.loads(raw).get('_ids',[])
   array='ARRAY['+','.join(literal(x)+'::uuid' for x in ids)+']::uuid[]'
   return 200,sql(f"select public.feature_actor_names({array})",claims_for(user),'authenticated'),{}
  return original_answer(method,path,headers,raw)
 backend.answer=answer
 async def handle(route):
  u=urlparse(route.request.url)
  if u.hostname in ('fonts.googleapis.com','fonts.gstatic.com'):
   await route.fulfill(status=200,content_type='text/css',body='');return
  # Fixture must return UPDATE representation like real PostgREST for CAS acknowledgement.
  if u.path=='/rest/v1/radar_config' and route.request.method=='PATCH':
   user=backend.caller(route.request.headers)
   assert user is not None
   body=route.request.post_data_json; query=parse_qs(u.query)
   key=query['key'][0][3:]; stamp=query.get('updated_at',[''])[0][3:]
   result=sql(f"with updated as (update public.radar_config set value={literal(json.dumps(body['value']))}::jsonb,updated_at={literal(body['updated_at'])}::timestamptz where key={literal(key)} and updated_at={literal(stamp)}::timestamptz returning updated_at) select coalesce(jsonb_agg(to_jsonb(updated)),'[]'::jsonb) from updated",claims_for(user),'authenticated')
   await route.fulfill(status=200,content_type='application/json',body=json.dumps(result));return
  await backend.handle(route)
 async def websocket(ws):
  if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
  else: await ws.close()
 try:
  async with async_playwright() as p:
   browser=await p.chromium.launch(headless=True)
   for width,height in [(1280,1800),(390,844)]:
    ctx=await browser.new_context(viewport={'width':width,'height':height})
    await ctx.route('**/*',handle);await ctx.route_web_socket('**/*',websocket)
    page=await ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
    await page.goto(APP+'/auth',wait_until='networkidle')
    await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
    if '--archy-only' in sys.argv:
     await page.goto(APP+'/manage?section=features',wait_until='domcontentloaded')
     features=page.locator('#features')
     control=features.get_by_role('switch',name='Archy — intelligent assistant',exact=True)
     await control.wait_for(timeout=120000)
     await page.wait_for_function('()=>!document.querySelector(\'[role="switch"][aria-label="Archy — intelligent assistant"]\')?.disabled')
     prior=sql("select jsonb_object_agg(key,jsonb_build_object('enabled',enabled,'audience',audience)) from public.feature_flags")
     config=sql("select md5(string_agg(key || value::text,',' order by key)) from public.radar_config")
     async def archy_save(reason):
      await features.get_by_role('button',name='Review & save',exact=True).click()
      dialog=page.get_by_role('dialog',name='Review service changes')
      await dialog.locator('input').fill(reason)
      await dialog.get_by_role('button',name='Save changes',exact=True).click()
      await dialog.wait_for(state='hidden',timeout=60000)
      await features.get_by_role('button',name='Review & save',exact=True).wait_for(state='hidden')
     await page.locator('.archy-body').wait_for(timeout=60000)
     await page.locator('.archy-body').click()
     await page.get_by_text('Radar assistant',exact=True).wait_for()
     await control.click()
     await archy_save(f'Isolated Archy disable {width}')
     await page.locator('.archy-dock').wait_for(state='hidden')
     assert await page.get_by_text('Radar assistant',exact=True).count()==0
     await page.reload(wait_until='networkidle')
     await control.wait_for(timeout=60000)
     assert not await control.is_checked()
     assert await page.locator('.archy-dock').count()==0
     after=sql("select jsonb_object_agg(key,jsonb_build_object('enabled',enabled,'audience',audience)) from public.feature_flags")
     assert after['ai_assistant']['enabled'] is False
     assert all(after[k]==v for k,v in prior.items() if k!='ai_assistant')
     assert sql("select to_jsonb(public.feature_allowed('ai_assistant',"+literal(USERS['admin'].id)+"))") is False
     await features.screenshot(path=str(OUT/f'{width}-archy-off.png'))
     await control.click()
     await archy_save(f'Isolated Archy enable {width}')
     await page.locator('.archy-body').wait_for(timeout=60000)
     await page.reload(wait_until='domcontentloaded')
     await control.wait_for(timeout=60000)
     assert await control.is_checked()
     await page.locator('.archy-body').wait_for(timeout=60000)
     await page.locator('.archy-body').click()
     await page.get_by_text('Radar assistant',exact=True).wait_for()
     await page.screenshot(path=str(OUT/f'{width}-archy-on.png'))
     assert sql("select jsonb_object_agg(key,jsonb_build_object('enabled',enabled,'audience',audience)) from public.feature_flags")==prior
     assert sql("select md5(string_agg(key || value::text,',' order by key)) from public.radar_config")==config
     assert sql("select to_jsonb(count(*)) from public.feature_flag_events where key='ai_assistant' and reason in ("+literal(f'Isolated Archy disable {width}')+","+literal(f'Isolated Archy enable {width}')+")")==2
     assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
     print(width,'Archy off/save/reload/on/save/reload/chat + audit verified; settings unchanged',flush=True)
     await ctx.unroute_all(behavior='wait');await ctx.close()
     continue
    await page.goto(APP+'/manage?section=settings',wait_until='domcontentloaded')
    editor=page.locator('section').filter(has=page.get_by_role('heading',name='Top menu',exact=True))
    await editor.get_by_role('button',name='Add link',exact=True).wait_for(timeout=120000)
    await editor.get_by_role('button',name='Add link',exact=True).click()
    await editor.get_by_label('Menu name',exact=True).last.fill(f'QA menu {width}')
    await editor.get_by_label('Location of QA menu '+str(width),exact=True).select_option(label='Analyze')
    await editor.get_by_role('button',name='Save',exact=True).click()
    await editor.get_by_text('Saved — the menu is updated.',exact=True).wait_for(timeout=60000)
    value=sql("select value->'navMenu' from public.radar_config where key='settings'")
    assert any(c['labelEn']==f'QA menu {width}' for e in value for c in e.get('children',[])),value
    await page.reload(wait_until='domcontentloaded')
    await editor.get_by_label('Menu name',exact=True).filter().last.wait_for(timeout=60000)
    assert await editor.get_by_label('Location of QA menu '+str(width),exact=True).input_value()=='analyze'
    row=editor.get_by_label('Location of QA menu '+str(width),exact=True).locator('xpath=ancestor::li[1]')
    await row.get_by_role('button',name='Delete',exact=True).click()
    await editor.get_by_role('button',name='Save',exact=True).click()
    await editor.get_by_text('Saved — the menu is updated.',exact=True).wait_for(timeout=60000)
    assert not any(c['labelEn']==f'QA menu {width}' for e in sql("select value->'navMenu' from public.radar_config where key='settings'") for c in e.get('children',[]))
    await editor.get_by_label('Preview role',exact=True).select_option('guest')
    async def save_menu():
     await editor.get_by_role('button',name='Save',exact=True).click()
     await editor.get_by_text('Saved — the menu is updated.',exact=True).wait_for(timeout=60000)
     return sql("select value->'navMenu' from public.radar_config where key='settings'")
    # Group, external-link validation, rename, order, audience preview, undo/default.
    await editor.get_by_role('button',name='Add group',exact=True).click()
    group=editor.locator('input[value="New group"]').locator('xpath=ancestor::li[1]')
    await group.locator('li').first.get_by_label('Menu name',exact=True).fill(f'QA external {width}')
    await group.get_by_label('Menu name',exact=True).first.fill(f'QA group {width}')
    # Re-acquire by the new names: value-based locators go stale after renaming.
    child=editor.get_by_label('Location of QA external '+str(width),exact=True).locator('xpath=ancestor::li[1]')
    await child.get_by_label('Type',exact=True).select_option('external')
    await child.get_by_label('Link address',exact=True).fill('http://e20e.tools')
    await editor.get_by_role('button',name='Save',exact=True).click()
    assert sql("select value->'navMenu' from public.radar_config where key='settings'")==value or not any(e['labelEn']==f'QA group {width}' for e in sql("select value->'navMenu' from public.radar_config where key='settings'"))
    await child.get_by_label('Link address',exact=True).fill('https://e20e.tools')
    await child.get_by_role('checkbox',name='Guests',exact=True).uncheck()
    await save_menu()
    group=editor.locator(f'input[value="QA group {width}"]').locator('xpath=ancestor::li[1]')
    await group.get_by_role('button',name='Move up',exact=True).first.click()
    ordered=await save_menu()
    assert ordered[-2]['labelEn']==f'QA group {width}',ordered
    preview=editor.get_by_role('heading',name='Menu preview',exact=True).locator('xpath=../..')
    await editor.get_by_label('Preview role',exact=True).select_option('guest')
    assert await preview.get_by_text(f'QA external {width}',exact=True).count()==0
    await editor.get_by_label('Preview role',exact=True).select_option('admin')
    assert await preview.get_by_text(f'QA external {width}',exact=True).count()==1
    await editor.get_by_label('Location of QA external '+str(width),exact=True).select_option('top')
    moved=await save_menu()
    assert moved[-1]['labelEn']==f'QA external {width}'
    assert not any(e['labelEn']==f'QA group {width}' for e in moved)
    external=editor.locator(f'input[value="QA external {width}"]').locator('xpath=ancestor::li[1]')
    await external.get_by_label('Menu name',exact=True).fill(f'QA renamed {width}')
    renamed=await save_menu()
    assert renamed[-1]['labelEn']==f'QA renamed {width}'
    await editor.get_by_role('button',name='Default menu',exact=True).click()
    await editor.get_by_role('button',name='Undo',exact=True).click()
    assert await editor.locator(f'input[value="QA renamed {width}"]').count()==1
    await editor.get_by_role('button',name='Default menu',exact=True).click()
    reset=await save_menu()
    assert not any(e['labelEn'].startswith('QA ') for e in reset)
    print(width,'menu group/external/validation/order/audience/relocation/rename/undo/default verified',flush=True)
    features=page.locator('#features')
    await features.get_by_role('switch',name='Compare',exact=True).wait_for(timeout=60000)
    
    if await features.get_by_role('switch',name='Compare',exact=True).is_disabled():
     print('FEATURE DEBUG', (await features.inner_text())[:700], 'BACKEND ERRORS', [e for e in backend.log if e[0]=='ERROR'])
    async def save_features(reason):
     await features.get_by_role('button',name='Review & save',exact=True).click()
     dialog=page.get_by_role('dialog',name='Review service changes')
     await dialog.get_by_role('heading',name='Availability impact').wait_for()
     await dialog.locator('input').fill('no')
     assert await dialog.get_by_role('button',name='Save changes',exact=True).is_disabled()
     await dialog.locator('input').fill(reason)
     await dialog.get_by_role('button',name='Save changes',exact=True).click()
     await dialog.wait_for(state='hidden',timeout=60000)
     await features.get_by_role('button',name='Review & save',exact=True).wait_for(state='hidden')
    # Read names from the application's accessible controls, paired to installed registry keys.
    labels=await features.get_by_role('switch').evaluate_all("els=>els.map(e=>e.getAttribute('aria-label')).filter(n=>!n.startsWith('Toggle group '))")
    assert len(labels)==56,labels
    # The registry supplies key/name metadata; UI names remain authoritative for selectors.
    definitions=json.loads(subprocess.check_output(['bun','-e','import {FEATURES} from "./src/lib/features.ts"; console.log(JSON.stringify(FEATURES))'],text=True,timeout=20))
    assert {r['key'] for r in registry}=={r['key'] for r in definitions}
    checks=[] if '--menus-only' in sys.argv else definitions if width==1280 else [r for r in definitions if r['key'] in ('compare','ai','demo_data','requests')]
    for definition in checks:
     key=definition['key']; name=definition['nameEn']
     print(width,key,'starting',flush=True)
     control=features.get_by_role('switch',name=name,exact=True)
     assert await control.count()==1,(key,name)
     if definition.get('core'):
      assert await control.is_disabled() and await control.is_checked(),key
      continue
     assert not await control.is_disabled(),key
     prior=sql("select jsonb_object_agg(key,jsonb_build_object('enabled',enabled,'audience',audience)) from public.feature_flags")
     await control.click()
     await save_features(f'Isolated disable {key}')
     after=sql("select jsonb_object_agg(key,jsonb_build_object('enabled',enabled,'audience',audience)) from public.feature_flags")
     assert after[key]['enabled'] is False,key
     assert all(after[k]==v for k,v in prior.items() if k!=key),key
     assert sql("select to_jsonb(public.feature_allowed('radar_home',"+literal(USERS['admin'].id)+") and public.feature_allowed('settings_access',"+literal(USERS['admin'].id)+"))") is True,key
     await page.reload(wait_until='domcontentloaded')
     await control.wait_for(timeout=60000)
     assert not await control.is_checked(),key
     await control.click()
     await save_features(f'Isolated restore {key}')
     assert sql("select to_jsonb(public.feature_allowed("+literal(key)+","+literal(USERS['admin'].id)+"))") is True,key
     assert sql("select jsonb_object_agg(key,jsonb_build_object('enabled',enabled,'audience',audience)) from public.feature_flags")==prior,key
     assert sql("select to_jsonb(count(*)) from public.feature_flag_events where key="+literal(key)+" and reason in ("+literal(f'Isolated disable {key}')+","+literal(f'Isolated restore {key}')+")")>=2,key
     print(width,key,'off/save/reload/on + unrelated flags/core/audit verified',flush=True)
    assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    await features.screenshot(path=str(OUT/f'{width}-features.png'))
    await editor.screenshot(path=str(OUT/f'{width}-menu.png'))
    print(width,'menu add/move/save/read-back/delete, switch off/on with unrelated access verified')
    await page.wait_for_load_state('networkidle');await ctx.unroute_all(behavior='wait');await ctx.close()
   # Unprivileged account still denied Settings; menu visibility grants no permission.
   ctx=await browser.new_context(viewport={'width':1280,'height':1800})
   await ctx.route('**/*',handle);await ctx.route_web_socket('**/*',websocket)
   page=await ctx.new_page();await page.goto(APP+'/auth',wait_until='networkidle')
   await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['viewer']))
   await page.goto(APP+'/manage?section=features',wait_until='domcontentloaded');await page.get_by_role('heading',name='Settings',exact=True).wait_for(timeout=60000)
   assert await page.get_by_role('heading',name='Top menu',exact=True).count()==0
   await page.screenshot(path=str(OUT/'viewer.png'));await ctx.close();await browser.close()
 finally: srv.shutdown()
 assert not errors,errors
 assert not backend.foreign,backend.foreign
 print('feature controls browser acceptance passed')
asyncio.run(main())
