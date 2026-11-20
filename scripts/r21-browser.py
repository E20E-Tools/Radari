# R21 browser acceptance: the real ItemDiscussion section against the disposable database only.
# Two test accounts: A (active admin, follows the item) and V (signed in, no role row).
# Server functions are replaced by a local bridge that runs the same database
# functions as the signed-in actor; never touches the shared backend.
import asyncio, json, os, subprocess, re, urllib.request
from pathlib import Path
from playwright.async_api import async_playwright

SHOTS = Path('/tmp/browser/r21'); SHOTS.mkdir(parents=True, exist_ok=True)
A = 'a2110000-0000-4000-8000-000000000001'; V = 'a2110000-0000-4000-8000-000000000002'
assert os.environ.get('RADAR_DISPOSABLE_DB', '').startswith('/tmp/radar-db-') and os.environ['PGHOST'] == os.environ['RADAR_DISPOSABLE_DB']

def psql(q):
    r = subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', q], text=True, capture_output=True)
    return r.returncode, r.stdout.strip(), r.stderr.strip()

def sql(q):
    c, out, err = psql(q)
    if c: raise RuntimeError(err)
    return out

lit = lambda v: '$q$' + str(v) + '$q$'
def as_user(uid, body):
    claims = json.dumps({'sub': uid, 'role': 'authenticated', 'aal': 'aal2'})
    return f"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims',{lit(claims)},true); {body}; COMMIT;"

def call(uid, fn, d):
    if fn == 'list':
        body = f"""SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'itemId',c.item_id,'userId',c.user_id,
          'author',coalesce(a.display_name,'Member'),'body',c.body,'parentId',c.parent_id,'createdAt',c.created_at,
          'editedAt',c.edited_at,'hiddenBy',c.hidden_by,'hiddenReason',c.hidden_reason) ORDER BY c.created_at),'[]'::jsonb)
          FROM public.item_comments c LEFT JOIN public.comment_authors(array(SELECT user_id FROM public.item_comments)) a ON a.user_id=c.user_id
          WHERE c.item_id={lit(d['itemId'])}"""
    elif fn == 'add':
        p = 'NULL' if not d.get('parentId') else lit(d['parentId']) + '::uuid'
        body = f"SELECT to_jsonb(public.item_comment_add({lit(d['itemId'])},{lit(d['body'])},{p}))"
    elif fn == 'edit':
        body = f"SELECT public.item_comment_edit({lit(d['id'])}::uuid,{lit(d['body'])}); SELECT 'null'"
    elif fn == 'hide':
        body = f"SELECT public.item_comment_hide({lit(d['id'])}::uuid,{lit(d['reason'])}); SELECT 'null'"
    elif fn == 'unhide':
        body = f"SELECT public.item_comment_unhide({lit(d['id'])}::uuid); SELECT 'null'"
    else:
        return {'error': 'unknown'}
    c, out, err = psql(as_user(uid, body))
    if c:
        line = next((l for l in err.splitlines() if l.startswith('ERROR:')), err)
        return {'error': line.replace('ERROR:', '').strip()}
    rows = [l for l in out.splitlines() if l not in ('BEGIN', 'COMMIT', 'SET') and not l.startswith('set_config') and l != '']
    return {'data': json.loads(rows[-1]) if rows else None}

FNS = """const actor=new URLSearchParams(location.search).get('as');
const mk=(fn)=>async(o)=>{const r=await fetch('/r21-local',{method:'POST',body:JSON.stringify({actor,fn,data:o?.data})}).then(r=>r.json());if(r.error)throw new Error(r.error);return r.data;};
export const listItemComments=mk('list'),addItemComment=mk('add'),editItemComment=mk('edit'),hideItemComment=mk('hide'),unhideItemComment=mk('unhide');"""
START = "export const useServerFn=(f)=>f;"
AUTH = """const actor=new URLSearchParams(location.search).get('as');
export const useAuth=()=>({user:{id:actor},isAdmin:actor==='%s',role:actor==='%s'?'admin':null,hasRole:actor==='%s'});""" % (A, A, A)
HTML = """<html><body><div id="app" style="max-width:720px;margin:24px auto"></div><script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module">import '/src/styles.css';import React from '/node_modules/.vite/deps/react.jsV';import ReactDOM from'/node_modules/.vite/deps/react-dom_client.jsV';import{Toaster}from'/src/components/ui/sonner.tsx';import{ItemDiscussion}from'/src/components/ItemDiscussion.tsx';ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(React.Fragment,null,React.createElement(ItemDiscussion,{itemId:'r21-ui'}),React.createElement(Toaster)));</script></body></html>"""

async def main():
    src = urllib.request.urlopen('http://localhost:8080/src/components/ItemDiscussion.tsx').read().decode()
    v = (re.search(r'/node_modules/\.vite/deps/react\.js(\?v=[0-9a-f]+)?', src) or re.search(r'react\.js(\?v=[0-9a-f]+)', src)).group(1) or ''
    html = HTML.replace('.jsV', '.js' + v)
    sql(f"""INSERT INTO auth.users(id,email,encrypted_password) VALUES('{A}','khadmin@r21ui.invalid','x'),('{V}','member@r21ui.invalid','x');
UPDATE public.user_roles SET role='admin' WHERE user_id='{A}';
DELETE FROM public.user_roles WHERE user_id='{V}';
INSERT INTO public.radar_items(id,data,sort) VALUES('r21-ui','{{"name":"R21 UI","ring":"assess","quadrant":"tools"}}',1);
INSERT INTO public.user_follows(user_id,item_ids) VALUES('{A}','{{r21-ui}}');""")
    notes = lambda uid: sql(f"SELECT count(*) FROM public.notifications WHERE user_id='{uid}' AND kind='discussion'")
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        page = await context.new_page(); errors = []
        page.on('pageerror', lambda e: (errors.append(str(e)), print('PAGEERROR', e, flush=True)))
        await context.route_web_socket('**/*', lambda ws: ws.close())

        async def route(r):
            u = r.request.url
            if '/r21-local' in u:
                d = r.request.post_data_json
                return await r.fulfill(json=call(d['actor'], d['fn'], d.get('data') or {}))
            js = lambda b: r.fulfill(content_type='application/javascript', body=b)
            if '/src/lib/comments.functions.ts' in u: return await js(FNS)
            if '/src/lib/auth.tsx' in u: return await js(AUTH)
            if '/node_modules/@tanstack/react-start/dist/esm/index.js' in u: return await js(START)
            if '/r21-test' in u: return await r.fulfill(content_type='text/html', body=html)
            if not u.startswith('http://localhost:8080/') or any(x in u for x in ('/api/', '/_serverFn/', '/auth/v1/', '/rest/v1/')):
                return await r.fulfill(json={})
            await r.continue_()
        await context.route('**/*', route)

        async def open_as(uid):
            await page.goto(f'http://localhost:8080/r21-test?as={uid}')
            await page.get_by_role('heading', name='Questions & discussion').wait_for()
            await page.get_by_text('Loading…').wait_for(state='detached')
        see = lambda t: page.get_by_text(t, exact=False).first.wait_for(timeout=8000)

        # 1. Member V asks a question; follower A is notified.
        await open_as(V); await see('No questions yet')
        await page.get_by_label('New question').fill('Is R21 UI ready for production? https://example.com/notes')
        await page.get_by_role('button', name='Post').click()
        await see('Is R21 UI ready for production?')
        await page.get_by_role('link', name='https://example.com/notes').wait_for(timeout=8000)
        assert await page.get_by_role('link', name='https://example.com/notes').count() == 1
        assert await page.get_by_role('button', name='Hide').count() == 0
        assert notes(A) == '1' and notes(V) == '0'
        await page.screenshot(path=str(SHOTS / '1_member_posted.png')); print('V posted; link safe; A notified; V has no Hide')

        # 2. V edits within 15 minutes.
        await page.get_by_role('button', name='Edit').click()
        await page.get_by_label('Edit comment').fill('Is R21 UI ready for production use? https://example.com/notes')
        await page.get_by_role('button', name='Save').click()
        await see('(edited)'); print('V edited own question')

        # 3. Admin A replies.
        await open_as(A); await see('member')
        await page.get_by_role('button', name='Reply').first.click()
        await page.get_by_label('Reply', exact=True).fill('Yes, trial with the platform team first.')
        await page.locator('button:has-text("Reply")').last.click()
        await see('trial with the platform team')
        assert notes(A) == '1', 'reply must not notify followers again'
        await page.screenshot(path=str(SHOTS / '2_admin_replied.png')); print('A replied (one level); no extra follower notice')

        # 4. A hides V's question; reason required; audited.
        await page.get_by_role('button', name='Hide').first.click()
        dlg = page.get_by_role('alertdialog').or_(page.get_by_role('dialog'))
        assert await dlg.get_by_role('button', name='Hide').is_disabled()
        await dlg.get_by_label('Hide reason').fill('Off-topic link')
        await dlg.get_by_role('button', name='Hide').click()
        await see('Hidden: Off-topic link')
        audit = sql("SELECT count(*) FROM public.admin_activity WHERE action='item_comment.hide'")
        assert audit == '1', audit
        await page.screenshot(path=str(SHOTS / '3_admin_hid.png')); print('A hid with reason; audit rows', audit)

        # 5. V still sees own hidden question with the label; cannot edit it.
        await open_as(V); await see('Hidden: Off-topic link')
        assert await page.get_by_role('button', name='Edit').count() == 0
        await page.screenshot(path=str(SHOTS / '4_member_sees_hidden.png')); print('V sees own hidden question, no Edit')

        # 6. A unhides; audited.
        await open_as(A); await page.get_by_role('button', name='Unhide').click()
        await page.get_by_text('Hidden: Off-topic link').wait_for(state='detached')
        assert sql("SELECT count(*) FROM public.admin_activity WHERE action='item_comment.unhide'") == '1'
        await page.screenshot(path=str(SHOTS / '5_unhidden.png')); print('A unhid; audited')

        assert not errors, errors
        print('R21 UI flow passed')
        await browser.close()

asyncio.run(main())
