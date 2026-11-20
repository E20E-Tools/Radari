"""Synthetic local SQL only; all external traffic blocked. Full browser flow of the rebuilt /requests hub:
every request type, request-info + reply, approve/apply, reject, send to committee, withdraw,
plus dark mode and phone layout. No hosted backend, email or notification is reachable."""
import asyncio, os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/requests-flow'); OUT.mkdir(parents=True,exist_ok=True)
assert os.environ.get('E2E_AAL')=='aal2', 'run with E2E_AAL=aal2 (admin decisions need MFA)'
E=USERS['editor']

def one(q):
  return sql(f"select to_jsonb(t) from ({q}) t")

async def main():
  seed_users()
  sql("update public.feature_flags set enabled=true where key in ('requests','technologies_list','governance_committee')")
  sql("insert into public.governance_policy default values on conflict do nothing")
  sql("""insert into public.radar_items(id,data,sort) values
    ('rq-move','{"id":"rq-move","name":"Synthetic Move","ring":"assess","quadrant":"tools","description":"m"}',1),
    ('rq-edit','{"id":"rq-edit","name":"Synthetic Edit","ring":"trial","quadrant":"tools","description":"old text"}',2),
    ('rq-remove','{"id":"rq-remove","name":"Synthetic Remove","ring":"hold","quadrant":"tools","description":"r"}',3)
    on conflict (id) do update set data=excluded.data""")
  sql("insert into public.committee_meetings(id,title,meets_at,status) values ('e2e0aaaa-0000-4000-8000-000000000001','E2E open meeting',now()+interval '7 days','draft') on conflict do nothing")
  backend=FakeBackend(); srv=backend.serve(); errors=[]
  async def ws_route(ws):
    if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
    else: await ws.close()
  async def ctx(browser, role, **kw):
    c=await browser.new_context(viewport=kw.pop('viewport',{'width':1280,'height':1800}),**kw)
    await c.route('**/*',backend.handle); await c.route_web_socket('**/*',ws_route)
    p=await c.new_page(); p.on('pageerror',lambda e:errors.append(f'{role}: {e}'))
    async def bad(r):
      if '/_serverFn/' in r.url and r.status>=400:
        try: print('SERVERFN',r.status,(await r.text())[:600])
        except Exception: pass
    p.on('response',lambda r: asyncio.ensure_future(bad(r)))
    if role:
      await p.goto(APP+'/auth',wait_until='networkidle')
      await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS[role]))
    return c,p
  async def shot(p,name): await p.screenshot(path=str(OUT/f'{name}.png'))

  async def start(p, kind, tech=None):
    await p.goto(APP+'/requests?tab=new',wait_until='domcontentloaded')
    await p.get_by_role('radio',name=re.compile(kind)).click(timeout=60000)
    if tech:
      await p.get_by_role('combobox',name='Technology').click()
      await p.get_by_placeholder('Search technologies…').fill(tech)
      await p.get_by_role('option',name=tech).first.click()
  async def finish(p, reason_label, reason):
    await p.get_by_label(reason_label).fill(reason)
    await p.get_by_label('Your name').fill('E2E Editor')
    await p.get_by_label('Department').fill('Engineering')
    await p.get_by_role('button',name='Review').click()
    await p.get_by_role('button',name='Send request').click()
    await p.get_by_text('Your request was sent').wait_for(timeout=60000)
  async def new_request(p, kind, tech=None, fill=None):
    await p.goto(APP+'/requests?tab=new',wait_until='domcontentloaded')
    await p.get_by_role('radio',name=kind).click(timeout=60000)
    if tech:
      await p.get_by_role('combobox',name='Technology').click()
      await p.get_by_placeholder('Search technologies…').fill(tech)
      await p.get_by_role('option',name=tech).first.click()
    for label,val in (fill or {}).items():
      await p.get_by_label(label,exact=False).first.fill(val)
    await p.get_by_label('Your name').fill('E2E Editor')
    await p.get_by_label('Department').fill('Engineering')
    await p.get_by_role('button',name='Review').click()
    await p.get_by_role('button',name='Send request').click()
    await p.get_by_text('Your request was sent').wait_for(timeout=60000)

  async def decide(p, rid, action, reason, meeting=None):
    await p.goto(APP+f'/requests/{rid}',wait_until='domcontentloaded')
    region=p.get_by_role('region',name='Decision')
    await region.wait_for(timeout=60000)
    await region.get_by_role('button',name=action,exact=True).click(timeout=60000)
    d=p.get_by_role('dialog')
    if meeting:
      sel=d.locator('select'); await sel.locator('option',has_text=meeting).wait_for(state='attached',timeout=60000)
      await sel.select_option(value='e2e0aaaa-0000-4000-8000-000000000001')
    await d.get_by_label('Reason (required)').fill(reason)
    await d.get_by_role('button',name=f'Confirm: {action}').click()
    await d.wait_for(state='hidden',timeout=60000)

  try:
    async with async_playwright() as pw:
      browser=await pw.chromium.launch(headless=True)
      # Guest is sent to sign-in.
      c,p=await ctx(browser,None)
      await p.goto(APP+'/requests',wait_until='domcontentloaded'); await p.wait_for_url('**/auth**',timeout=60000)
      await c.close()
      # Viewer/editor have no review queue; admin has it.
      for role in ['viewer','admin']:
        c,p=await ctx(browser,role)
        await p.goto(APP+'/requests',wait_until='domcontentloaded')
        tabs=p.get_by_role('tablist',name='Request areas'); await tabs.wait_for(timeout=60000)
        n=await tabs.get_by_role('tab',name='Review queue').count()
        assert (n==1)==(role=='admin'), f'{role} review tab count {n}'
        await c.close()

      # Editor submits one request of every type.
      c,p=await ctx(browser,'editor'); cur=p
      try:
        txt='Synthetic text long enough to pass validation for this request.'
        async def details(ring=None):
          if ring: await p.get_by_role('radiogroup',name='Ring').get_by_role('radio',name=re.compile(ring,re.I)).click()
          for lab in ['What is it?','What changed?','How would we use it at the company?']:
            loc=p.get_by_label(lab)
            if await loc.count(): await loc.fill(txt)
        await start(p,'Add a new technology')
        await p.get_by_label('Technology name').fill('Synthetic Added')
        await p.get_by_label('Quadrant').select_option(index=1)
        await details('trial'); await finish(p,'Why is this needed?',txt)
        await start(p,'Move between rings','Synthetic Move'); await details('trial'); await finish(p,'Why is this needed?',txt)
        await start(p,'Update details','Synthetic Edit')
        await p.locator('[id="f-changes.description"]').fill('New synthetic description text for the edit request.')
        await finish(p,'Why is this needed?',txt)
        await start(p,'Remove a technology','Synthetic Remove'); await finish(p,'Why should it be removed?',txt)
        await start(p,'Add a new technology')
        await p.get_by_label('Technology name').fill('Synthetic Withdrawn')
        await p.get_by_label('Quadrant').select_option(index=1)
        await details('assess'); await finish(p,'Why is this needed?',txt)
        rows=sql("select jsonb_object_agg(payload->>'name', status) from public.technology_requests")
        assert rows=={'Synthetic Added':'pending','Synthetic Move':'pending','Synthetic Edit':'pending','Synthetic Remove':'pending','Synthetic Withdrawn':'pending'}, rows
        ids=sql("select jsonb_object_agg(payload->>'name', id) from public.technology_requests")
        # My requests list shows them; phone + dark screenshots.
        await p.goto(APP+'/requests',wait_until='domcontentloaded'); await p.get_by_text('Synthetic Added').first.wait_for(timeout=60000)
        await shot(p,'editor-my-requests')
        # Withdraw one.
        await p.goto(APP+f"/requests/{ids['Synthetic Withdrawn']}",wait_until='domcontentloaded')
        await p.get_by_role('button',name='Withdraw',exact=True).click(timeout=60000)
        await p.get_by_role('dialog').get_by_label('Reason (required)').fill('No longer needed (synthetic).')
        await p.get_by_role('button',name='Withdraw request').click()
        await p.get_by_role('dialog').wait_for(state='hidden',timeout=60000)
        assert one(f"select status from public.technology_requests where id='{ids['Synthetic Withdrawn']}'")['status']=='withdrawn'
        print('editor: 4 types + extra submitted, withdraw OK')
      except Exception:
        await shot(cur,'editor-fail'); print('EDITOR FAIL TEXT:',(await cur.locator('body').inner_text())[-1500:]); raise
      await c.close()

      # Admin: request info, editor answers, then approve + apply; reject; committee; edit approve + apply.
      a,ap=await ctx(browser,'admin'); cur=ap
      try:
        await decide(ap,ids['Synthetic Added'],'Request info','Please add the licence model (synthetic).')
        assert one(f"select status from public.technology_requests where id='{ids['Synthetic Added']}'")['status']=='needs_info'
        c,p=await ctx(browser,'editor'); cur=p
        await p.goto(APP+f"/requests/{ids['Synthetic Added']}",wait_until='domcontentloaded')
        await p.get_by_label('Your answer').fill('It is open source, Apache 2.0 (synthetic).',timeout=60000)
        await p.get_by_role('button',name='Send & resubmit').click()
        for _ in range(60):
          if one(f"select status from public.technology_requests where id='{ids['Synthetic Added']}'")['status']=='pending': break
          await asyncio.sleep(1)
        assert one(f"select status from public.technology_requests where id='{ids['Synthetic Added']}'")['status']=='pending'
        await c.close(); cur=ap
        await decide(ap,ids['Synthetic Added'],'Approve','Meets the criteria (synthetic).')
        await decide(ap,ids['Synthetic Added'],'Apply to radar','Apply the approved addition (synthetic).')
        added=one("select data->>'ring' as ring from public.radar_items where data->>'name'='Synthetic Added'")
        assert added and added['ring']=='trial', added
        await decide(ap,ids['Synthetic Edit'],'Approve','Better text (synthetic).')
        await decide(ap,ids['Synthetic Edit'],'Apply to radar','Apply the text (synthetic).')
        assert one("select data->>'description' as d from public.radar_items where id='rq-edit'")['d'].startswith('New synthetic')
        await decide(ap,ids['Synthetic Remove'],'Reject','Still in use (synthetic).')
        assert one(f"select status from public.technology_requests where id='{ids['Synthetic Remove']}'")['status']=='rejected'
        assert one("select count(*) as n from public.radar_items where id='rq-remove'")['n']==1
        await decide(ap,ids['Synthetic Move'],'Send to committee','Needs committee view (synthetic).',meeting='E2E open meeting')
        ag=one(f"select count(*) as n from public.committee_agenda_items where meeting_id='e2e0aaaa-0000-4000-8000-000000000001'")
        assert ag['n']==1, ag
        await ap.goto(APP+f"/requests/{ids['Synthetic Move']}",wait_until='domcontentloaded')
        await ap.get_by_role('region',name='Governance committee').wait_for(timeout=60000)
        await shot(ap,'admin-request-committee')
        await ap.goto(APP+'/requests?tab=review',wait_until='domcontentloaded'); await asyncio.sleep(3)
        await shot(ap,'admin-review-queue')
        print('admin: info+reply, approve+apply (add, edit), reject, committee OK')
      except Exception:
        import traceback; traceback.print_exc()
        if not cur.is_closed(): await shot(cur,'admin-fail'); print('ADMIN FAIL TEXT:',(await cur.locator('body').inner_text())[-1500:])
        raise
      await a.close()

      # Dark mode + phone.
      c,p=await ctx(browser,'admin',viewport={'width':390,'height':844},color_scheme='dark')
      await p.goto(APP+'/requests',wait_until='domcontentloaded'); await p.evaluate("document.documentElement.classList.add('dark')")
      await p.get_by_role('tablist',name='Request areas').wait_for(timeout=60000)
      overflow=await p.evaluate('document.documentElement.scrollWidth>window.innerWidth+1')
      await shot(p,'phone-dark-requests'); assert not overflow, 'horizontal overflow on phone'
      await p.goto(APP+f"/requests/{ids['Synthetic Move']}",wait_until='domcontentloaded'); await asyncio.sleep(3)
      await shot(p,'phone-dark-request-detail')
      await c.close()
      print('requests-flow browser acceptance: all request types, info/reply, approve/apply, reject, committee, withdraw, dark phone verified')
      await browser.close()
  finally:
    srv.shutdown()
  assert not errors, errors

asyncio.run(main())
