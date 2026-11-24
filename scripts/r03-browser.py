import asyncio,json,os,subprocess
APP=os.environ.get('R03_APP_URL','http://localhost:8080')
from pathlib import Path
from playwright.async_api import async_playwright
Path('/tmp/browser/r03').mkdir(parents=True,exist_ok=True)
A='a1000000-0000-4000-8000-000000000001';B='a1000000-0000-4000-8000-000000000002';C='a1000000-0000-4000-8000-000000000003'
assert os.environ.get('RADAR_DISPOSABLE_DB','').startswith('/tmp/radar-db-') and os.environ['PGHOST']==os.environ['RADAR_DISPOSABLE_DB']
def sql(q):
 r=subprocess.run(['psql','-v','ON_ERROR_STOP=1','-At','-c',q],text=True,capture_output=True)
 if r.returncode: raise RuntimeError(r.stderr)
 return r.stdout.strip()
async def main():
 sql(f"INSERT INTO auth.users(id,email) VALUES('{A}','a@r03.invalid'),('{B}','b@r03.invalid'),('{C}','c@r03.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id IN ('{A}','{B}','{C}'); BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{{\"sub\":\"{A}\",\"role\":\"authenticated\"}}',true); SELECT public.admin_account_action_request('{B}','demote','viewer'); COMMIT;")
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True);context=await browser.new_context(viewport={'width':1280,'height':1800}); page=await context.new_page();errors=[];page.on('pageerror',lambda e:(errors.append(str(e)),print('ERROR',str(e),flush=True)))
  await context.route_web_socket('**/*',lambda ws:ws.close())
  actor=C
  async def route(r):
   nonlocal actor
   u=r.request.url
   if '/r03-local/list' in u:
    body=sql(f"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{{\"sub\":\"{actor}\",\"role\":\"authenticated\"}}',true); SELECT coalesce(jsonb_agg(t),'[]'::jsonb) FROM (SELECT id,target_user,requested_by,action,new_role,status,expires_at,decided_by FROM public.admin_account_action_requests)t; ROLLBACK;")
    await r.fulfill(json=json.loads(next(x for x in body.splitlines() if x.startswith('['))));return
   if '/r03-local/decide' in u:
    data=r.request.post_data_json
    sql(f"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{{\"sub\":\"{actor}\",\"role\":\"authenticated\"}}',true); SELECT public.admin_account_action_decide('{data['id']}',{'true' if data['approve'] else 'false'}); COMMIT;")
    await r.fulfill(json={'ok':True});return
   if '/src/lib/admin-actions.functions.ts' in u:
    await r.fulfill(content_type='application/javascript',body="export const listAdminActions=async()=>fetch('/r03-local/list').then(r=>r.json());export const decideAdminAction=async({data})=>fetch('/r03-local/decide',{method:'POST',body:JSON.stringify(data)}).then(r=>r.json());");return
   if '/src/lib/auth.tsx' in u:
    await r.fulfill(content_type='application/javascript',body=f"import React from '/node_modules/.vite/deps/react.js';export const AuthContext=React.createContext(null);export const useAuth=()=>({{user:{{id:'{actor}'}},role:'admin'}});");return
   if '/r03-test' in u:
    html='''<html><body><div id="app"></div><script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module">import '/src/styles.css';import React from '/node_modules/.vite/deps/react.js';import ReactDOM from'/node_modules/.vite/deps/react-dom_client.js';import{I18nProvider}from'/src/lib/i18n-provider.tsx';import{PendingAdminActions}from'/src/components/PendingAdminActions.tsx';ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(I18nProvider,null,React.createElement(PendingAdminActions)));</script></body></html>'''
    await r.fulfill(content_type='text/html',body=html);return
   if not u.startswith(APP+'/') or '/api/' in u or '/_serverFn/' in u or '/auth/v1/' in u or '/rest/v1/' in u:
    await r.fulfill(json={});return
   await r.continue_()
  await context.route('**/*',route)
  await page.goto(APP+'/r03-test');await page.get_by_role('button',name='Approve',exact=True).wait_for();await page.get_by_role('button',name='Approve',exact=True).click();await page.get_by_role('alertdialog').wait_for();await page.screenshot(path='/tmp/browser/r03/confirm.png');print('dialog',await page.get_by_role('alertdialog').inner_text())
  await page.get_by_role('alertdialog').get_by_role('button',name='Cancel',exact=True).click();await page.get_by_role('alertdialog').wait_for(state='hidden');assert sql(f"SELECT role FROM public.user_roles WHERE user_id='{B}'")=='admin';print('UI cancellation preserved admin')
  await page.get_by_role('button',name='Approve',exact=True).click();await page.get_by_role('alertdialog').get_by_role('button',name='Confirm',exact=True).click();await page.get_by_text('Decision saved.',exact=True).wait_for();await page.get_by_role('alertdialog').wait_for(state='hidden');await page.screenshot(path='/tmp/browser/r03/completed.png');print('UI completed; role',sql(f"SELECT role FROM public.user_roles WHERE user_id='{B}'"));print('errors',errors)
  actor=A;await page.reload();await page.get_by_text('completed · expires',exact=False).wait_for();assert await page.get_by_role('button',name='Approve',exact=True).count()==0;assert await page.get_by_role('button',name='Reject',exact=True).count()==0
  actor=C;sql(f"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{{\"sub\":\"{A}\",\"role\":\"authenticated\"}}',true); SELECT public.admin_account_action_request('{B}','suspend'); COMMIT; UPDATE public.admin_account_action_requests SET status='failed',decided_by='{C}' WHERE action='suspend';")
  await page.reload();await page.get_by_text('Execution needs operator review.',exact=False).wait_for();assert await page.get_by_role('button',name='Retry',exact=True).count()==0;await page.screenshot(path='/tmp/browser/r03/reconciliation.png');print('UI uncertain execution requires operator review; retry absent')
  assert not errors
  sql(f"DELETE FROM public.admin_account_action_requests; DELETE FROM auth.users WHERE id IN ('{A}','{B}','{C}');")
  await browser.close()
try:
 asyncio.run(main())
finally:
 try: sql(f"DELETE FROM public.admin_account_action_requests; DELETE FROM auth.users WHERE id IN ('{A}','{B}','{C}');")
 except Exception: pass
