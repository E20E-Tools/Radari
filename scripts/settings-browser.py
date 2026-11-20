"""Synthetic local SQL only; all external traffic blocked. Opens every Settings section as
admin, editor and viewer, in light and dark, on desktop and phone, across the six Settings styles.
Appearance is the saved site look (settings.settingsStyle / settings.siteMode), seeded by SQL per
run; a conflicting retired browser-local `settings-style` value must be ignored.
Checks: no page errors, no error boundary, sections shown match role, nothing saved."""
import asyncio, json, os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/settings-flow'); OUT.mkdir(parents=True,exist_ok=True)
SECTIONS=['branding','technologies','structure','import','appearance','home-page','navigation','users','teams',
  'permissions','sign-in','governance','committee','requests-review','ai','integrations','monitoring','features',
  'reports','preferences']
EDITOR_OK={'technologies','import','appearance','preferences'}
ADMIN_ONLY_TEXT=['Accounts with a role','Registered visitors','Sections & colours','Top menu']
CONFIG_DIGEST="select md5(coalesce(string_agg(key||value::text,'' order by key),'')) from public.radar_config"
BAD=['Something went wrong','Unexpected Application Error','This section could not load']

async def main():
  seed_users()
  sql("update public.feature_flags set enabled=true where key in ('requests','governance_committee','excel_import','weekly_digest','ai','integrations_center','reports_activity','governance_center','team_usage','security_audit','ops_monitoring')")
  before=sql(CONFIG_DIGEST)
  # sql() parses JSON output; re-serialise so the exact saved value can be restored (jsonb normalises).
  original_settings=json.dumps(sql("select value from public.radar_config where key='settings'"),ensure_ascii=False)
  backend=FakeBackend(); srv=backend.serve(); errors=[]
  async def ws_route(ws):
    if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
    else: await ws.close()
  async def ctx(browser, role, style, dark, phone):
    vp={'width':390,'height':844} if phone else {'width':1280,'height':1800}
    c=await browser.new_context(viewport=vp,color_scheme='dark' if dark else 'light')
    await c.route('**/*',backend.handle); await c.route_web_socket('**/*',ws_route)
    p=await c.new_page(); p.on('pageerror',lambda e:errors.append(f'{role}/{style}/{dark}/{phone}: {e}'))
    await p.goto(APP+'/auth',wait_until='networkidle')
    # Retired personal choice deliberately conflicts with the saved site style; it must not apply.
    decoy='royal' if style!='royal' else 'ocean'
    await p.evaluate('([s,st])=>{localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s));localStorage.setItem("settings-style",st)}',
      [backend.issue(USERS[role]),decoy])
    ROLE[id(p)]=role
    return c,p
  ROLE={}
  role_of=lambda p: ROLE.get(id(p))
  async def visit(p, sec, dark, check_mode=False):
    await p.goto(APP+f'/manage?section={sec}',wait_until='domcontentloaded')
    allowed=role_of(p)=='admin' or sec in ('',*EDITOR_OK)
    try: await p.locator('[data-settings-style]').first.wait_for(timeout=90000)
    except Exception:
      if allowed: raise
      print(f'  {sec}: no Settings shell for this role (left at {p.url.replace(APP,"")})'); return ''
    if check_mode:
      # The saved site mode (not a browser override) decides light/dark for every role.
      for _ in range(60):
        if await p.evaluate("()=>document.documentElement.classList.contains('dark')")==dark: break
        await asyncio.sleep(0.25)
      else: raise AssertionError(f'{sec or "landing"}: saved site mode {"dark" if dark else "light"} not applied')
    await p.evaluate("d=>document.documentElement.classList.toggle('dark',d)",dark)
    # Wait until the section has finished loading (no busy placeholder, no loading text).
    for _ in range(120):
      busy=await p.locator('[aria-busy="true"]').count()
      txt=await p.locator('main').inner_text()
      if not busy and 'Loading your settings' not in txt and 'Checking access' not in txt: break
      await asyncio.sleep(0.5)
    else: raise AssertionError(f'{sec}: still loading')
    await asyncio.sleep(0.6)
    body=await p.locator('main').inner_text()
    for b in BAD: assert b not in body, f'{sec}: {b}'
    return body
  runs=[('admin','ocean',False,False),('admin','midnight',True,False),('admin','emerald',True,True),
        ('editor','sunset',False,False),('editor','royal',True,True),('viewer','ocean',True,False),('viewer','classic',False,True)]
  try:
    async with async_playwright() as pw:
      browser=await pw.chromium.launch(headless=True)
      # Phone home radar: no negative-radius SVG errors in the console.
      for role in ('viewer','admin'):
        c,p=await ctx(browser,role,'ocean',True,True); bad=[]
        p.on('console',lambda m: m.type=='error' and 'negative' in m.text.lower() and bad.append(m.text))
        await p.goto(APP+'/',wait_until='domcontentloaded'); await asyncio.sleep(8)
        assert await p.locator('svg circle').count()>0, 'radar not drawn on phone'
        assert not bad, f'{role} phone console: {bad[:2]}'
        await c.close()
      print('phone home radar: no negative radius errors')
      for role,style,dark,phone in runs:
        # Fixture: the admin-saved site look for this run (SQL, never through the UI).
        sql("update public.radar_config set value=value||jsonb_build_object('settingsStyle','%s','siteMode','%s') where key='settings'"%(style,'dark' if dark else 'light'))
        run_before=sql(CONFIG_DIGEST)
        c,p=await ctx(browser,role,style,dark,phone); tag=f'{role}-{style}-{"dark" if dark else "light"}-{"phone" if phone else "desktop"}'
        try:
          await visit(p,'',dark,check_mode=True)
          st=await p.evaluate("document.querySelector('[data-settings-style]')?.getAttribute('data-settings-style')")
          assert st==style or (style=='classic' and st in (None,'classic')), f'{tag}: style {st}'
          await p.screenshot(path=str(OUT/f'{tag}-landing.png'))
          shown=[]
          for sec in SECTIONS:
            body=await visit(p,sec,dark)
            cards=await p.locator('#manage-section [data-settings-card]').count()
            if role!='admin':
              for t in ADMIN_ONLY_TEXT: assert t not in body, f'{tag} {sec}: admin text {t!r} visible'
              if sec not in EDITOR_OK:
                # Not allowed: absent from the page entirely, not hidden or disabled.
                n=await p.locator('#manage-section').locator('[data-settings-card], input, select, textarea, [role=switch]').count()
                assert n==0, f'{tag} {sec}: {n} disallowed controls present in the page'
                links=await p.locator(f'a[href*="section={sec}"], option[value="{sec}"]').count()
                assert links==0, f'{tag} {sec}: navigation entry present'
            if cards: shown.append(sec)
            if phone:
              ov=await p.evaluate('document.documentElement.scrollWidth>window.innerWidth+1')
              assert not ov, f'{tag} {sec}: horizontal overflow'
            if sec in ('users','ai','appearance','technologies','import','features','sign-in','preferences'):
              await p.screenshot(path=str(OUT/f'{tag}-{sec}.png'))
          if role!='admin':
            assert set(shown)<=EDITOR_OK, f'{tag}: unexpected sections {set(shown)-EDITOR_OK}'
          else:
            assert len(shown)>=12, f'{tag}: only {shown}'
            for must in ('appearance','monitoring'): assert must in shown, f'{tag}: {must} not loaded'
          print(tag,'cards in:',','.join(shown))
        except Exception:
          await p.screenshot(path=str(OUT/f'{tag}-fail.png')); raise
        await c.close()
        assert sql(CONFIG_DIGEST)==run_before, f'{tag}: settings changed by the browser run'
      await browser.close()
  finally:
    srv.shutdown()
  # Restore the original saved settings exactly, then prove nothing else changed.
  sql("update public.radar_config set value=$q$%s$q$::jsonb where key='settings'"%original_settings)
  after=sql(CONFIG_DIGEST)
  assert before==after, 'settings changed'
  assert not errors, errors
  print('settings browser acceptance: admin/editor/viewer, light/dark, desktop/phone, 6 Settings styles, no saves')

asyncio.run(main())
