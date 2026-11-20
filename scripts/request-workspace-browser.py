"""Full request form acceptance on disposable SQL; outbound traffic blocked."""
import asyncio,json,sys,base64
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'e2e/security'))
from fixtures import FakeBackend,USERS,seed_users,sql,APP
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/request-workspace');OUT.mkdir(parents=True,exist_ok=True)
async def main():
 seed_users();sql("update public.feature_flags set enabled=true where key in ('requests','ai_classify');update public.governance_policy set allow_self_approval=true")
 backend=FakeBackend();srv=backend.serve();errors=[]
 try:
  async with async_playwright() as p:
   browser=await p.chromium.launch(headless=True)
   for width in [1280,390]:
    context=await browser.new_context(viewport={'width':width,'height':1800 if width==1280 else 844})
    await context.route('**/*',backend.handle)
    async def ws(ws):
     if ws.url.startswith(APP.replace('http','ws')):ws.connect_to_server()
     else:await ws.close()
    await context.route_web_socket('**/*',ws)
    page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
    await page.goto(APP+'/auth',wait_until='networkidle')
    await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
    await page.goto(APP+'/requests?tab=new',wait_until='domcontentloaded')
    await page.get_by_label('Technology name',exact=True).wait_for(timeout=60000)
    await page.get_by_label('Technology name',exact=True).fill(f'Browser request {width}')
    await page.get_by_label('Requester name',exact=True).fill('Synthetic requester')
    await page.get_by_label('Description',exact=True).fill('Synthetic full-field request')
    await page.get_by_label('Company use opportunities',exact=True).fill('Local acceptance')
    await page.get_by_label('Request justification',exact=True).fill('Synthetic assessment rationale')
    await page.get_by_label('License',exact=True).select_option('Commercial')
    await page.get_by_label('Owner',exact=True).fill('Synthetic owner display')
    await page.get_by_label('Department',exact=True).fill('Synthetic department display')
    before=sql('select count(*) from public.technology_requests')
    await page.get_by_role('button',name='Cancel',exact=True).click()
    assert sql('select count(*) from public.technology_requests')==before
    await page.get_by_role('button',name='New request',exact=True).click()
    for label,value in [('Technology name',f'Browser request {width}'),('Requester name','Synthetic requester'),('Description','Synthetic full-field request'),('Company use opportunities','Local acceptance'),('Request justification','Synthetic assessment rationale')]:await page.get_by_label(label,exact=True).fill(value)
    await page.get_by_label('License',exact=True).select_option('Opensource')
    await page.get_by_role('button',name='Submit for review',exact=True).click()
    await page.get_by_role('heading',name=f'Browser request {width}',exact=True).wait_for(timeout=60000)
    saved=sql(f"select payload->'item' from public.technology_requests where payload->>'name'='Browser request {width}'")
    assert saved['license']=='Opensource';assert saved['description']=='Synthetic full-field request'
    row=page.get_by_role('article').filter(has=page.get_by_role('heading',name=f'Browser request {width}',exact=True))
    await row.get_by_role('button',name='Edit request',exact=True).click()
    await page.get_by_label('Description',exact=True).fill('Cancelled edit')
    await page.get_by_role('button',name='Cancel',exact=True).click()
    assert sql(f"select payload->'item'->>'description' from public.technology_requests where payload->>'name'='Browser request {width}'")=='Synthetic full-field request'
    await row.get_by_role('button',name='Edit request',exact=True).click()
    fields={'Description':'Saved edit','Rationale':'Pilot rationale','Fixed label':'Strategic','Tags':'containers,platform','Recommended alternative':'Podman','When to use':'Isolation','When not to use':'Bare metal','Owner':'Platform owner','Department':'Platform department','Next review date':'','Official documentation':'https://docs.docker.com/','Internal ADR / RFC':'https://radar.e20e.tools/adr','Strategy Objective':'Improve digital resilience','Company use opportunities':'Reduce deployment time','Request justification':'Updated assessment justification'}
    for label,value in fields.items():await page.get_by_label(label,exact=True).fill(value)
    await page.get_by_label('License',exact=True).select_option('Commercial')
    await page.get_by_role('button',name='Save changes & resubmit',exact=True).click()
    await page.get_by_label('Description',exact=True).wait_for(state='hidden',timeout=30000)
    await row.get_by_role('button',name='Edit request',exact=True).wait_for()
    assert sql(f"select payload->'item'->>'description' from public.technology_requests where payload->>'name'='Browser request {width}'")=='Saved edit', 'Saved request description did not round-trip'
    assert sql(f"select payload->'item'->>'license' from public.technology_requests where payload->>'name'='Browser request {width}'")=='Commercial'
    saved=sql(f"select payload from public.technology_requests where payload->>'name'='Browser request {width}'")
    for key,value in {'description':'Saved edit','rationale':'Pilot rationale','badge':'Strategic','recommendedAlternative':'Podman','whenToUse':'Isolation','whenNotToUse':'Bare metal','techChampion':'Platform owner','teamsUsing':'Platform department','documentationUrl':'https://docs.docker.com/','adrUrl':'https://radar.e20e.tools/adr','strategyObjective':'Improve digital resilience'}.items():assert saved['item'][key]==value,(key,saved['item'].get(key))
    assert saved['item']['tags']==['containers','platform']
    assert saved['reason']=='Updated assessment justification'
    await page.reload(wait_until='networkidle')
    await page.get_by_role('tab',name='Requests',exact=True).click()
    row=page.get_by_role('article').filter(has=page.get_by_role('heading',name=f'Browser request {width}',exact=True))
    await row.get_by_role('button',name='Edit request',exact=True).click()
    await page.get_by_label('Description',exact=True).wait_for()
    assert await page.get_by_label('Description',exact=True).input_value()=='Saved edit'
    assert await page.get_by_label('Strategy Objective',exact=True).input_value()=='Improve digital resilience'
    await page.get_by_role('button',name='Cancel',exact=True).click()
    await page.get_by_role('tab',name='Reports',exact=True).click()
    assert await page.get_by_role('table').inner_text()
    await page.screenshot(path=str(OUT/f'{width}-reports.png'))
    await page.get_by_role('tab',name='Requests',exact=True).click()
    for theme in ['classic','quantum','circuit','holo','neural','orbit']:
     await page.evaluate('t=>{document.documentElement.dataset.designTheme=t;document.documentElement.classList.add("dark")}',theme)
     assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
     await page.screenshot(path=str(OUT/f'{width}-{theme}.png'))
    await page.wait_for_load_state('networkidle');await context.close()
   # Department contributor proposes move; admin and security reviewer exercise real UI decisions.
   sql(f"insert into public.request_department_grants values('{USERS['viewer'].id}','tools','{USERS['admin'].id}') on conflict do nothing;insert into public.request_security_grants values('{USERS['other'].id}','{USERS['admin'].id}') on conflict do nothing")
   base=sql("select data from public.radar_items where data->>'name'='Request fixture' limit 1")
   if not base:
    base={'id':'browser-existing','name':'Existing browser technology','nameAr':'','quadrant':'tools','ring':'trial','status':'new','tags':[],'history':[],'description':'Existing fixture','descriptionAr':'','rationale':'Pilot','rationaleAr':'','license':'Opensource','securityStatus':''}
    sql("insert into public.radar_items(id,data,sort) values('browser-existing',"+"'"+json.dumps(base)+"'::jsonb,100)")
   async def login(role,width=390):
    c=await browser.new_context(viewport={'width':width,'height':844 if width==390 else 1800});await c.route('**/*',backend.handle)
    async def socket(ws):
     if ws.url.startswith(APP.replace('http','ws')):ws.connect_to_server()
     else:await ws.close()
    await c.route_web_socket('**/*',socket);pg=await c.new_page();pg.on('pageerror',lambda e:errors.append(str(e)))
    await pg.goto(APP+'/auth',wait_until='networkidle');await pg.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS[role]))
    await pg.goto(APP+'/requests',wait_until='networkidle');await pg.get_by_role('tab',name='Reports',exact=True).wait_for(timeout=60000)
    return c,pg
   c,pg=await login('viewer')
   assert not await pg.get_by_role('tab',name='Admin review',exact=True).count()
   await pg.get_by_role('button',name='New request',exact=True).click();await pg.get_by_label('Technology',exact=True).select_option(base['id'])
   await pg.get_by_label('Proposed ring',exact=True).select_option('adopt')
   await pg.get_by_label('Requester name',exact=True).fill('Department requester')
   await pg.get_by_label('Company use opportunities',exact=True).fill('Deployment resilience')
   await pg.get_by_label('Reason for ring move',exact=True).fill('Successful trial warrants Adopt')
   await pg.get_by_role('button',name='Submit for review',exact=True).click();await pg.get_by_label('Technology name',exact=True).wait_for(state='hidden')
   row=pg.get_by_role('article').filter(has=pg.get_by_role('heading',name=base['name'],exact=True));await row.wait_for()
   await row.get_by_role('button',name='Details & history',exact=True).click();await row.get_by_text('Successful trial warrants Adopt',exact=True).wait_for()
   await pg.get_by_role('tab',name='Reports',exact=True).click();await pg.screenshot(path=str(OUT/'viewer-reports.png'));await c.close()
   c,pg=await login('editor');assert await pg.get_by_role('button',name='New request',exact=True).count();assert not await pg.get_by_role('tab',name='Admin review',exact=True).count();await c.close()
   c,pg=await login('other');assert not await pg.get_by_role('button',name='New request',exact=True).count();assert not await pg.get_by_role('heading',name=base['name'],exact=True).count();await c.close()
   c,pg=await login('admin',1280);await pg.get_by_role('tab',name='Admin review',exact=True).click()
   row=pg.get_by_role('article').filter(has=pg.get_by_role('heading',name=base['name'],exact=True));await row.get_by_role('button',name='Details & history',exact=True).click()
   await row.get_by_label('Review notes',exact=True).fill('Admin first approval');await row.get_by_role('button',name='Approve',exact=True).click();await row.get_by_text('Cybersecurity review',exact=True).wait_for()
   rid=sql("select id from public.technology_requests where item_id='"+base['id']+"' and payload->>'workflow'='v2'")
   assert sql("select stage from public.technology_requests where id='"+rid+"'")=='security';assert sql("select data->>'ring' from public.radar_items where id='"+base['id']+"'")=='trial'
   await c.close();c,pg=await login('other');await pg.get_by_role('tab',name='Cybersecurity',exact=True).click()
   row=pg.get_by_role('article').filter(has=pg.get_by_role('heading',name=base['name'],exact=True));await row.get_by_role('button',name='Details & history',exact=True).click()
   assert not await row.get_by_role('button',name='Approve',exact=True).count();assert not await row.get_by_role('button',name='Reject',exact=True).count()
   await row.get_by_label('Review notes',exact=True).fill('Cybersecurity assessment approved');await row.get_by_role('button',name='Cybersecurity approve',exact=True).click()
   await row.wait_for(state='hidden',timeout=60000)
   result=sql("select data from public.radar_items where id='"+base['id']+"'");assert result['ring']=='adopt';assert result['securityStatus']=='Approved';assert result['history'][-1]['note']=='Successful trial warrants Adopt'
   await pg.screenshot(path=str(OUT/'security-approved.png'));await c.close()
   await browser.close()
  assert not errors,errors;assert not backend.foreign,backend.foreign
  print('Request workspace browser passed: desktop/phone full draft, cancel unchanged, submit/read-back, six themes; synthetic only')
 finally:srv.shutdown();srv.server_close()
asyncio.run(main())