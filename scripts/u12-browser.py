"""U12 UI acceptance. HTTP is intercepted; all item RPCs use the disposable SQL database.

Auth is a synthetic local fixture, not a hosted session. No API requests reach production.
"""
import asyncio
import base64
import json
import os
import re
from pathlib import Path
import subprocess
import time
from urllib.parse import urlparse

from playwright.async_api import Error as PlaywrightError, async_playwright
import xlsxwriter

ROOT = Path(__file__).resolve().parent.parent
# The harness starts its own framework dev server (real request nonce/CSP); 8080 is only a fallback.
APP = os.environ.get('U12_APP_URL', 'http://localhost:8080')
APP_HOST = urlparse(APP).netloc
OUT = Path('/tmp/browser/u12')
OUT.mkdir(parents=True, exist_ok=True)


async def shot(target, **kw):
    """Evidence screenshots never fail the run: the assertions prove the behaviour, and an
    element that is still settling (dialog, toast) must not turn a passing flow into a timeout."""
    try:
        await target.screenshot(animations='disabled', timeout=15000, **kw)
    except Exception as e:  # noqa: BLE001
        print('screenshot skipped', kw.get('path'), str(e)[:80], flush=True)
EDITOR = '14141414-1414-4414-8414-141414141414'
ADMIN = '15151515-1515-4515-8515-151515151515'
OTHER = '16161616-1616-4616-8616-161616161616'
DB = os.environ.get('RADAR_DISPOSABLE_DB', '')
from disposable_db import running_on_disposable_db  # noqa: E402

if not running_on_disposable_db():
    raise RuntimeError('Refusing U12 browser run outside disposable database')


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def sql(body, actor=False):
    prefix = ''
    if actor:
        claims = json.dumps({'sub': EDITOR if actor is True else actor, 'role': 'authenticated', 'aal': 'aal1'})
        prefix = f"set local role authenticated; set local request.jwt.claims = {literal(claims)};"
    result = subprocess.run(['psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c',
                             f'begin; {prefix} {body}; commit;'], capture_output=True, text=True, check=False)
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    lines = result.stdout.strip().splitlines()
    return json.loads(result.stdout.strip()) if lines else None


def rows(table, columns='*', public=False, actor=EDITOR):
    allowed = {'radar_items', 'radar_items_public', 'radar_config', 'user_roles', 'feature_flags_public', 'editor_quadrants'}
    if table not in allowed:
        return []
    where = f"where user_id={literal(actor)}" if table == 'user_roles' else ''
    query = f"select coalesce(json_agg(t),'[]'::json) from (select {columns} from public.{table} {where}) t"
    return sql("set local role anon; set local request.jwt.claims='{}'; " + query) if public else sql(query, actor)


def rpc(name, args, actor=EDITOR):
    if name == 'editor_quadrants_set':
        array = 'array[' + ','.join(literal(q) for q in args['_quadrants']) + ']::text[]'
        return sql(f"select public.editor_quadrants_set({literal(args['_user'])}::uuid,{array})", actor)
    if name == 'radar_mutate_item':
        rev = args.get('_expected_revision')
        return sql('select public.radar_mutate_item(' + ','.join([
            literal(args['_op']), literal(json.dumps(args['_item'])) + '::jsonb',
            str(int(rev)) if rev is not None else 'null', literal(args.get('_reason', '')),
            literal(args.get('_source', 'manage'))]) + ')', actor)
    if name == 'radar_import_batch':
        return sql('select public.radar_import_batch(' + ','.join([
            literal(args['_mode']), literal(json.dumps(args['_items'])) + '::jsonb',
            literal(args['_reason'])]) + ')', actor)
    if name == 'radar_config_public':
        return rows('radar_config', actor=actor)
    return []


def import_state():
    # Read the entire local state, not just counts: a failed update must preserve revisions/details.
    return sql("""select json_build_object(
      'items', (select coalesce(json_agg(t order by id),'[]') from public.radar_items t),
      'public', (select coalesce(json_agg(t order by id),'[]') from public.radar_items_public t),
      'events', (select coalesce(json_agg(t order by id),'[]') from public.radar_change_events t),
      'snapshots', (select coalesce(json_agg(t order by id),'[]') from public.radar_snapshots t))""")



async def wait_until(check, timeout=10.0, interval=0.05):
    """Explicit condition wait (replaces fixed sleeps); returns the last result."""
    deadline = time.monotonic() + timeout
    while True:
        result = await check() if asyncio.iscoroutinefunction(check) else check()
        if result or time.monotonic() >= deadline:
            return result
        await asyncio.sleep(interval)

# Settings list buttons are labelled per row, e.g. "Edit technology: <name>".
EDIT_BTN = re.compile(r'^Edit technology(?::|$)')
DELETE_BTN = re.compile(r'^Delete(?::|$)')
COLD_LOAD_MS = 45000  # first /manage compile under a busy full test run can be slow
HYDRATE_MS = 180000  # a visitor's first signed-out page compiles its own bundle

async def closed_after_save(dialog, what):
    """Wait for a technology dialog to close after Save; if it stays open, say why.

    CI saw the dialog stay open after the edit-after-reload save with no clue whether the save
    was still running, refused with a message, or never started. The cold-load allowance covers
    the dev server compiling the save path on first use.
    """
    try:
        await dialog.wait_for(state='hidden', timeout=COLD_LOAD_MS)
    except Exception:
        alerts = await dialog.get_by_role('alert').all_inner_texts()
        save = dialog.get_by_role('button', name=re.compile('^(Save|Saving)'))
        state = [(await b.inner_text(), await b.is_disabled()) for b in await save.all()]
        raise AssertionError(f'{what}: dialog still open; alerts={alerts}; save button={state}')

async def main():
    sql(f"insert into auth.users(id,email) values ({literal(EDITOR)},'browser@u12.invalid'); "
        f"update public.user_roles set role='editor' where user_id={literal(EDITOR)}; "
        "insert into public.radar_config(key,value) values "
        "('categories','[{\"id\":\"tools\",\"name\":\"Tools\",\"nameAr\":\"\"},{\"id\":\"data\",\"name\":\"Data\",\"nameAr\":\"\"}]'),"
        "('settings','{\"title\":\"U12 isolated radar\"}')")
    sql(f"insert into auth.users(id,email) values ('{ADMIN}','admin@u12.invalid'),('{OTHER}','other@u12.invalid'); "
        f"update public.user_roles set role='admin' where user_id='{ADMIN}'; "
        f"update public.user_roles set role='editor' where user_id='{OTHER}'")
    writes = []
    blocked = []
    errors = []
    module_hits = []
    user = {'id': EDITOR, 'aud': 'authenticated', 'role': 'authenticated', 'email': 'browser@u12.invalid',
            'app_metadata': {'provider': 'email'}, 'user_metadata': {}, 'created_at': '2026-10-31T00:00:00Z'}

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        visitor = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        # Every step on the dev server can be slow on a busy runner (cold compile, slow render);
        # 10 s made a different step fail each time, so the editor pages use the cold-load allowance.
        context.set_default_timeout(COLD_LOAD_MS)
        visitor.set_default_timeout(COLD_LOAD_MS)
        # Deny websockets (realtime/integrations), not merely their event handlers.
        await context.route_web_socket('**/*', lambda ws: ws.close())
        await visitor.route_web_socket('**/*', lambda ws: ws.close())

        async def intercept(route, public=False, actor=EDITOR):
            req = route.request
            parsed = urlparse(req.url)
            path = parsed.path
            if path.startswith('/src/lib/') or path.startswith('/src/components/Editor'):
                module_hits.append(path + ('?' + parsed.query if parsed.query else ''))
            if path.startswith('/src/routes/__root.tsx'):
                response = await route.fetch()
                source = await response.text()
                source = source.replace('function RootComponent() {', 'function RootComponent() { useEffect(() => { document.documentElement.dataset.u12Hydrated = "1"; }, []);')
                await route.fulfill(response=response, body=source)
                return
            if path.startswith('/src/lib/features.functions.ts'):
                flags = {r['key']: {'key': r['key'], 'enabled': True, 'audience': 'everyone'} for r in sql('select json_agg(t) from (select key from public.feature_registry) t')}
                await route.fulfill(content_type='application/javascript', body='export const readFeatureFlags=async()=>(' + json.dumps(flags) + '); export const checkFeatureAccess=async()=>({allowed:true}); export const readFeatureAdministration=async()=>{throw Error("blocked")}; export const saveFeatureFlags=readFeatureAdministration; export const featureGuard=()=>({});')
                return
            if path.startswith('/src/lib/technology-policy.functions.ts'):
                # Baseline suite intentionally does not install the candidate permission schema.
                await route.fulfill(content_type='application/javascript', body='export const getTechnologyPolicy=async()=>({installed:false,items:[],createQuadrants:[]}); export const getTechnologyPermissionAdmin=async()=>{throw Error("not installed")}; export const setTechnologyOwner=getTechnologyPermissionAdmin; export const setCybersecurityApprover=getTechnologyPermissionAdmin;')
                return
            if path.startswith('/src/lib/staff.functions.ts'):
                # Read-only staff list fixture, not a mocked permission mutation.
                staff = {'users': [{'userId': EDITOR, 'email': 'browser@u12.invalid', 'role': 'editor', 'createdAt': '2026-10-31', 'lastSignIn': None}], 'total': 1}
                await route.fulfill(content_type='application/javascript', body='export const listStaff=async()=>(' + json.dumps(staff) + '); export const setStaffRole=async()=>{throw Error("blocked")}; export const createStaffUser=setStaffRole; export const updateStaffAccount=setStaffRole;')
                return
            if '/auth/v1/' in path:
                await asyncio.sleep(0.3)
                await route.fulfill(json={} if public else {**user, 'id': actor}, status=200)
                return
            if '/rest/v1/' in path:
                try:
                    if '/rpc/' in path:
                        name = path.split('/rpc/')[-1]
                        args = json.loads(req.post_data) if req.post_data and req.post_data.startswith('{') else {}
                        if public:
                            if req.headers.get('authorization', '').endswith('.u12-local-only'):
                                raise RuntimeError('Visitor must not inherit the editor session')
                            data = sql("set local role anon; set local request.jwt.claims='{}'; select public.radar_config_public()") if name == 'radar_config_public' else []
                            await route.fulfill(json=data, status=200)
                            return
                        if name in ('radar_mutate_item', 'radar_import_batch', 'editor_quadrants_set'):
                            writes.append(name)
                            if name == 'radar_import_batch':
                                await asyncio.sleep(0.8)
                        data = rpc(name, args, actor)
                    else:
                        if req.method not in ('GET', 'HEAD'):
                            raise RuntimeError('Direct table writes are forbidden in U12')
                        data = rows(path.split('/rest/v1/')[-1], public=public, actor=actor)
                        if path.endswith('/feature_flags_public'):
                            data = [{'key': r['key'], 'enabled': True, 'audience': 'everyone'} for r in sql('select json_agg(t) from (select key from public.feature_registry) t')]
                    await route.fulfill(json=data, status=200, headers={'content-range': f'0-0/{len(data) if isinstance(data, list) else 1}'})
                except (RuntimeError, ValueError) as e:
                    # Match PostgREST's structured error; psql includes ERROR/DETAIL prefixes.
                    text = str(e)
                    message = re.search(r'ERROR:\s*([^\n]+)', text)
                    detail = re.search(r'DETAIL:\s*([^\n]+)', text)
                    await route.fulfill(json={'message': message.group(1) if message else text,
                                              'code': '42501' if message and message.group(1) in ('quadrant_not_allowed', 'not_authorized', 'forbidden') else 'P0001',
                                              'details': detail.group(1) if detail else None}, status=400)
                return
            if parsed.netloc != APP_HOST or path.startswith('/api/') or path.startswith('/_serverFn/'):
                blocked.append(path)
                # The Users page's admin queues read list server functions; with no server in this
                # fixture they answer "nothing pending" in the server-function shape ({"result": ...}).
                if path.startswith('/_serverFn/'):
                    try:
                        fn = json.loads(base64.urlsafe_b64decode(path.split('/_serverFn/')[1] + '===').decode()).get('export', '')
                    except (ValueError, UnicodeDecodeError):
                        fn = ''
                    if fn.split('_')[0] in ('listCredentialRequests', 'listAdminActions'):
                        await route.fulfill(json={'result': []}, status=200)
                        return
                await route.fulfill(json={}, status=200)
                return
            # Only localhost documents and source/static assets reach the running app.
            await route.continue_()

        await context.route('**/*', lambda route: intercept(route, public=False))
        await visitor.route('**/*', lambda route: intercept(route, public=True))
        public_page = await visitor.new_page()
        public_page.on('pageerror', lambda e: errors.append('visitor ' + public_page.url + ': ' + str(e)))

        async def published(name, present=True, description=None):
            # Independent, signed-out reader: read the anon projection and render a fresh radar.
            # Client navigation keeps document middleware from reading shared flags;
            # the route guard and every data read use intercepted local fixtures.
            await public_page.goto(APP + '/auth', wait_until='domcontentloaded')
            # Wait for an actual React commit, not just the SSR input markup. The visitor's first
            # visit compiles the signed-out bundle; under a busy full run on a slow Windows machine
            # that took over 45 s (2 Dec 2026), so hydration gets the warm-up allowance.
            await public_page.locator('html[data-u12-hydrated="1"]').wait_for(state='attached', timeout=HYDRATE_MS)
            await public_page.evaluate("""() => {
                history.pushState(null,'','/embed?size=900');
                window.dispatchEvent(new PopStateEvent('popstate'));
            }""")
            marker = public_page.get_by_role('button', name=re.compile('^' + re.escape(name) + ' ·'))
            if present:
                await marker.wait_for()
                public_rows = rows('radar_items_public', public=True)
                data = next(r['data'] for r in public_rows if r['data'].get('name') == name)
                if description is not None:
                    assert data['description'] == description, 'Visitor received stale saved details'
                assert not any(k in data for k in ('securityStatus', 'champion', 'teams', 'notes'))
            else:
                await public_page.get_by_role('button', name='Adopt', exact=True).wait_for()
                if await marker.count():
                    await marker.first.wait_for(state='detached', timeout=10000)
                assert await marker.count() == 0, 'Deleted/uncommitted item remains publicly visible'
                assert not any(r['data'].get('name') == name for r in rows('radar_items_public', public=True))
            await shot(public_page, path=str(OUT / (re.sub(r'[^a-z0-9]+', '_', name.lower()) + ('_published' if present else '_absent') + '.png')))
        # Discover the public client storage key without reading or copying a hosted session.
        # This probe page closes before warm-up so the one-time dev reload cannot reach it.
        probe = await context.new_page()
        await probe.goto(APP + '/auth', wait_until='domcontentloaded')
        config = await probe.evaluate("""async () => {
          const {supabase} = await import('/src/integrations/supabase/client.ts');
          return {key:supabase.auth.storageKey};
        }""")
        def b64(value):
            return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip('=')
        now = int(time.time())
        token = b64({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b64({'sub': EDITOR, 'role': 'authenticated', 'exp': now + 3600}) + '.u12-local-only'
        session = {'access_token': token, 'refresh_token': 'u12-local-only', 'token_type': 'bearer',
                   'expires_at': now + 3600, 'expires_in': 3600, 'user': user}
        await probe.close()

        # A freshly started dev server optimises dependencies on first use and then force-reloads
        # every open page once ("optimized dependencies changed. reloading"). In CI that reload
        # landed mid-check and reset the open Manage tab. Warm the same pages (as admin, every
        # People & access panel, read-only) until a whole pass completes without any unrequested reload.
        async def warm_up():
            # Vite's reload signal must reach this page: a freshly started dev server optimises
            # dependencies on first use and then force-reloads every open page once ("optimized
            # dependencies changed. reloading"). If the websocket is blocked the page can never
            # reload, so it keeps modules from an older optimiser run and its panels never render.
            # HTTP is intercepted for every request, so nothing reaches a hosted backend during
            # warm-up; the real check still closes websockets on its own contexts.
            ctx = await browser.new_context(viewport={'width': 1280, 'height': 1800})
            ctx.set_default_timeout(COLD_LOAD_MS)
            await ctx.route('**/*', lambda route: intercept(route, actor=ADMIN))
            wp = await ctx.new_page()
            # Console/network evidence for a warm-up that never renders (printed on interruption).
            warm_log = []
            wp.on('console', lambda m: m.type in ('error', 'warning') and warm_log.append('console.' + m.type + ': ' + m.text[:300]))
            wp.on('pageerror', lambda e: warm_log.append('pageerror: ' + str(e)[:300]))
            wp.on('requestfailed', lambda r: warm_log.append('requestfailed: ' + r.url[:200] + ' ' + str(r.failure)))
            wp.on('response', lambda r: r.status >= 400 and warm_log.append('http ' + str(r.status) + ': ' + r.url[:200]))
            admin_session = {**session, 'access_token': b64({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b64({'sub': ADMIN, 'role': 'authenticated', 'exp': now + 3600}) + '.u12-local-only', 'user': {**user, 'id': ADMIN}}
            mark = 'window.__u12Warm = 1'
            alive = '() => window.__u12Warm === 1'

            async def wait_stable_group(group, seconds):
                """Wait for the panel group, but report a page reload the moment it starts."""
                seen = asyncio.ensure_future(group.wait_for(state='visible'))
                dead = asyncio.ensure_future(wp.wait_for_function(f'() => !({alive})'))
                try:
                    done, _ = await asyncio.wait({seen, dead}, timeout=seconds,
                                                 return_when=asyncio.FIRST_COMPLETED)
                    if dead in done:
                        raise RuntimeError('dev server reloaded the page mid-pass')
                    if seen not in done:
                        raise RuntimeError('panel did not render within the warm-up window')
                    await seen
                finally:
                    for task in (seen, dead):
                        if not task.done():
                            task.cancel()

            async def note_panel_state():
                """Say what the panel actually shows; a warm-up timeout must not be blind."""
                print('U12 warm-up evidence:', warm_log[-25:], 'blocked:', blocked[-10:])
                try:
                    section = wp.get_by_role('heading', name='Quadrant permissions').locator('xpath=ancestor::section[1]')
                    print('U12 warm-up panel shows:', (await section.inner_text()).replace('\n', ' | ')[:300])
                    await shot(wp, path=str(OUT / 'warm_up_timeout.png'))
                except PlaywrightError as e:
                    print('U12 warm-up panel state unavailable:', type(e).__name__)
                    try:  # still show what rendered instead, so the timeout is never blind
                        print('U12 warm-up page shows:', wp.url, (await wp.locator('main').first.inner_text(timeout=3000)).replace('\n', ' | ')[:400])
                        await shot(wp, path=str(OUT / 'warm_up_timeout.png'))
                    except PlaywrightError as inner:
                        print('U12 warm-up page unavailable:', type(inner).__name__)

            # The first pass runs while a freshly started dev server is still compiling the Manage
            # page and its panels, so it gets a longer window than the repeats.
            for attempt, window in enumerate((150, 45, 45, 45)):
                stable = True
                try:
                    await wp.goto(APP + '/auth', wait_until='load')
                    await wp.evaluate('([k,v])=>localStorage.setItem(k,v)', [config['key'], json.dumps(admin_session)])
                    # The current Users page replaced the retired quadrant-per-user picker.
                    await wp.goto(APP + '/manage?section=users', wait_until='load')
                    await wp.evaluate(mark)
                    await wait_stable_group(
                        wp.get_by_role('button', name='Edit groups for browser@u12.invalid', exact=True), window)
                    await wp.wait_for_timeout(1500)
                    stable = await wp.evaluate(alive)
                    await wp.goto(APP + '/', wait_until='load')
                    await wp.evaluate(mark)
                    await wp.wait_for_timeout(3000)
                    stable = stable and await wp.evaluate(alive)
                except (PlaywrightError, RuntimeError) as e:  # a reload mid-pass detaches elements; the pass is repeated
                    print('U12 warm-up pass interrupted:', type(e).__name__, str(e).splitlines()[:3])
                    await note_panel_state()
                    continue
                if stable:  # no page was replaced by an unrequested reload during this pass
                    break
                print('U12 warm-up: dev server reloaded the page; repeating', attempt + 1)
            else:
                raise RuntimeError('Dev server never settled the People & access panel during warm-up')
            await ctx.close()
        await warm_up()
        # Every page the check observes opens only after warm-up, on a settled dev server.
        page = await context.new_page()
        page.on('pageerror', lambda e: errors.append('editor ' + page.url + ': ' + str(e)))
        await page.goto(APP + '/auth', wait_until='domcontentloaded')
        await page.evaluate('([k,v])=>localStorage.setItem(k,v)', [config['key'], json.dumps(session)])
        await page.goto(APP + '/manage?section=technologies', wait_until='domcontentloaded')
        await page.get_by_role('button', name='Add technology', exact=True).wait_for(timeout=COLD_LOAD_MS)
        await shot(page, path=str(OUT / 'initial_state.png'))
        await shot(page, path=str(OUT / '1_editor.png'))
        async def create(name):
            await page.get_by_role('button', name='Add technology', exact=True).click()
            dialog = page.get_by_role('dialog')
            await dialog.get_by_label('Name (English)', exact=True).fill(name)
            await dialog.get_by_role('combobox', name=re.compile('^Quadrant')).select_option('tools')
            await dialog.get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 original details')
            await dialog.get_by_role('button', name='Save', exact=True).click()
            await closed_after_save(dialog, f'create {name}')
            await page.get_by_role('listitem').filter(has=page.get_by_role('button', name=EDIT_BTN)).filter(has_text=name).wait_for()
            return sql(f"select data from public.radar_items where data->>'name'={literal(name)}", True)

        created = await create('U12 Browser item')
        assert created['description'] == 'U12 original details'
        await published('U12 Browser item', description='U12 original details')
        await page.reload(wait_until='domcontentloaded')
        row = page.get_by_role('listitem').filter(has=page.get_by_role('button', name=EDIT_BTN)).filter(has_text='U12 Browser item')
        await row.get_by_role('button', name=EDIT_BTN).click(timeout=COLD_LOAD_MS)
        dialog = page.get_by_role('dialog')
        await dialog.get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 persisted edit')
        await dialog.get_by_role('button', name='Save', exact=True).click(timeout=COLD_LOAD_MS)
        await closed_after_save(dialog, 'edit after reload')
        assert sql(f"select data->'description' from public.radar_items where id={literal(created['id'])}", True) == 'U12 persisted edit'
        await published('U12 Browser item', description='U12 persisted edit')
        await page.reload(wait_until='domcontentloaded')
        # After a reload the dev server may still be compiling the list (cold load).
        await row.get_by_role('button', name=EDIT_BTN).click(timeout=COLD_LOAD_MS)
        assert await page.get_by_role('dialog').get_by_role('textbox', name='Overview (English)', exact=True).input_value() == 'U12 persisted edit'
        await shot(page, path=str(OUT / '2_saved_readback.png'))
        await page.get_by_role('dialog').get_by_role('button', name='Cancel', exact=True).click()

        # Current Users page must render repeatedly without the shell effect loop. This baseline
        # intentionally predates perm_*; legacy scope compatibility is exercised through local SQL,
        # not a fabricated replacement UI. Current group/matrix controls have their own rehearsals.
        admin_context = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        admin_context.set_default_timeout(COLD_LOAD_MS)
        await admin_context.route_web_socket('**/*', lambda ws: ws.close())
        await admin_context.route('**/*', lambda route: intercept(route, actor=ADMIN))
        admin_page = await admin_context.new_page()
        await admin_page.goto(APP + '/auth', wait_until='domcontentloaded')
        admin_token = b64({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b64({'sub': ADMIN, 'role': 'authenticated', 'exp': now + 3600}) + '.u12-local-only'
        await admin_page.evaluate('([k,v])=>localStorage.setItem(k,v)', [config['key'], json.dumps({**session, 'access_token': admin_token, 'user': {**user, 'id': ADMIN}})])
        admin_page.on('console', lambda m: m.type == 'error' and 'Maximum update depth' in m.text and errors.append(m.text))
        admin_console = []
        admin_page.on('console', lambda m: m.type == 'error' and admin_console.append(m.text[:200]))
        admin_page.on('pageerror', lambda e: admin_console.append('pageerror: ' + str(e)[:200]))
        await admin_page.goto(APP + '/manage?section=users', wait_until='domcontentloaded')
        await shot(admin_page, path=str(OUT / 'admin_scope_start.png'))
        scope_row = admin_page.get_by_role('listitem').filter(has=admin_page.get_by_role('button', name='Edit groups for browser@u12.invalid', exact=True))
        # The People & access panel lazy-loads its own data on first open; give it the full cold-load allowance.
        try:
            await scope_row.wait_for(timeout=COLD_LOAD_MS)
        except Exception:
            # CI-only failure so far: print what the panel actually shows so the log explains it.
            await shot(admin_page, path=str(OUT / 'admin_scope_timeout.png'))
            panel = await admin_page.locator('main').inner_text()
            print('U12 DIAG panel text:', panel[:3000].replace('\n', ' | '))
            print('U12 DIAG admin url:', admin_page.url, 'console:', admin_console[-10:])
            print('U12 DIAG module requests:', [m for m in module_hits][-40:])
            print('U12 DIAG blocked:', blocked[-20:], 'errors:', errors[-10:])
            raise

        async def assign(quadrants):
            rpc('editor_quadrants_set', {'_user': EDITOR, '_quadrants': quadrants}, ADMIN)
            actual = sql(f"select coalesce(json_agg(quadrant order by quadrant),'[]') from public.editor_quadrants where user_id='{EDITOR}'")
            assert actual == sorted(quadrants), actual
            await admin_page.reload(wait_until='domcontentloaded')
            await shot(admin_page, path=str(OUT / 'admin_scope_start.png'))
            await scope_row.wait_for(timeout=COLD_LOAD_MS)
            await shot(scope_row, path=str(OUT / ('scope_' + ('_'.join(quadrants) or 'all') + '.png')))
        async def scoped_create(name, quadrant, allowed):
            await page.get_by_role('button', name='Add technology', exact=True).click()
            form = page.get_by_role('dialog')
            await form.get_by_label('Name (English)', exact=True).fill(name)
            await form.get_by_role('combobox', name=re.compile('^Quadrant')).select_option(quadrant)
            await form.get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 scoped draft')
            before = import_state()
            await form.get_by_role('button', name='Save', exact=True).click()
            if allowed:
                await form.wait_for(state='hidden')
                assert sql(f"select count(*) from public.radar_items where data->>'name'={literal(name)}") == 1
            else:
                await page.get_by_text("You don't have permission for this change.", exact=True).last.wait_for()
                assert import_state() == before
                assert await form.get_by_role('textbox', name='Overview (English)', exact=True).input_value() == 'U12 scoped draft'
                await shot(form, path=str(OUT / ('scope_denied_' + quadrant + '.png')))
                await form.get_by_role('button', name='Cancel', exact=True).click()

        await assign(['tools'])
        await scoped_create('U12 Tools allowed', 'tools', True)
        await scoped_create('U12 Data denied', 'data', False)
        await assign(['data'])
        await scoped_create('U12 Tools revoked', 'tools', False)
        await row.get_by_role('button', name=EDIT_BTN).click()
        scope_form = page.get_by_role('dialog')
        await scope_form.get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 revoked Tools update draft')
        before_scope_edit = import_state()
        await scope_form.get_by_role('button', name='Save', exact=True).click()
        await page.get_by_text("You don't have permission for this change.", exact=True).last.wait_for()
        assert import_state() == before_scope_edit
        assert await scope_form.get_by_role('textbox', name='Overview (English)', exact=True).input_value() == 'U12 revoked Tools update draft'
        await scope_form.get_by_role('button', name='Cancel', exact=True).click()
        await scoped_create('U12 Data granted', 'data', True)
        await assign([])
        await row.get_by_role('button', name=EDIT_BTN).click()
        await page.get_by_role('dialog').get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 persisted edit')
        await page.get_by_role('dialog').get_by_role('button', name='Save', exact=True).click()
        await page.get_by_role('dialog').wait_for(state='hidden')
        await scoped_create('U12 All restored', 'tools', True)

        # Two independent editor pages load the same revision. The second save must conflict.
        await row.get_by_role('button', name=EDIT_BTN).click()
        conflict_form = page.get_by_role('dialog')
        await conflict_form.get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 retained concurrent draft')
        other_context = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        other_context.set_default_timeout(COLD_LOAD_MS)  # its first dialog opens on a cold page
        await other_context.route_web_socket('**/*', lambda ws: ws.close())
        await other_context.route('**/*', lambda route: intercept(route, actor=OTHER))
        other_page = await other_context.new_page()
        other_page.on('pageerror', lambda e: errors.append(str(e)))
        await other_page.goto(APP + '/auth', wait_until='domcontentloaded')
        other_token = b64({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b64({'sub': OTHER, 'role': 'authenticated', 'exp': now + 3600}) + '.u12-local-only'
        await other_page.evaluate('([k,v])=>localStorage.setItem(k,v)', [config['key'], json.dumps({**session, 'access_token': other_token, 'user': {**user, 'id': OTHER}})])
        await other_page.goto(APP + '/manage?section=technologies', wait_until='domcontentloaded')
        other_row = other_page.get_by_role('listitem').filter(has=other_page.get_by_role('button', name=EDIT_BTN)).filter(has_text='U12 Browser item')
        await other_row.wait_for(timeout=COLD_LOAD_MS)
        async def other_save(description):
            await other_row.get_by_role('button', name=EDIT_BTN).click()
            other_form = other_page.get_by_role('dialog')
            await other_form.get_by_role('textbox', name='Overview (English)', exact=True).fill(description)
            await other_form.get_by_role('button', name='Save', exact=True).click()
            await other_form.wait_for(state='hidden')
        await other_save('U12 winning concurrent edit')
        before_conflict = import_state()
        await conflict_form.get_by_role('button', name='Save', exact=True).click()
        await page.get_by_text(re.compile('was changed by someone else')).wait_for()
        assert import_state() == before_conflict
        assert await conflict_form.is_visible()
        assert await conflict_form.get_by_role('textbox', name='Overview (English)', exact=True).input_value() == 'U12 retained concurrent draft'
        await shot(conflict_form, path=str(OUT / 'concurrent_draft_retained.png'))
        assert sql(f"select data->'description' from public.radar_items where id={literal(created['id'])}") == 'U12 winning concurrent edit'
        await conflict_form.get_by_role('button', name='Cancel', exact=True).click()
        # Refresh on conflict loaded revision N, then another editor commits N+1 before delete.
        await other_save('U12 latest before stale delete')
        before_stale_delete = import_state()
        async def stale_reason(d):
            await d.accept('U12 stale deletion test')
        page.on('dialog', stale_reason)
        await row.get_by_role('button', name=DELETE_BTN).click()
        await page.get_by_role('alertdialog').get_by_role('button', name='Confirm', exact=True).click()
        await page.get_by_text('Someone else changed this first.', exact=True).wait_for()
        assert import_state() == before_stale_delete
        page.remove_listener('dialog', stale_reason)
        await shot(row, path=str(OUT / 'stale_delete_refused.png'))
        await row.get_by_role('button', name=EDIT_BTN).click()
        await page.get_by_role('dialog').get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 persisted edit')
        await page.get_by_role('dialog').get_by_role('button', name='Save', exact=True).click()
        await page.get_by_role('dialog').wait_for(state='hidden')
        await other_context.close()
        await admin_context.close()

        # A loaded editor form is not authority: revoke the role after opening it.
        # Both create and update must remain uncommitted, preserve the draft, and permit retry.
        for operation in ('create', 'update'):
            if operation == 'create':
                await page.get_by_role('button', name='Add technology', exact=True).click()
            else:
                await row.get_by_role('button', name=EDIT_BTN).click()
            form = page.get_by_role('dialog')
            if operation == 'create':
                await form.get_by_label('Name (English)', exact=True).fill('U12 Permission retry')
                await form.get_by_role('combobox', name=re.compile('^Quadrant')).select_option('tools')
            await form.get_by_role('textbox', name='Overview (English)', exact=True).fill('U12 permission draft')
            before_denial = import_state()
            sql(f"update public.user_roles set role='viewer' where user_id={literal(EDITOR)}")
            submitted = writes.count('radar_mutate_item')
            await form.get_by_role('button', name='Save', exact=True).click()
            denial = page.get_by_text("You don't have permission for this change.", exact=True)
            await denial.wait_for()
            assert writes.count('radar_mutate_item') == submitted + 1, 'Denied save must reach the local database gate'
            assert import_state() == before_denial, f'{operation} denial changed data, projection or audit'
            await published('U12 Permission retry', present=False) if operation == 'create' else await published('U12 Browser item', description='U12 persisted edit')
            assert await form.is_visible(), 'Denied save discarded the editor form'
            assert await form.get_by_role('textbox', name='Overview (English)', exact=True).input_value() == 'U12 permission draft'
            await shot(form, path=str(OUT / f'{operation}_permission_denied.png'))
            sql(f"update public.user_roles set role='editor' where user_id={literal(EDITOR)}")
            await form.get_by_role('button', name='Save', exact=True).click()
            await form.wait_for(state='hidden')
            name = 'U12 Permission retry' if operation == 'create' else 'U12 Browser item'
            assert sql(f"select data->'description' from public.radar_items where data->>'name'={literal(name)}", True) == 'U12 permission draft'
            await page.reload(wait_until='domcontentloaded')
            saved_row = page.get_by_role('listitem').filter(has=page.get_by_role('button', name=EDIT_BTN)).filter(has_text=name)
            await saved_row.get_by_role('button', name=EDIT_BTN).click()
            assert await page.get_by_role('dialog').get_by_role('textbox', name='Overview (English)', exact=True).input_value() == 'U12 permission draft'
            await page.get_by_role('dialog').get_by_role('button', name='Cancel', exact=True).click()

        # Fresh viewers retain read-only access; accounts without a role cannot enter the editor.
        before_readonly = import_state()
        submitted = len(writes)
        sql(f"update public.user_roles set role='viewer' where user_id={literal(EDITOR)}")
        await page.reload(wait_until='domcontentloaded')
        # Current viewer shell resolves forbidden sections to Settings home; Appearance is admin-only.
        await page.get_by_role('combobox').first.wait_for(timeout=COLD_LOAD_MS)
        await page.get_by_role('heading', name='Settings', exact=True).wait_for(timeout=COLD_LOAD_MS)
        assert await page.get_by_role('button', name='Add technology', exact=True).count() == 0
        assert await page.get_by_role('button', name=EDIT_BTN).count() == 0
        assert await page.get_by_role('button', name=DELETE_BTN).count() == 0
        await shot(page, path=str(OUT / 'viewer_readonly.png'))
        sql(f"delete from public.user_roles where user_id={literal(EDITOR)}")
        await page.reload(wait_until='domcontentloaded')
        await page.get_by_role('heading', name='No access yet', exact=True).wait_for()
        assert await page.get_by_role('button', name='Add technology', exact=True).count() == 0
        assert await page.get_by_role('button', name=EDIT_BTN).count() == 0
        assert len(writes) == submitted, 'Read-only visits submitted mutations'
        assert import_state() == before_readonly, 'Read-only visits changed radar state'
        await shot(page, path=str(OUT / 'no_role_denied.png'))
        sql(f"insert into public.user_roles(user_id,role) values ({literal(EDITOR)},'editor')")
        await page.reload(wait_until='domcontentloaded')
        await row.get_by_role('button', name=EDIT_BTN).wait_for()

        # Cancel confirmation, then cancel reason: both must leave the record intact.
        await row.get_by_role('button', name=DELETE_BTN).click()
        await page.get_by_role('alertdialog').get_by_role('button', name='Cancel', exact=True).click()
        prompts = []
        async def cancel_reason(d):
            prompts.append(d.message)
            await d.dismiss()
        page.on('dialog', cancel_reason)
        await row.get_by_role('button', name=DELETE_BTN).click()
        await page.get_by_role('alertdialog').get_by_role('button', name='Confirm', exact=True).click()
        await page.get_by_role('alertdialog').wait_for(state='hidden')
        assert sql(f"select count(*) from public.radar_items where id={literal(created['id'])}", True) == 1
        page.remove_listener('dialog', cancel_reason)
        before_delete_denial = import_state()
        sql(f"update public.user_roles set role='viewer' where user_id={literal(EDITOR)}")
        async def denied_reason(d):
            await d.accept('U12 denied deletion')
        page.on('dialog', denied_reason)
        await row.get_by_role('button', name=DELETE_BTN).click()
        await page.get_by_role('alertdialog').get_by_role('button', name='Confirm', exact=True).click()
        await page.get_by_text("You don't have permission for this change.", exact=True).last.wait_for()
        assert import_state() == before_delete_denial, 'Revoked deletion changed rows, projection or audit'
        await shot(row, path=str(OUT / 'delete_permission_denied.png'))
        page.remove_listener('dialog', denied_reason)
        sql(f"update public.user_roles set role='editor' where user_id={literal(EDITOR)}")
        async def accept_reason(d):
            prompts.append(d.message)
            await d.accept('U12 deletion acceptance')
        page.on('dialog', accept_reason)
        await row.get_by_role('button', name=DELETE_BTN).click()
        await page.get_by_role('alertdialog').get_by_role('button', name='Confirm', exact=True).click()
        await row.wait_for(state='hidden')
        assert sql(f"select count(*) from public.radar_items where id={literal(created['id'])}", True) == 0
        await published('U12 Browser item', present=False)
        page.remove_listener('dialog', accept_reason)
        await shot(page, path=str(OUT / '3_deleted.png'))
        # The actual upload parser, preview and Apply action call real local SQL RPCs.
        # Import has its own Settings page (Content > Import & backup).
        await page.goto(APP + '/manage?section=import', wait_until='domcontentloaded')
        await page.get_by_label('Upload Excel', exact=True).wait_for(state='attached', timeout=COLD_LOAD_MS)
        spreadsheet = OUT / 'u12-import.xlsx'
        before_import = import_state()
        empty = OUT / 'u12-empty.xlsx'
        with xlsxwriter.Workbook(str(empty)) as workbook:
            workbook.add_worksheet('Radar').write_row(0, 0, ['id', 'name', 'quadrant'])
        await page.get_by_label('Upload Excel', exact=True).set_input_files(str(empty))
        await page.get_by_role('alert').filter(has_text='The file has no rows.').wait_for()
        assert writes.count('radar_import_batch') == 0, 'Invalid file reached the import RPC'
        assert import_state() == before_import, 'Invalid file changed the database'
        await shot(page.get_by_role('alert').filter(has_text='The file has no rows.'), path=str(OUT / 'empty_import_error.png'))
        # Fail after a permitted first row: PostgreSQL must roll back its insert and all side effects.
        sql(f"insert into public.editor_quadrants(user_id,quadrant) values ({literal(EDITOR)},'tools')")
        with xlsxwriter.Workbook(str(spreadsheet)) as workbook:
            sheet = workbook.add_worksheet('Radar')
            for index, values in enumerate([
                ['id', 'name', 'quadrant', 'ring', 'description', 'license'],
                ['u12-import-a', 'U12 Import A', 'tools', 'Assess', 'First imported item', 'MIT'],
                ['u12-import-b', 'U12 Import B', 'data', 'Trial', 'Second imported item', 'Apache-2.0'],
            ]):
                sheet.write_row(index, 0, values)
        await page.get_by_label('Upload Excel', exact=True).set_input_files(str(spreadsheet))
        apply = page.get_by_role('button', name='Apply', exact=True)
        await apply.wait_for()
        assert await wait_until(apply.is_enabled), 'Parsed import never became applicable'
        await apply.click()
        failure = page.get_by_role('alert').filter(has_text='Import failed — nothing was changed.')
        await failure.wait_for()
        assert 'quadrant_not_allowed' in await failure.inner_text(), await failure.inner_text()
        assert '1 of 2 rows have errors' in await failure.inner_text(), await failure.inner_text()
        assert import_state() == before_import, 'Failed batch left partial data or audit/snapshot effects'
        await published('U12 Import A', present=False)
        await published('U12 Import B', present=False)
        assert await apply.is_enabled(), 'Failed import cannot be retried'
        assert await page.get_by_label('Import mode', exact=True).is_enabled()
        assert await page.get_by_label('Upload Excel', exact=True).is_enabled()
        await shot(failure, path=str(OUT / 'failed_import_error.png'))
        # Correct the forbidden row and retry via the real upload/parser/Apply workflow.
        print('U12: failed import rolled back; starting corrected retry', flush=True)
        with xlsxwriter.Workbook(str(spreadsheet)) as workbook:
            sheet = workbook.add_worksheet('Radar')
            sheet.write_row(0, 0, ['id', 'name', 'quadrant', 'ring', 'description', 'license'])
            sheet.write_row(1, 0, ['u12-import-a', 'U12 Import A', 'tools', 'Assess', 'First imported item', 'MIT'])
            sheet.write_row(2, 0, ['u12-import-b', 'U12 Import B', 'tools', 'Trial', 'Second imported item', 'Apache-2.0'])
        await page.get_by_label('Upload Excel', exact=True).set_input_files(str(spreadsheet))
        await apply.wait_for()
        await page.get_by_role('alert').filter(has_text='Import failed — nothing was changed.').wait_for(state='hidden')
        await apply.click()
        busy_disabled = await wait_until(apply.is_disabled, timeout=3.0)
        await page.get_by_role('status').filter(has_text='Fully applied:').wait_for()
        await shot(page, path=str(OUT / 'import_after_apply.png'))
        await page.goto(APP + '/manage?section=technologies', wait_until='domcontentloaded')
        await page.get_by_role('listitem').filter(has=page.get_by_role('button', name=EDIT_BTN)).filter(has_text='U12 Import A').wait_for()
        await page.get_by_role('listitem').filter(has=page.get_by_role('button', name=EDIT_BTN)).filter(has_text='U12 Import B').wait_for()
        assert sql("select count(*) from public.radar_items where id like 'u12-import-%'", True) == 2
        assert sql("select count(*) from public.radar_snapshots where operation='import_add'") == 1
        assert sql("select count(*) from public.radar_change_events where item_id like 'u12-import-%'") == 2
        await page.reload(wait_until='domcontentloaded')
        await page.get_by_role('listitem').filter(has=page.get_by_role('button', name=EDIT_BTN)).filter(has_text='U12 Import B').wait_for()
        await shot(page, path=str(OUT / '4_imported_readback.png'))
        await published('U12 Import A', description='First imported item')
        await published('U12 Import B', description='Second imported item')
        print(json.dumps({'url': page.url, 'saved_deleted_imported': True,
                          'public_create_edit_delete_import_readback': True, 'denied_changes_not_published': True,
                          'legacy_scope_rpc_assign_replace_clear': True, 'scope_enforced_on_loaded_editor': True,
                          'concurrent_edit_draft_retained': True, 'stale_delete_unchanged': True,
                          'revoked_create_update_denied': True, 'permission_retry_readback': True,
                          'viewer_controls_hidden': True, 'no_role_editor_denied': True,
                          'revoked_delete_denied': True,
                          'empty_file_rejected': True, 'failed_import_rolled_back': True, 'corrected_retry_persisted': True,
                          'reason_prompts': prompts, 'import_disabled_while_busy': busy_disabled,
                          'real_local_mutation_calls': writes, 'blocked_service_calls': len(blocked), 'page_errors': errors}))
        assert not errors, errors
        assert busy_disabled, 'Import Apply stays enabled during a running import'
        assert writes.count('radar_import_batch') == 2, 'Failure and corrected retry must each submit only once'
        await browser.close()


def cleanup():
    # Committed fixtures must never outlive this run, pass or fail: a leftover admin would
    # trip the last-admin guard and poison later isolated tests. Replica mode skips that
    # guard and the append-only triggers in this disposable database only.
    ids = ','.join(literal(i) for i in (EDITOR, ADMIN, OTHER))
    sql("set local session_replication_role = replica; "
        "delete from public.radar_items_public; delete from public.radar_items; "
        "delete from public.radar_change_events; delete from public.radar_snapshots; "
        f"delete from public.editor_quadrants where user_id in ({ids}); "
        "delete from public.radar_config where key in ('categories','settings'); "
        f"delete from public.user_roles where user_id in ({ids}); "
        f"delete from auth.users where id in ({ids})")


async def bounded_main():
    # A stalled locator must report its own error before Bun ends the test.
    try:
        await asyncio.wait_for(main(), timeout=820)
    finally:
        cleanup()


asyncio.run(bounded_main())
