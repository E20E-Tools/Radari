"""Synthetic local SQL only; outbound traffic blocked. Applies the permission migrations plus the staged
server enforcement to the disposable database, then checks as editor and viewer that explicit "No access"
hides menu entries and pages, that a view-only technology shows a lock with no Edit button, and that the
database refuses the denied service. Nothing is saved through the UI."""
import asyncio, subprocess, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, claims_for, SqlError, APP
from playwright.async_api import async_playwright
OUT = Path('/tmp/browser/perm-roles'); OUT.mkdir(parents=True, exist_ok=True)

def apply(path):
  r = subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', str(ROOT / path)], capture_output=True, text=True)
  assert r.returncode == 0, f'{path}: {r.stderr[-400:]}'

async def menu_links(p, phone):
  """Every link the header menu offers, opening each dropdown group (desktop) or the menu sheet (phone)."""
  hrefs = set()
  if phone:
    await p.locator('button[aria-label="Open navigation"]').click()
    dlg = p.get_by_role('dialog'); await dlg.wait_for()
    await asyncio.sleep(1)
    hrefs |= set(await dlg.locator('a[href^="/"]').evaluate_all('es=>es.map(e=>e.getAttribute("href"))'))
    await p.keyboard.press('Escape'); await asyncio.sleep(0.5)
    return hrefs
  nav = p.locator('header')
  hrefs |= set(await nav.locator('a[href^="/"]').evaluate_all('es=>es.map(e=>e.getAttribute("href"))'))
  triggers = nav.locator('button[aria-haspopup="menu"].site-nav-link')
  for i in range(await triggers.count()):
    await triggers.nth(i).click()
    menu = p.get_by_role('menu'); await menu.wait_for()
    hrefs |= set(await menu.locator('a[href^="/"]').evaluate_all('es=>es.map(e=>e.getAttribute("href"))'))
    await p.keyboard.press('Escape'); await asyncio.sleep(0.3)
  return hrefs

async def main():
  seed_users()
  for m in ('0099_perm_foundation', '0100_perm_user_groups', '0101_perm_groups_matrix'):
    apply(f'drizzle/migrations/{m}.sql')
  apply('drizzle/migrations/0102_perm_server_enforcement.sql')
  sql("update public.feature_flags set enabled=true where key in ('ai_trends','requests')")
  for iid, name in (('docker', 'Docker'), ('k8s', 'Kubernetes')):
    sql(f"""insert into public.radar_items(id,data,sort) values('{iid}','{{"id":"{iid}","name":"{name}","ring":"adopt","quadrant":"tools","status":"new","tags":[],"history":[],"license":"Opensource","securityStatus":"Pending review"}}',1) on conflict do nothing""")
  A, E, V = USERS['admin'], USERS['editor'], USERS['viewer']
  adm = dict(claims=claims_for(A), role='authenticated')
  g = "(select id from public.perm_groups where quadrant_id='tools')"
  sql(f"select public.perm_group_set_members({g}, array['{E.id}'::uuid])", **adm)
  sql(f"select public.perm_set_quadrant_grant('group', {g}, 'tools', 'edit')", **adm)
  sql(f"select public.perm_set_service_grant('user', '{E.id}', 'trends.view', 'none')", **adm)
  sql(f"select public.perm_set_technology_grant('user', '{E.id}', 'docker', 'view')", **adm)
  # Server side: the denied service and the locked technology are refused by the database itself.
  for body, want in ((f"select public.perm_require_service('trends.view')", 'permission_denied:trends.view'),
                     ("update public.radar_items set sort=sort where id='docker'", 'permission_denied')):
    try:
      sql(body, claims=claims_for(E), role='authenticated' if 'perm_require' in body else None) if 'perm_require' in body \
        else sql(f"select set_config('request.jwt.claims','{{\"sub\":\"{E.id}\",\"role\":\"authenticated\"}}',true); {body}")
      raise AssertionError(f'not refused: {body}')
    except SqlError as e:
      assert want in str(e), f'{body}: {e}'
  sql(f"select public.perm_require_service('trends.view')", claims=claims_for(V), role='authenticated')
  print('server: editor refused trends + docker edit; viewer not denied')

  backend = FakeBackend(); srv = backend.serve(); errors = []
  async def ws_route(ws):
    if ws.url.startswith(APP.replace('http', 'ws')): ws.connect_to_server()
    else: await ws.close()
  try:
    async with async_playwright() as pw:
      browser = await pw.chromium.launch(headless=True)
      for role, phone, dark in (('editor', False, False), ('editor', True, True), ('viewer', False, True), ('viewer', True, False)):
        tag = f'{role}-{"phone" if phone else "desktop"}-{"dark" if dark else "light"}'
        c = await browser.new_context(viewport={'width': 390, 'height': 844} if phone else {'width': 1280, 'height': 1800},
                                      color_scheme='dark' if dark else 'light')
        await c.route('**/*', backend.handle); await c.route_web_socket('**/*', ws_route)
        p = await c.new_page(); p.on('pageerror', lambda e, t=tag: errors.append(f'{t}: {e}'))
        await p.goto(APP + '/auth', wait_until='networkidle')
        await p.evaluate('([s,d])=>{localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s));localStorage.setItem("radar-theme-choice",d?"dark":"light")}',
                         [backend.issue(USERS[role]), dark])
        try:
          await p.goto(APP + '/technologies', wait_until='domcontentloaded')
          await p.get_by_text('Kubernetes').first.wait_for(timeout=90000)
          await asyncio.sleep(4)
          locks = await p.locator('[aria-label="Docker: view only"]').count()
          edit_docker = await p.locator('[aria-label="Edit Docker"]').count()
          edit_k8s = await p.locator('[aria-label="Edit Kubernetes"]').count()
          links = await menu_links(p, phone)
          trends_links = int('/trends' in links)
          assert '/technologies' in links, f'{tag}: menu did not open ({sorted(links)})'
          print(tag, 'menu:', sorted(links))
          await p.screenshot(path=str(OUT / f'{tag}-technologies.png'))
          await p.goto(APP + '/trends', wait_until='domcontentloaded')
          denied = p.get_by_text('No access to this page')
          if role == 'editor':
            assert locks >= 1 and edit_docker == 0, f'{tag}: docker lock={locks} edit={edit_docker}'
            assert edit_k8s >= 1, f'{tag}: kubernetes edit missing ({edit_k8s})'
            assert trends_links == 0, f'{tag}: Trends menu entry present'
            assert {'/manage', '/ai-suggest', '/requests'} <= links, f'{tag}: editor lost allowed entries {sorted(links)}'
            await denied.wait_for(timeout=60000)
          else:
            assert locks == 0 and edit_docker == 0 and edit_k8s == 0, f'{tag}: viewer sees lock/edit'
            await asyncio.sleep(6)
            assert await denied.count() == 0, f'{tag}: viewer wrongly denied trends'
            # Trends and Settings are staff-only menu entries by role; a viewer never gets them.
            assert not links & {'/trends', '/manage', '/ai-suggest'}, f'{tag}: viewer sees staff entries {sorted(links)}'
          if phone:
            assert not await p.evaluate('document.documentElement.scrollWidth>window.innerWidth+1'), f'{tag}: overflow'
          await p.screenshot(path=str(OUT / f'{tag}-trends.png'))
          print(tag, f'locks={locks} editDocker={edit_docker} editK8s={edit_k8s} trendsLinks={trends_links}')
        except Exception:
          await p.screenshot(path=str(OUT / f'{tag}-fail.png')); raise
        await c.close()
      await browser.close()
  finally:
    srv.shutdown()
  assert not errors, errors
  print('perm roles browser acceptance: editor denied/locked, viewer baseline unchanged')

asyncio.run(main())
