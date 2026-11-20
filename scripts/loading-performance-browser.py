import asyncio, json, sys, os
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, literal, APP
from playwright.async_api import async_playwright
from openpyxl import load_workbook
OUT=Path('/tmp/browser/loading-fix'); OUT.mkdir(parents=True,exist_ok=True)
async def main():
  seed_users()
  sql("alter table public.ai_suggestions drop constraint ai_suggestions_period_check; alter table public.ai_suggestions add constraint ai_suggestions_period_check check(period is null or period ~ '^[0-9]{4}-[0-9]{2}$')")
  sql("update public.feature_flags set enabled=true where key in ('ai_analyst','ai_monthly_review')")
  candidate={'summary':'Synthetic candidate report','candidates':[{'name':'New, "Tool"','quadrant':'Tools','ring':'assess','maturity':'growing','reason':'First line\nSecond line','source':'Official, documentation'}]}
  review={'summary':'Synthetic review report','reviews':[{'ref':'local-tool','name':'=2+2','current':'trial','suggested':'hold','action':'move','reason':'Maintenance ended','source':'Release notes'}]}
  for index,(kind,content,decision) in enumerate([('monthly_candidates',candidate,{'c:New, "Tool"':'dismissed'}),('monthly_ring_review',review,{'r:local-tool':'accepted'})]):
    sql(f"insert into public.ai_suggestions(id,kind,content,model,provider_host,prompt_version,created_by,period,item_status) values('a1560000-0000-4000-8000-00000000000{index+5}',{literal(kind)},{literal(json.dumps(content))}::jsonb,'local/model','local.invalid','local',{literal(USERS['admin'].id)},'2026-11',{literal(json.dumps(decision))}::jsonb)")
  backend=FakeBackend(); srv=backend.serve(); errors=[]; starts=[]
  async def handle(route):
    if urlparse(route.request.url).hostname in ('fonts.googleapis.com','fonts.gstatic.com'):
      await route.fulfill(status=200,content_type='text/css',body=''); return
    if urlparse(route.request.url).path.startswith('/rest/v1/radar_'):
      starts.append((urlparse(route.request.url).path,asyncio.get_running_loop().time()))
    if '/_serverFn/' in route.request.url:
      await asyncio.sleep(2)
    await backend.handle(route)
  async def ws_route(ws):
    if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
    else: await ws.close()
  try:
    async with async_playwright() as p:
      browser=await p.chromium.launch(headless=True)
      for role,width,height in [('admin',1280,1800),('editor',390,844)]:
        context=await browser.new_context(viewport={'width':width,'height':height},accept_downloads=True)
        await context.route('**/*',handle); await context.route_web_socket('**/*',ws_route)
        page=await context.new_page(); page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda msg: errors.append(msg.text) if msg.type=='error' else None)
        await page.goto(APP+'/auth',wait_until='networkidle')
        await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS[role]))
        starts.clear()
        await page.goto(APP+'/ai-suggest',wait_until='domcontentloaded')
        await page.get_by_role('status',name='Loading AI suggestions',exact=True).wait_for(timeout=60000)
        await page.screenshot(path=str(OUT/f'{role}-loading.png'))
        button=page.get_by_role('button',name='Export Excel',exact=True)
        await button.wait_for(timeout=90000)
        await page.get_by_text('New, "Tool"',exact=True).wait_for(timeout=60000)
        assert await button.is_enabled()
        counts={path:sum(p==path for p,t in starts) for path,t in starts}
        assert counts.get('/rest/v1/radar_items')==1,counts
        assert counts.get('/rest/v1/radar_config')==1,counts
        item_start=next(t for p,t in starts if p=='/rest/v1/radar_items')
        config_start=next(t for p,t in starts if p=='/rest/v1/radar_config')
        assert abs(item_start-config_start)<0.15,(item_start,config_start)
        print(role,'radar request counts',counts,'parallel start gap ms',round(abs(item_start-config_start)*1000))
        async with page.expect_download() as download_info:
          await button.click()
        download=await download_info.value
        assert download.suggested_filename=='ai-suggest-2026-11.xlsx'
        path=OUT/f'{role}.xlsx'; await download.save_as(str(path))
        assert path.stat().st_size>1000
        wb=load_workbook(path,data_only=False); assert wb.sheetnames==['AI Suggest']
        ws=wb.active; values=list(ws.values)
        assert values[0]==('Section','Name','Quadrant','Current ring','Suggested ring','Maturity','Reason','Source','Decision'),values
        byname={r[1]:r for r in values[1:]}
        assert byname['New, "Tool"'][6:] == ('First line\nSecond line','Official, documentation','dismissed'),values
        assert byname["'=2+2"][0]=='Ring move' and byname["'=2+2"][3:5]==('trial','hold') and byname["'=2+2"][8]=='accepted',values
        assert all(c.data_type!='f' for row in ws for c in row)
        assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        await page.screenshot(path=str(OUT/f'{role}.png'))
        print(role, 'downloaded workbook verified:',len(values)-1,'records, no formulas, no overflow')
        await context.close()
      for role in ['viewer','guest','mfa']:
        if role=='mfa':
          sql("update public.radar_config set value=jsonb_set(value,'{requireAdminMfa}','true') where key='settings'")
        ctx=await browser.new_context(viewport={'width':1280,'height':1800})
        await ctx.route('**/*',handle); await ctx.route_web_socket('**/*',ws_route)
        page=await ctx.new_page()
        await page.goto(APP+'/auth',wait_until='networkidle')
        if role!='guest':
          await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin' if role=='mfa' else role]))
        if role=='mfa': await page.evaluate("sessionStorage.setItem('radar-recovery-mfa','1')")
        await page.goto(APP+'/ai-suggest',wait_until='domcontentloaded')
        if role=='guest':
          await page.wait_for_url('**/auth',timeout=60000)
        elif role=='mfa':
          await page.get_by_role('heading',name='Two-step verification').wait_for(timeout=60000)
          assert await page.get_by_text('New, "Tool"',exact=True).count()==0
        else:
          await page.get_by_text('Editors and admins only.',exact=True).wait_for(timeout=60000)
          assert await page.get_by_text('New, "Tool"',exact=True).count()==0
        await page.screenshot(path=str(OUT/f'{role}-guard.png'))
        print(role,'access guard preserved')
        await page.wait_for_load_state('networkidle')
        await ctx.unroute_all(behavior='wait')
        await ctx.close()
      await browser.close()
  finally:
    srv.shutdown()
  assert not errors,errors
  assert not backend.foreign,backend.foreign
  print('loading performance browser acceptance passed')
asyncio.run(main())
