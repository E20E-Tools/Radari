# R22 browser acceptance: the real ItemTeams, TeamsSection and HoldReportSection
# against the disposable database only. Accounts: A (active admin), O (team owner,
# no role row) and V (signed in, no role row). Server functions are replaced by a
# local bridge running the same database functions as the signed-in actor.
import asyncio, json, os, subprocess, re, urllib.request
from pathlib import Path
from playwright.async_api import async_playwright

SHOTS = Path('/tmp/browser/r22'); SHOTS.mkdir(parents=True, exist_ok=True)
A = 'a2220000-0000-4000-8000-000000000001'; O = 'a2220000-0000-4000-8000-000000000002'; V = 'a2220000-0000-4000-8000-000000000003'
assert os.environ.get('RADAR_DISPOSABLE_DB', '').startswith('/tmp/radar-db-') and os.environ['PGHOST'] == os.environ['RADAR_DISPOSABLE_DB']

def psql(q):
    r = subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', q], text=True, capture_output=True)
    return r.returncode, r.stdout.strip(), r.stderr.strip()

def sql(q):
    c, out, err = psql(q)
    if c: raise RuntimeError(err)
    return out

lit = lambda v: 'NULL' if v is None else '$q$' + str(v) + '$q$'
def as_user(uid, body):
    claims = json.dumps({'sub': uid, 'role': 'authenticated', 'aal': 'aal2'})
    return f"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims',{lit(claims)},true); {body}; COMMIT;"

def call(uid, fn, d):
    if fn == 'itemTeams':
        body = f"""SELECT coalesce(jsonb_agg(jsonb_build_object('teamId',u.team_id,'teamName',t.name,'status',u.status,'since',u.since) ORDER BY u.since),'[]')
          FROM public.team_usage u JOIN public.teams t ON t.id=u.team_id WHERE u.item_id={lit(d['itemId'])}"""
    elif fn == 'teams':
        body = """SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'ownerUserId',t.owner_user_id,
          'usageCount',(SELECT count(*) FROM public.team_usage u WHERE u.team_id=t.id)) ORDER BY t.name),'[]') FROM public.teams t"""
    elif fn == 'save':
        o = 'NULL' if not d.get('ownerUserId') else lit(d['ownerUserId']) + '::uuid'
        i = 'NULL' if not d.get('id') else lit(d['id']) + '::uuid'
        body = f"SELECT to_jsonb(public.team_upsert({i},{lit(d['name'])},{o}))"
    elif fn == 'usage':
        body = f"SELECT public.team_usage_set({lit(d['teamId'])}::uuid,{lit(d['itemId'])},{lit(d.get('status'))},NULL,{lit(d.get('note'))}); SELECT 'null'"
    elif fn == 'suggestions':
        body = """SELECT coalesce(jsonb_agg(jsonb_build_object('itemId',s.item_id,'legacyName',s.legacy_name,'teamId',s.team_id,'teamName',s.team_name)),'[]')
          FROM public.team_usage_suggestions() s"""
    elif fn == 'hold':
        body = "SELECT coalesce(jsonb_agg(to_jsonb(h)),'[]') FROM public.hold_compliance_report() h"
    else:
        return {'error': 'unknown'}
    c, out, err = psql(as_user(uid, body))
    if c:
        line = next((l for l in err.splitlines() if l.startswith('ERROR:')), err)
        return {'error': line.replace('ERROR:', '').strip()}
    rows = [l for l in out.splitlines() if l not in ('BEGIN', 'COMMIT', 'SET') and not l.startswith('set_config') and l != '']
    return {'data': json.loads(rows[-1]) if rows else None}

FNS = """import {teamErrorText} from '/src/lib/teams.ts';
const actor=new URLSearchParams(location.search).get('as');
const mk=(fn)=>async(o)=>{const r=await fetch('/r22-local',{method:'POST',body:JSON.stringify({actor,fn,data:o?.data})}).then(r=>r.json());if(r.error)throw new Error(teamErrorText(r.error));return r.data;};
export const listItemTeams=mk('itemTeams'),listTeams=mk('teams'),saveTeam=mk('save'),setTeamUsage=mk('usage'),listTeamSuggestions=mk('suggestions'),getHoldReport=mk('hold');"""
STAFF = """export const listStaff=async()=>({total:2,users:[{userId:'%s',email:'khadmin@r22ui.invalid',role:'admin',createdAt:'',lastSignIn:null},{userId:'%s',email:'owner@r22ui.invalid',role:'viewer',createdAt:'',lastSignIn:null}]});""" % (A, O)
STORE = """export const useRadarStore=()=>({items:[{id:'r22-hold',name:'R22 Hold Tech'},{id:'r22-ui',name:'R22 UI'}]});"""
START = "export const useServerFn=(f)=>f;"
AUTH = """const actor=new URLSearchParams(location.search).get('as');
export const useAuth=()=>({user:{id:actor},isAdmin:actor==='%s',role:actor==='%s'?'admin':null,hasRole:actor==='%s'});""" % (A, A, A)
HTML = """<html><body><div id="app" style="max-width:900px;margin:24px auto"></div><script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module">import '/src/styles.css';import React from '/node_modules/.vite/deps/react.jsV';import ReactDOM from'/node_modules/.vite/deps/react-dom_client.jsV';import{Toaster}from'/src/components/ui/sonner.tsx';import{ItemTeams}from'/src/components/ItemTeams.tsx';import{TeamsSection}from'/src/components/TeamsSection.tsx';import{HoldReportSection}from'/src/components/HoldReportSection.tsx';
const v=new URLSearchParams(location.search).get('view');const h=React.createElement;
const el=v==='teams'?h(TeamsSection):v==='hold'?h(HoldReportSection):h(ItemTeams,{itemId:'r22-hold',legacyNote:'Payments, Search'});
ReactDOM.createRoot(document.getElementById('app')).render(h(React.Fragment,null,el,h(Toaster)));</script></body></html>"""

async def main():
    src = urllib.request.urlopen('http://localhost:8080/src/components/ItemTeams.tsx').read().decode()
    v = (re.search(r'/node_modules/\.vite/deps/react\.js(\?v=[0-9a-f]+)?', src) or re.search(r'react\.js(\?v=[0-9a-f]+)', src)).group(1) or ''
    html = HTML.replace('.jsV', '.js' + v)
    sql(f"""INSERT INTO auth.users(id,email,encrypted_password) VALUES('{A}','khadmin@r22ui.invalid','x'),('{O}','owner@r22ui.invalid','x'),('{V}','member@r22ui.invalid','x');
UPDATE public.user_roles SET role='admin' WHERE user_id='{A}';
DELETE FROM public.user_roles WHERE user_id IN ('{O}','{V}');
INSERT INTO public.radar_items(id,data,sort) VALUES
 ('r22-hold','{{"name":"R22 Hold Tech","ring":"adopt","quadrant":"tools","teamsUsing":"Payments, Search"}}',1),
 ('r22-ui','{{"name":"R22 UI","ring":"assess","quadrant":"tools"}}',2);""")
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        page = await context.new_page(); errors = []
        page.on('pageerror', lambda e: (errors.append(str(e)), print('PAGEERROR', e, flush=True)))
        await context.route_web_socket('**/*', lambda ws: ws.close())

        async def route(r):
            u = r.request.url
            if '/r22-local' in u:
                d = r.request.post_data_json
                return await r.fulfill(json=call(d['actor'], d['fn'], d.get('data') or {}))
            js = lambda b: r.fulfill(content_type='application/javascript', body=b)
            if '/src/lib/teams.functions.ts' in u: return await js(FNS)
            if '/src/lib/staff.functions.ts' in u: return await js(STAFF)
            if '/src/lib/radar-store.tsx' in u: return await js(STORE)
            if '/src/lib/auth.tsx' in u: return await js(AUTH)
            if '/node_modules/@tanstack/react-start/dist/esm/index.js' in u: return await js(START)
            if '/r22-test' in u: return await r.fulfill(content_type='text/html', body=html)
            if not u.startswith('http://localhost:8080/') or any(x in u for x in ('/api/', '/_serverFn/', '/auth/v1/', '/rest/v1/')):
                return await r.fulfill(json={})
            await r.continue_()
        await context.route('**/*', route)

        async def open_as(uid, view):
            await page.goto(f'http://localhost:8080/r22-test?as={uid}&view={view}')
            await page.wait_for_load_state('domcontentloaded')
        see = lambda t: page.get_by_text(t, exact=False).first.wait_for(timeout=8000)

        # 1. Admin creates team "Payments" owned by O.
        await open_as(A, 'teams'); await see('No teams yet')
        await page.get_by_label('Team name').fill('Payments')
        await page.get_by_label('Owner').select_option(O)
        await page.get_by_role('button', name='Add team').click()
        await see('Team created')
        await page.get_by_role('list', name='Teams').get_by_text('owner@r22ui.invalid').wait_for()
        # 2. Suggestion from the legacy note; admin confirms.
        sug = page.get_by_role('list', name='Usage suggestions')
        await sug.get_by_text('R22 Hold Tech').wait_for()
        await page.screenshot(path=str(SHOTS / '1_team_and_suggestion.png'))
        await sug.get_by_role('button', name='Confirm as using').click()
        await see('Payments now uses R22 Hold Tech')
        await see('No suggestions to review')
        await page.get_by_role('list', name='Teams').get_by_text('1 technology').wait_for()
        ev = sql("SELECT string_agg(action, ',' ORDER BY id) FROM public.team_usage_events")
        assert ev == 'team.create,usage.set' or ('usage.set' in ev), ev
        print('A created team with owner, confirmed suggestion; events:', ev)

        # 3. Duplicate name refused with a plain message.
        await page.get_by_label('Team name').fill('payments')
        await page.get_by_role('button', name='Add team').click()
        await see('A team with this name already exists.')
        await page.screenshot(path=str(SHOTS / '2_duplicate_refused.png')); print('duplicate team name refused')

        # 4. Signed-in member V sees the "Used by" chip and the legacy note.
        await open_as(V, 'item'); await see('Used by')
        await page.get_by_role('list', name='Teams using this technology').get_by_text('Payments').wait_for()
        await see('Using since'); await see('Legacy note:')
        await page.screenshot(path=str(SHOTS / '3_used_by.png')); print('V sees Payments · Using chip + legacy note')

        # 5. Item moves to Hold: owner O notified once.
        sql("UPDATE public.radar_items SET data = data || '{\"ring\":\"hold\"}' WHERE id='r22-hold'")
        n = sql(f"SELECT count(*) FROM public.notifications WHERE user_id='{O}' AND kind='team_hold' AND title_ar=''")
        assert n == '1', n; print('owner notified of Hold (legacy Arabic title blank)')

        # 6. Admin opens Hold compliance report; filters and export.
        await open_as(A, 'hold'); await see('Hold compliance')
        await page.locator('table').get_by_text('R22 Hold Tech').wait_for()
        await page.locator('table').get_by_text('R22 UI').wait_for()
        await page.get_by_role('button', name='Team uses a Hold technology').click()
        assert await page.locator('table').get_by_text('R22 UI').count() == 0
        assert await page.get_by_role('button', name='Team uses a Hold technology').get_attribute('aria-pressed') == 'true'
        async with page.expect_download() as dl:
            await page.get_by_role('button', name='Export CSV').click()
        path = await (await dl.value).path(); csv = open(path).read()
        assert 'R22 Hold Tech' in csv and 'Payments' in csv and 'R22 UI' not in csv, csv
        await page.screenshot(path=str(SHOTS / '4_hold_report.png')); print('report lists Hold usage; kind filter + CSV export work')

        # 7. Accounts without a role row cannot open the report.
        await open_as(V, 'hold'); await page.wait_for_timeout(2500); await page.screenshot(path=str(SHOTS / '5_viewer_denied.png')); print('viewer text:', (await page.locator('#app').inner_text())[:300]); await see('Only staff accounts can view this report.')
        await page.screenshot(path=str(SHOTS / '5_viewer_denied.png')); print('viewer denied report')

        assert not errors, errors
        print('R22 UI flow passed')
        await browser.close()

asyncio.run(main())
