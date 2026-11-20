# R05 browser acceptance: the real SsoSettings screen against the disposable database only.
# Two test admins (A requests, B reviews). Never touches the shared backend.
import asyncio, json, os, subprocess
from pathlib import Path
from playwright.async_api import async_playwright

SHOTS = Path('/tmp/browser/r05'); SHOTS.mkdir(parents=True, exist_ok=True)
A = 'a5100000-0000-4000-8000-000000000001'; B = 'a5100000-0000-4000-8000-000000000002'
assert os.environ.get('RADAR_DISPOSABLE_DB', '').startswith('/tmp/radar-db-') and os.environ['PGHOST'] == os.environ['RADAR_DISPOSABLE_DB']

def psql(q):
    r = subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', q], text=True, capture_output=True)
    return r.returncode, r.stdout.strip(), r.stderr.strip()

def sql(q):
    c, out, err = psql(q)
    if c: raise RuntimeError(err)
    return out

lit = lambda v: '$q$' + (v if isinstance(v, str) else json.dumps(v)) + '$q$'
def as_admin(uid, body):
    claims = json.dumps({'sub': uid, 'role': 'authenticated', 'aal': 'aal2'})
    return f"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims',{lit(claims)},true); {body}; COMMIT;"

def rpc(uid, fn, a):
    a = a or {}
    if fn == 'security_settings_pending':
        body = "SELECT coalesce(jsonb_agg(t),'[]'::jsonb) FROM public.security_settings_pending() t"
    elif fn == 'security_settings_update':
        rv = 'NULL' if not a.get('_review') else lit(a['_review']) + '::uuid'
        body = f"SELECT to_jsonb(public.security_settings_update({lit(a['_changes'])}::jsonb,{lit(a['_reason'])},{lit(a['_expected'])}::timestamptz,{rv}))"
    elif fn == 'security_settings_request':
        body = f"SELECT to_jsonb(public.security_settings_request({lit(a['_changes'])}::jsonb,{lit(a['_reason'])},{lit(a['_expected'])}::timestamptz))"
    elif fn == 'security_settings_review':
        body = f"SELECT to_jsonb(public.security_settings_review({lit(a['_id'])}::uuid,{'true' if a['_approve'] else 'false'},{lit(a['_reason'])}))"
    else:
        return {'data': None, 'error': {'code': 'PGRST202', 'message': 'unknown'}}
    c, out, err = psql(as_admin(uid, body))
    if c:
        line = next((l for l in err.splitlines() if l.startswith('ERROR:')), err)
        return {'data': None, 'error': {'message': line.replace('ERROR:', '').strip()}}
    rows = [l for l in out.splitlines() if l not in ('BEGIN', 'COMMIT', 'SET') and not l.startswith('set_config')]
    val = rows[-1] if rows else 'null'  # the function result is the last line before COMMIT
    return {'data': json.loads(val), 'error': None}

setting = lambda k: sql(f"SELECT value->>'{k}' FROM public.radar_config WHERE key='settings'")
reviews = lambda: sql("SELECT coalesce(string_agg(status,',' ORDER BY created_at),'') FROM public.security_setting_reviews")

SUPA = """const call=(p,b)=>fetch('/r05-local/'+p,{method:'POST',body:JSON.stringify(b)}).then(r=>r.json());
const actor=new URLSearchParams(location.search).get('as');
export const supabase={rpc:(fn,args)=>call('rpc',{actor,fn,args}),from:()=>({select:()=>({eq:()=>({maybeSingle:()=>call('version',{})})})})};"""
STORE = """import React from '/node_modules/.vite/deps/react.js';
const EMPTY={};
export function useRadarStore(){const[s,setS]=React.useState(EMPTY);
const refresh=async()=>{setS(await fetch('/r05-local/settings',{method:'POST'}).then(r=>r.json()));};
React.useEffect(()=>{void refresh();},[]);
return{settings:s,setSettings:async()=>false,refresh};}"""
AUTH = """import React from '/node_modules/.vite/deps/react.js';
const actor=new URLSearchParams(location.search).get('as');
export const AuthContext=React.createContext(null);
export const useAuth=()=>({user:{id:actor,app_metadata:{provider:'email',providers:['email']}},role:'admin'});"""
HTML = """<html><body><div id="app"></div><script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module">import '/src/styles.css';import React from '/node_modules/.vite/deps/react.js';import ReactDOM from'/node_modules/.vite/deps/react-dom_client.js';import{I18nProvider}from'/src/lib/i18n-provider.tsx';import{SsoSettings}from'/src/components/SsoSettings.tsx';ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(I18nProvider,null,React.createElement(SsoSettings)));</script></body></html>"""

def react_version():
    import re, urllib.request
    src = urllib.request.urlopen('http://localhost:8080/src/components/SsoSettings.tsx').read().decode()
    return re.search(r'/node_modules/\.vite/deps/react\.js(\?v=[0-9a-f]+)?', src).group(1) or ''

async def main():
    v = react_version()
    global STORE, AUTH, HTML
    STORE, AUTH = (x.replace("react.js'", f"react.js{v}'") for x in (STORE, AUTH))
    HTML = HTML.replace("react.js'", f"react.js{v}'").replace("react-dom_client.js'", f"react-dom_client.js{v}'")
    sql(f"""INSERT INTO auth.users(id,email,encrypted_password) VALUES('{A}','a@r05ui.invalid','x'),('{B}','b@r05ui.invalid','x');
UPDATE public.user_roles SET role='admin' WHERE user_id IN ('{A}','{B}');
BEGIN; SELECT set_config('app.security_settings','on',true);
INSERT INTO public.radar_config(key,value) VALUES('settings','{{"title":"Radar","requireAdminMfa":true,"signupMode":"invite_only","ssoEnabled":false,"allowedDomains":[]}}')
ON CONFLICT(key) DO UPDATE SET value=excluded.value; COMMIT;""")
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        page = await context.new_page(); errors = []
        page.on('pageerror', lambda e: (errors.append(str(e)), print('PAGEERROR', e, flush=True)))
        page.on('console', lambda m: m.type == 'error' and print('CONSOLE', m.text, flush=True))
        await context.route_web_socket('**/*', lambda ws: ws.close())

        async def route(r):
            u = r.request.url
            if '/r05-local/rpc' in u:
                d = r.request.post_data_json
                return await r.fulfill(json=rpc(d['actor'], d['fn'], d.get('args')))
            if '/r05-local/version' in u:
                return await r.fulfill(json={'data': {'updated_at': sql("SELECT updated_at FROM public.radar_config WHERE key='settings'")}, 'error': None})
            if '/r05-local/settings' in u:
                return await r.fulfill(json=json.loads(sql("SELECT value FROM public.radar_config WHERE key='settings'")))
            js = lambda b: r.fulfill(content_type='application/javascript', body=b)
            if '/src/integrations/supabase/client.ts' in u: return await js(SUPA)
            if '/src/lib/radar-store.tsx' in u: return await js(STORE)
            if '/src/lib/auth.tsx' in u: return await js(AUTH)
            if '/r05-test' in u: return await r.fulfill(content_type='text/html', body=HTML)
            if not u.startswith('http://localhost:8080/') or any(x in u for x in ('/api/', '/_serverFn/', '/auth/v1/', '/rest/v1/')):
                return await r.fulfill(json={})
            await r.continue_()
        await context.route('**/*', route)

        async def open_as(uid):
            await page.goto(f'http://localhost:8080/r05-test?as={uid}')
            await page.locator('#sso-mfa[data-state="checked"], #sso-mfa[data-state="unchecked"]').wait_for()
            await page.wait_for_timeout(600)
        status = lambda t: page.get_by_text(t, exact=False).first.wait_for()

        # 1. Admin A asks to turn off two-step verification (weakening) -> request, not applied.
        await open_as(A)
        await page.locator('#sso-mfa[data-state="checked"]').wait_for()
        await page.locator('#sso-mfa').click()
        await page.get_by_role('button', name='Request approval').click()
        await status('Enter a reason of at least 5 characters'); print('reason required before request')
        await page.locator('#sec-reason').fill('Pilot: MFA app outage')
        await page.get_by_role('button', name='Request approval').click()
        await status('Request sent. Another admin must approve it.')
        assert setting('requireAdminMfa') == 'true' and reviews() == 'pending'
        await page.reload(); await status('Waiting for another admin')
        assert await page.get_by_role('button', name='Approve', exact=True).count() == 0
        await page.screenshot(path=str(SHOTS / '1_requested.png')); print('A requested; MFA still on; A cannot approve own request')

        # 2. Admin B approves with a reason.
        await open_as(B); await status('Requested by another admin')
        await page.locator('#sec-reason').fill('Verified outage ticket')
        await page.get_by_role('button', name='Approve', exact=True).click()
        await status('Approved. The requester can now apply it.')
        assert setting('requireAdminMfa') == 'true' and reviews() == 'approved'
        await page.screenshot(path=str(SHOTS / '2_approved.png')); print('B approved; nothing applied yet')

        # 3. Admin A applies the approved change once.
        await open_as(A)
        await page.locator('#sec-reason').fill('Applying approved change')
        await page.get_by_role('button', name='Apply approved change').click()
        await status('Approved change applied')
        assert setting('requireAdminMfa') == 'false'
        await page.get_by_role('button', name='Apply approved change').wait_for(state='detached', timeout=5000)
        audit = sql(f"SELECT count(*) FROM public.admin_activity WHERE action='security_settings.update' AND user_id='{A}'")
        await page.screenshot(path=str(SHOTS / '3_applied.png')); print('A applied; MFA off; audit rows', audit, '; reviews', reviews())

        # 4. Strengthening saves directly with a reason.
        await open_as(A)
        await page.locator('#sso-mfa[data-state="unchecked"]').wait_for()
        await page.locator('#sso-mfa').click()
        await page.locator('#sec-reason').fill('Restore MFA after outage')
        await page.get_by_role('button', name='Save', exact=True).click()
        await status('Saved')
        assert setting('requireAdminMfa') == 'true'; print('strengthening saved directly')

        # 5. A asks again; B rejects; nothing changes and A cannot apply.
        await open_as(A)
        await page.locator('#sso-mfa[data-state="checked"]').wait_for()
        await page.locator('#sso-mfa').click()
        await page.locator('#sec-reason').fill('Second request to disable MFA')
        await page.get_by_role('button', name='Request approval').click()
        await status('Request sent. Another admin must approve it.')
        await open_as(B); await status('Requested by another admin')
        await page.locator('#sec-reason').fill('No justification attached')
        await page.get_by_role('button', name='Reject', exact=True).click()
        await status('Rejected')
        await page.screenshot(path=str(SHOTS / '5_rejected.png'))
        await open_as(A)
        assert await page.get_by_role('button', name='Apply approved change').count() == 0
        assert await page.get_by_text('Security change requests').count() == 0
        assert setting('requireAdminMfa') == 'true'
        print('B rejected; MFA still on; A has nothing to apply; reviews', reviews())

        assert not errors, errors
        print('R05 UI flow passed')
        await browser.close()

asyncio.run(main())
