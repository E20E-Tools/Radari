"""Synthetic local SQL only; outbound traffic blocked. As admin, clicks the new Users and Permission
matrix controls on the disposable database: create an account (generated password + initial group),
edit another person's groups, open Effective access, batch-save a service change, set a quadrant
grant, and refuse a delete whose typed email doesn't match. Every result is read back from SQL."""
import asyncio, subprocess, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright
OUT = Path('/tmp/browser/perm-admin-ui'); OUT.mkdir(parents=True, exist_ok=True)
NEW = 'zz-new-person@e2e.invalid'

def apply(path):
  r = subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', str(ROOT / path)], capture_output=True, text=True)
  assert r.returncode == 0, f'{path}: {r.stderr[-400:]}'

async def wait_sql(q, want, label, tries=40):
  for _ in range(tries):
    got = str(sql(q) or '')
    if got == want: return
    await asyncio.sleep(0.5)
  raise AssertionError(f'{label}: got {got!r}, want {want!r}')

async def main():
  seed_users()
  for m in ('0099_perm_foundation', '0100_perm_user_groups', '0101_perm_groups_matrix', '0102_perm_server_enforcement'):
    apply(f'drizzle/migrations/{m}.sql')
  A, E, V = USERS['admin'], USERS['editor'], USERS['viewer']
  backend = FakeBackend(); srv = backend.serve(); errors = []
  async def ws_route(ws):
    if ws.url.startswith(APP.replace('http', 'ws')): ws.connect_to_server()
    else: await ws.close()
  try:
    async with async_playwright() as pw:
      browser = await pw.chromium.launch(headless=True)
      c = await browser.new_context(viewport={'width': 1280, 'height': 1800})
      await c.route('**/*', backend.handle); await c.route_web_socket('**/*', ws_route)
      p = await c.new_page(); p.on('pageerror', lambda e: errors.append(str(e)))
      await p.goto(APP + '/auth', wait_until='networkidle')
      await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(A))
      try:
        # 1) Create account with generated password and initial group.
        await p.goto(APP + '/manage?section=people', wait_until='domcontentloaded')
        await p.get_by_label('New account email').wait_for(timeout=90000)
        await p.get_by_label('New account email').fill(NEW)
        await p.get_by_role('button', name='Generate').click()
        pw_len = len(await p.get_by_label('New account password').input_value())
        assert pw_len >= 16, f'generated password length {pw_len}'
        await p.get_by_label('New account role').select_option('editor')
        await p.locator('fieldset').filter(has_text='Initial groups').get_by_label('Tools').check()
        await p.get_by_role('button', name='Create').click()
        await wait_sql(f"select r.role from auth.users u join public.user_roles r on r.user_id=u.id where u.email='{NEW}'", 'editor', 'new account role')
        await wait_sql(f"select g.name from public.perm_group_members m join public.perm_groups g on g.id=m.group_id join auth.users u on u.id=m.user_id where u.email='{NEW}'", 'Tools', 'new account group')
        await p.screenshot(path=str(OUT / '1-created.png')); print('create account: role editor + group Tools saved')

        # 2) Edit groups for the viewer from the list.
        await p.reload(wait_until='domcontentloaded')
        btn = p.get_by_label(f'Edit groups for {V.email}')
        await btn.wait_for(timeout=60000); await btn.click()
        await p.locator('fieldset').filter(has_text=f'Groups for {V.email}').get_by_label('Tools').check()
        await p.locator('fieldset').filter(has_text=f'Groups for {V.email}').get_by_role('button', name='Save').click()
        await wait_sql(f"select count(*) from public.perm_group_members where user_id='{V.id}'", '1', 'viewer groups')
        print('edit groups: viewer added to Tools')

        # 3) Effective access sheet shows the group as source.
        row = p.get_by_label(f'Edit groups for {V.email}').locator('xpath=ancestor::*[.//button[normalize-space()="Access"]][1]')
        await row.get_by_role('button', name='Access').click()
        sheet = p.get_by_role('dialog'); await sheet.get_by_text('Effective access').wait_for()
        await sheet.get_by_text('Group: Tools').first.wait_for(timeout=20000)
        await p.screenshot(path=str(OUT / '3-access.png')); await p.keyboard.press('Escape')
        print('effective access: shows "Group: Tools"')

        # 4) Matrix: batch service save + quadrant grant for the editor.
        await p.goto(APP + '/manage?section=permissions&tab=matrix', wait_until='domcontentloaded')
        sel = p.get_by_label('Group or person'); await sel.wait_for(timeout=60000)
        await sel.select_option(value=f'user:{E.id}')
        hist = p.get_by_label('Access to History'); await hist.wait_for(timeout=30000)
        await hist.select_option('none')
        await p.get_by_text('1 unsaved service change').wait_for()
        await p.get_by_role('button', name='Discard').click()
        await p.get_by_text('No unsaved service changes').wait_for()
        assert sql(f"select count(*) from public.perm_service_grants where subject_id='{E.id}'") in (0, '0')
        await hist.select_option('none')
        await p.get_by_role('button', name='Save service changes').click()
        await wait_sql(f"select level from public.perm_service_grants where subject_id='{E.id}' and service_key='history.view'", 'none', 'service grant')
        await p.get_by_label('Access to Tools').select_option('edit')
        await wait_sql(f"select can_edit from public.perm_user_quadrants where user_id='{E.id}' and quadrant_id='tools'", 't', 'quadrant grant')
        await p.screenshot(path=str(OUT / '4-matrix.png')); print('matrix: discard kept nothing; History none + Tools edit saved')

        # 5) Delete with wrong typed email is refused.
        await p.goto(APP + '/manage?section=people', wait_until='domcontentloaded')
        p.once('dialog', lambda d: asyncio.ensure_future(d.accept('wrong@e2e.invalid')))
        await p.get_by_label(f'Edit groups for {NEW}').wait_for(timeout=60000)
        row = p.get_by_label(f'Edit groups for {NEW}').locator('xpath=ancestor::*[.//button[normalize-space()="Delete"]][1]')
        await row.get_by_role('button', name='Delete').click()
        await p.get_by_text("The email didn't match").wait_for(timeout=10000)
        assert sql(f"select count(*) from auth.users where email='{NEW}'") in (1, '1')
        print('delete: mismatched email refused, account kept')
      except Exception:
        await p.screenshot(path=str(OUT / 'fail.png')); raise
      audit = sql("select string_agg(action, ',' order by created_at) from public.perm_audit")
      print('audit:', audit)
      await browser.close()
  finally:
    srv.shutdown()
  assert not errors, errors
  print('perm admin UI acceptance passed')

asyncio.run(main())
