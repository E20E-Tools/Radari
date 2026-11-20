"""Synthetic local SQL only; all external traffic blocked. Full browser flow of the Governance
Committee: plan meeting -> agenda -> review -> session/attendance -> vote -> decision ->
follow-up -> finalize minutes -> apply to radar -> follow-up tracking, PDF/Excel exports,
dark phone layout; agenda items from requests with all four outcomes (Approve / Reject / Defer /
Request changes) reflected on each request (status, timeline, in-app notice, no email); quorum;
Chair / Member / Observer views and a non-member viewer kept out."""
import asyncio, os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/committee-flow'); OUT.mkdir(parents=True,exist_ok=True)
assert os.environ.get('E2E_AAL')=='aal2', 'run with E2E_AAL=aal2 (committee actions need MFA)'
CH='e2e0cccc-0000-4000-8000-000000000011'; MB='e2e0cccc-0000-4000-8000-000000000012'
OB='e2e0cccc-0000-4000-8000-000000000013'
ROOT=Path(__file__).resolve().parent.parent
OUTCOMES={  # request id -> (name, decision radio, expected request badge, timeline title)
  'e2e0cccc-0000-4000-8000-000000000051':('E2E Req Approve','Approve','Approved','Committee approved'),
  'e2e0cccc-0000-4000-8000-000000000052':('E2E Req Reject','Reject','Rejected','Committee rejected'),
  'e2e0cccc-0000-4000-8000-000000000053':('E2E Req Defer','Defer','Deferred','Committee deferred the decision'),
  'e2e0cccc-0000-4000-8000-000000000054':('E2E Req Changes','Request changes','Needs info','Committee requested changes'),
}
RQ='e2e0cccc-0000-4000-8000-000000000031'
TITLE='E2E Q4 architecture board'

def val(q):
  r=sql(q); return '' if r is None else str(r).strip()

async def main():
  seed_users()
  # Request <-> committee link: the applied migration, or the staged file before approval.
  if val("select count(*) from information_schema.columns where table_name='technology_requests' and column_name='committee_outcome'")=='0':
    applied=sorted((ROOT/'drizzle/migrations').glob('*_request_committee_outcome.sql'))
    f=applied[0] if applied else ROOT/'supabase/pending/request_committee_outcome.sql'
    import subprocess; subprocess.run(['psql','-X','-q','-v','ON_ERROR_STOP=1','-f',str(f)],check=True)
  sql("""insert into public.radar_config(key,value) values ('categories','[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]')
    on conflict (key) do update set value=excluded.value""")
  sql("update public.committee_settings set quorum=2 where id=1")
  # Batch G schema (installed by the test): fixed quorum of 2 and the sample members switched off.
  if val("select count(*) from information_schema.columns where table_name='committee_settings' and column_name='quorum_mode'")=='1':
    sql("update public.committee_settings set quorum_mode='fixed', quorum=2 where id=1", claims={'role':'service_role'}, role='service_role')
    sql("update public.committee_members set active=false where is_sample", claims={'role':'service_role'}, role='service_role')
  sql("update public.feature_flags set enabled=true where key in ('requests','technologies_list','governance_committee')")
  sql("insert into public.governance_policy default values on conflict do nothing")
  sql("""insert into public.radar_items(id,data,sort) values
    ('cm-move','{"id":"cm-move","name":"Synthetic Committee Tech","ring":"assess","quadrant":"tools","description":"c"}',1)
    on conflict (id) do update set data=excluded.data""")
  sql(f"""insert into public.committee_members(id,full_name,email,role) values
    ('{CH}','Chair Person','{USERS['admin'].email}','chair'),('{MB}','Member Two','{USERS['editor'].email}','member'),
    ('{OB}','Observer Three','{USERS['other'].email}','observer')
    on conflict do nothing""")
  sql(f"insert into public.committee_managers(user_id) values ('{USERS['editor'].id}'),('{USERS['other'].id}') on conflict do nothing")
  for rid,(name,*_) in OUTCOMES.items():
    sql(f"""insert into public.technology_requests(id,user_id,kind,payload,status) values ('{rid}','{USERS['editor'].id}','add',
      '{{"name":"{name}","requesterName":"E2E","department":"Eng","reason":"r","description":"d","opportunities":"o","ring":"assess","quadrant":"tools"}}','pending')
      on conflict do nothing""")
  # A request already sent to the committee (hand-off comment), to check its status in /requests.
  eid=USERS['editor'].id
  sql(f"""insert into public.technology_requests(id,user_id,kind,item_id,payload,status,conversation)
    values ('{RQ}','{eid}','move','cm-move',
    '{{"name":"Synthetic Committee Tech","requesterName":"E2E","department":"Eng","reason":"move it","ring":"adopt"}}','pending',
    '[{{"author":"admin","action":"comment","message":"Sent to committee: please decide","date":"2026-11-11T00:00:00Z"}}]')
    on conflict do nothing""")
  backend=FakeBackend(); backend.serve(); errors=[]
  async def ws_route(ws):
    if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
    else: await ws.close()
  def fn_name(u):
    import base64, json as _j
    try:
      t=u.split('/_serverFn/')[1].split('?')[0]; return _j.loads(base64.urlsafe_b64decode(t+'='*(-len(t)%4)))['export']
    except Exception: return u[:80]
  async def ctx(browser, role, **kw):
    c=await browser.new_context(viewport=kw.pop('viewport',{'width':1280,'height':1800}),accept_downloads=True,**kw)
    await c.route('**/*',backend.handle); await c.route_web_socket('**/*',ws_route)
    p=await c.new_page(); p.on('pageerror',lambda e:errors.append(f'{role}: {e}'))
    async def bad(r):
      if '/_serverFn/' in r.url:
        try:
          t=await r.text()
          if r.status>=400 or '$TSR/Error' in t: print('SERVERFN',fn_name(r.url),r.status,t[:600])
        except Exception: pass
    p.on('response',lambda r: asyncio.ensure_future(bad(r)))
    def _unused(u):
      import base64, json as _j
      try:
        t=u.split('/_serverFn/')[1].split('?')[0]; return _j.loads(base64.urlsafe_b64decode(t+'='*(-len(t)%4)))['export']
      except Exception: return u[:80]
    p.on('requestfinished',lambda r: '/_serverFn/' in r.url and print('FN',fn_name(r.url)))
    p.on('requestfailed',lambda r: print('REQFAILED',r.url[:160],r.failure))
    p.on('console',lambda m: m.type=='error' and 'ERR_FAILED' not in m.text and print('CONSOLE',m.text[:300]))
    await p.goto(APP+'/auth',wait_until='networkidle')
    await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS[role]))
    return c,p
  async def shot(p,name): await p.screenshot(path=str(OUT/f'{name}.png'))
  async def confirm(p,label):
    await p.get_by_role('alertdialog').or_(p.get_by_role('dialog')).get_by_role('button',name=label,exact=True).click()
  async def next_step(p,label):
    region=p.get_by_role('region',name=re.compile('^Now:'))
    await region.get_by_role('button',name=re.compile(label)).click(timeout=60000)
  async def status_of(p):
    await p.goto(APP+f'/requests/{RQ}',wait_until='domcontentloaded')
    await p.get_by_text('Synthetic Committee Tech').first.wait_for(timeout=60000)
    return await p.locator('body').inner_text()

  async with async_playwright() as pw:
    browser=await pw.chromium.launch(headless=True)
    c,p=await ctx(browser,'admin')
    try:
      # Request already handed to the committee reads "With committee", not "Submitted".
      assert 'With committee' in await status_of(p), 'request should show With committee'
      await p.goto(APP+'/requests?tab=review',wait_until='domcontentloaded')
      await p.get_by_text('With committee').first.wait_for(timeout=60000)
      print('request: With committee shown in detail and list')

      # 1. Plan the meeting with one agenda item from the radar.
      await p.goto(APP+'/manage/committee/meetings',wait_until='domcontentloaded')
      await p.get_by_role('button',name='Plan a meeting').first.click(timeout=60000)
      d=p.get_by_role('dialog')
      await d.get_by_label('Title').fill(TITLE)
      await d.get_by_label('Date and time').fill('2026-12-01T10:00')
      await d.get_by_role('button',name='Next').click()
      assert await d.get_by_role('checkbox').nth(0).get_attribute('data-state')=='checked', 'members invited by default'
      await d.get_by_role('button',name='Next').click()
      await d.get_by_placeholder('Search…').fill('Synthetic Committee')
      await d.locator('li').filter(has_text='Synthetic Committee Tech').get_by_role('checkbox').click(timeout=60000)
      await d.get_by_role('group',name='Agenda source').get_by_role('button',name='Requests').click()
      for name,*_ in OUTCOMES.values():
        await d.get_by_placeholder('Search…').fill(name)
        await d.locator('li').filter(has_text=name).get_by_role('checkbox').click(timeout=60000)
      await d.get_by_role('button',name='Create with 5 items').click()
      await d.wait_for(state='hidden',timeout=60000)
      mid=val(f"select id from public.committee_meetings where title='{TITLE}'"); assert mid, 'meeting not created'
      aid=val(f"select id from public.committee_agenda_items where meeting_id='{mid}' and source_kind='radar'"); assert aid, 'agenda missing'
      req_items={rid: val(f"select id from public.committee_agenda_items where meeting_id='{mid}' and source_ref='{rid}'") for rid in OUTCOMES}
      assert all(req_items.values()), f'request agenda items missing: {req_items}'
      for rid in OUTCOMES:
        assert val(f"select committee_outcome from public.technology_requests where id='{rid}'")=='pending', 'request not marked with committee'
      print('meeting planned: 1 radar technology + 4 requests (requests now With committee)')

      # 2. Proposal on the item (while still in agenda).
      await p.goto(APP+f'/manage/committee/items/{aid}',wait_until='domcontentloaded')
      await p.get_by_role('combobox',name='Proposal').select_option('move',timeout=60000)
      await p.get_by_role('combobox',name='To ring').select_option('adopt')
      await p.get_by_role('button',name='Save proposal').click()
      await p.get_by_text('Proposal saved').first.wait_for(timeout=30000)

      # 3. Review, then open the session and mark attendance.
      await p.goto(APP+f'/manage/committee/meetings/{mid}',wait_until='domcontentloaded')
      await next_step(p,'Send agenda to review')
      await p.get_by_text('Agenda sent to review').first.wait_for(timeout=30000)
      await next_step(p,'Open the session'); await confirm(p,'Open session')
      await p.get_by_text('Session opened').first.wait_for(timeout=30000)
      # Quorum 2: only the chair and the (non-voting) observer present -> a decision is refused.
      for n in ('Chair Person','Observer Three'):
        await p.get_by_label(f'Attendance for {n}').select_option('present')
        await p.wait_for_timeout(800)
      for _ in range(30):
        if val(f"select count(*) from public.committee_attendance where meeting_id='{mid}' and status='present'")=='2': break
        await p.wait_for_timeout(500)
      first=list(req_items.values())[0]
      await p.goto(APP+f'/manage/committee/items/{first}',wait_until='domcontentloaded')
      await p.get_by_role('radio',name=re.compile('^Approve')).check(timeout=60000)
      await p.get_by_label('Reason (required)',exact=True).fill('Quorum probe')
      await p.wait_for_timeout(1500)
      assert await p.get_by_role('button',name='Record decision').is_disabled(), 'decision must be blocked without quorum'
      assert val(f"select coalesce(outcome,'-') from public.committee_agenda_items where id='{first}'")=='-'
      print('quorum enforced: observer does not count')
      await p.goto(APP+f'/manage/committee/meetings/{mid}',wait_until='domcontentloaded')
      await p.get_by_label('Attendance for Member Two').select_option('present',timeout=60000)
      for _ in range(30):
        if val(f"select count(*) from public.committee_attendance where meeting_id='{mid}' and status='present'")=='3': break
        await p.wait_for_timeout(500)
      else: raise AssertionError('attendance not saved')
      print('review + session + attendance OK')

      # 4. Vote and decide.
      await next_step(p,'Decide the next item')
      await p.wait_for_url(re.compile('/items/'),timeout=60000)
      for n in ('Chair Person','Member Two'):
        await p.get_by_role('group',name=f'Vote of {n}').get_by_role('button',name='for').click(timeout=60000)
        await p.wait_for_timeout(800)
      await p.get_by_text(re.compile(r'Votes:\s*2 for')).wait_for(timeout=30000)
      assert await p.get_by_role('group',name='Vote of Observer Three').count()==0, 'observer must not vote'
      await p.get_by_role('radio',name=re.compile('^Approve')).check()
      await p.get_by_label('Reason (required)',exact=True).fill('Proven in two teams')
      await p.get_by_role('button',name='Record decision').click(); await confirm(p,'Record decision')
      await p.get_by_text('Decision recorded').first.wait_for(timeout=30000)
      assert val(f"select outcome from public.committee_agenda_items where id='{aid}'")=='approved'
      assert val(f"select count(*) from public.committee_votes where agenda_item_id='{aid}'")=='2'
      print('votes + decision OK (observer has no vote)')
      for rid,iid in req_items.items():
        name,radio,*_=OUTCOMES[rid]
        await p.goto(APP+f'/manage/committee/items/{iid}',wait_until='domcontentloaded')
        await p.get_by_role('radio',name=re.compile('^'+radio)).check(timeout=60000)
        await p.get_by_label('Reason (required)',exact=True).fill(f'E2E reason for {name}')
        # Batch G: an outcome against the vote result (here: no votes) needs an override reason.
        ov=p.get_by_label('Override reason (required)')
        if await ov.count(): await ov.fill('No votes were cast on this request item.')
        await p.get_by_role('button',name='Record decision').click(); await confirm(p,'Record decision')
        await p.get_by_text('Decision recorded').first.wait_for(timeout=30000)
      got=val(f"select string_agg(outcome,',' order by outcome) from public.committee_agenda_items where meeting_id='{mid}' and source_kind='request'")
      assert got=='approved,changes_requested,deferred,rejected', got
      ids=','.join("'"+r+"'" for r in OUTCOMES)
      assert val(f"select count(*) from public.technology_requests where committee_outcome='pending' and id in ({ids})")=='4', 'outcome leaked before final minutes'
      print('request items decided: Approve / Reject / Defer / Request changes')

      # 5. Follow-up, then finalize the minutes.
      await p.goto(APP+f'/manage/committee/meetings/{mid}',wait_until='domcontentloaded')
      await p.get_by_label('Follow-up',exact=True).fill('Update platform guidance',timeout=60000)
      await p.locator('label').filter(has_text=re.compile('^Owner')).locator('select').select_option(CH)
      await p.get_by_role('button',name='Add follow-up').click()
      await p.get_by_text('Follow-up added').first.wait_for(timeout=30000)
      await next_step(p,'Finalize the minutes'); await confirm(p,'Finalize')
      await p.get_by_text('Minutes finalized').first.wait_for(timeout=30000)
      assert val(f"select status from public.committee_meetings where id='{mid}'")=='finalized'
      print('follow-up + finalize OK')

      # 6. Exports: minutes PDF + Excel, decisions Excel.
      for btn in ('Minutes (PDF)','Excel'):
        async with p.expect_download(timeout=60000) as dl:
          await p.get_by_role('button',name=btn,exact=True).click()
        f=await dl.value; path=OUT/f.suggested_filename; await f.save_as(str(path))
        assert path.stat().st_size>500, f'{btn} export empty'
      await shot(p,'meeting-finalized')
      await p.goto(APP+'/manage/committee/decisions',wait_until='domcontentloaded')
      async with p.expect_download(timeout=60000) as dl:
        await p.get_by_role('button',name='Export Excel').click(timeout=60000)
      assert (await dl.value).suggested_filename.endswith('.xlsx')
      print('exports PDF/Excel OK')

      # 7. Apply to the radar.
      await p.goto(APP+f'/manage/committee/meetings/{mid}',wait_until='domcontentloaded')
      await next_step(p,'Apply the next approved change')
      await p.wait_for_url(re.compile('/items/'),timeout=60000)
      await p.get_by_role('button',name='Apply to radar').click(timeout=60000); await confirm(p,'Apply to radar')
      await p.wait_for_timeout(2000)
      ring=val("select data->>'ring' from public.radar_items where id='cm-move'")
      assert ring=='adopt', f'ring after apply: {ring}'
      print('apply to radar OK')

      # 8. Follow-up tracking.
      await p.goto(APP+'/manage/committee/actions',wait_until='domcontentloaded')
      await p.get_by_text('Update platform guidance').first.wait_for(timeout=60000)
      print('follow-up tracked')

      # 9. The four requests followed the committee automatically.
      notes=val(f"select count(*) from public.notifications where user_id='{USERS['editor'].id}' and dedupe_key like 'request-committee:%'")
      assert notes=='4', f'in-app notices: {notes}'
      print('requests updated + 4 in-app notices (no email)')
    except Exception:
      if not p.is_closed(): await shot(p,'fail'); print('TOASTS:',await p.locator('[data-sonner-toast]').all_inner_texts()); print('FAIL TEXT:',(await p.locator('body').inner_text())[-1500:])
      raise
    await c.close()

    # Requester view: status badge and committee timeline entry per outcome.
    c,p=await ctx(browser,'editor')
    for rid,(name,_,badge,title) in OUTCOMES.items():
      await p.goto(APP+f'/requests/{rid}',wait_until='domcontentloaded')
      await p.get_by_text(title).first.wait_for(timeout=60000)
      assert badge in await p.locator('body').inner_text(), f'{name}: badge {badge} missing'
    await shot(p,'request-after-committee')
    await c.close()
    print('requester sees Approved / Rejected / Deferred / Needs info with committee timeline')

    # Committee roles: each person sees their own role; a non-member viewer is kept out.
    for role,label in (('admin','Chair'),('editor','Member'),('other','Observer')):
      c,p=await ctx(browser,role)
      await p.goto(APP+'/manage/committee',wait_until='domcontentloaded')
      await p.get_by_text('Viewing as').first.wait_for(timeout=60000)
      txt=await p.get_by_text('Viewing as').first.inner_text()
      assert label in txt, f'{role}: expected {label}, got {txt}'
      await c.close()
    c,p=await ctx(browser,'viewer')
    await p.goto(APP+'/manage/committee',wait_until='domcontentloaded'); await p.wait_for_timeout(5000)
    assert await p.get_by_text('Viewing as').count()==0 and await p.get_by_text(TITLE).count()==0, 'non-member viewer must not see the committee'
    await c.close()
    print('roles: Chair / Member / Observer views; non-member viewer kept out')

    # Dark phone layout of the meeting workspace.
    c,p=await ctx(browser,'admin',viewport={'width':390,'height':844},color_scheme='dark')
    await p.evaluate('()=>localStorage.setItem("radar-theme-choice","dark")')
    await p.goto(APP+f'/manage/committee/meetings/{mid}',wait_until='domcontentloaded')
    await p.get_by_text(TITLE).first.wait_for(timeout=60000)
    assert await p.evaluate("document.documentElement.classList.contains('dark')"), 'dark not applied'
    over=await p.evaluate('document.documentElement.scrollWidth-window.innerWidth')
    await shot(p,'meeting-dark-phone')
    assert over<=1, f'horizontal overflow {over}px on phone'
    await c.close(); await browser.close()
  assert not errors, errors
  print('committee-flow browser acceptance: meeting, agenda (radar + requests), review, quorum, votes, four outcomes, finalize, apply, follow-up, exports, request outcomes + notices, roles, dark phone verified')

asyncio.run(main())
