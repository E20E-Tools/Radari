"""Shared appearance saving against disposable SQL only; all hosted traffic blocked."""
import asyncio,sys,json
from urllib.parse import urlparse,parse_qs
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'e2e/security'))
from fixtures import FakeBackend,USERS,seed_users,sql,APP,literal,claims_for
from playwright.async_api import async_playwright,expect,TimeoutError as PlaywrightTimeoutError
OUT=Path('/tmp/browser/design-theme-save');OUT.mkdir(parents=True,exist_ok=True)
async def main():
 seed_users(); backend=FakeBackend()
 original=backend.answer
 def answer(method,path,headers,raw):
  parsed=urlparse(path)
  if method=='PATCH' and parsed.path=='/rest/v1/radar_config':
   user=backend.caller(headers)
   if not user:return 401,{'message':'Unauthorized'},{}
   data=json.loads(raw);query=parse_qs(parsed.query)
   key=query['key'][0].removeprefix('eq.');stamp=query['updated_at'][0].removeprefix('eq.')
   # Preserve the real CAS, RLS and triggers; emulate PostgREST return=representation.
   result=sql(f"WITH changed AS (UPDATE public.radar_config SET value={literal(json.dumps(data['value']))}::jsonb,updated_at={literal(data['updated_at'])}::timestamptz WHERE key={literal(key)} AND updated_at={literal(stamp)}::timestamptz RETURNING updated_at) SELECT coalesce(jsonb_agg(changed),'[]'::jsonb) FROM changed",claims_for(user),'authenticated')
   return 200,result,{}
  return original(method,path,headers,raw)
 backend.answer=answer;server=backend.serve()
 sql("UPDATE public.radar_config SET value=value || '{\"title\":\"Isolated radar\",\"titleAr\":\"\",\"logo\":\"\",\"colorTheme\":\"hub\",\"footerFirst\":\"First\",\"footerSecond\":\"Second\"}'::jsonb WHERE key='settings'")
 errors=[]
 async def ws(route):
  if route.url.startswith(APP.replace('http','ws')):route.connect_to_server()
  else:await route.close()
 try:
  async with async_playwright() as p:
   browser=await p.chromium.launch(headless=True)
   context=await browser.new_context(viewport={'width':1280,'height':1800})
   await context.route('**/*',backend.handle);await context.route_web_socket('**/*',ws)
   page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto(APP+'/auth')
   await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
   await page.goto(APP+'/manage?section=appearance')
   await page.get_by_role('heading',name='Signature — Radar experiences').wait_for(timeout=90000)
   # Appearance cards start collapsed (Themes open); open them all for the checks below.
   await page.evaluate('''document.querySelectorAll('[id^="look-"] h3 button[aria-expanded="false"]').forEach(b=>b.click())''')
   shell=page.locator('[data-settings-style].min-h-\\[calc\\(100vh-4rem\\)\\]')
   for width,height in [(1280,1800),(719,922),(390,844),(320,740)]:
    await page.set_viewport_size({'width':width,'height':height})
    assert await page.locator('#look-themes button[aria-pressed]').count()==17
    assert await page.locator('#look-settings-style button[aria-pressed]').count()==6
    categories=page.get_by_role('navigation',name='Appearance categories')
    await categories.scroll_into_view_if_needed()
    await categories.screenshot(path=str(OUT/f'appearance-categories-{width}.png'))
    assert await page.locator('[id^="look-"]').evaluate_all('(nodes) => nodes.map(n => n.id)')==['look-themes','look-settings-style','look-colours','look-login','look-fonts','look-mode','look-radar','look-details','look-pages']
    for name,target in [('Themes','look-themes'),('Settings styles','look-settings-style'),('Sign-in screen','look-login'),('Colours','look-colours'),('Fonts','look-fonts'),('Display mode','look-mode'),('Radar','look-radar'),('Technology details','look-details'),('Page layouts','look-pages')]:
     await page.get_by_role('navigation',name='Appearance categories').get_by_role('button',name=name,exact=True).click()
     await expect(page.locator('#'+target)).to_be_in_viewport()
    await page.get_by_role('navigation',name='Appearance categories').get_by_role('button',name='Themes',exact=True).click()
    await page.wait_for_timeout(300)
    await page.screenshot(path=str(OUT/f'appearance-organized-{width}.png'))
    assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth')
    for dark in [False,True]:
     await page.get_by_role('button',name='Night mode' if dark else 'Light mode',exact=True).click()
     await page.wait_for_function('(dark) => document.documentElement.classList.contains("dark") === dark',arg=dark)
     styles=page.locator('#look-settings-style')
     await styles.scroll_into_view_if_needed()
     await styles.screenshot(path=str(OUT/f'appearance-styles-{width}-{"dark" if dark else "light"}.png'))
     assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth')
    await page.get_by_role('button',name='Discard',exact=True).first.click()
   print('Appearance order, eight categories, 17 themes and six style previews passed at 1280/719/390/320px in light and night mode')
   for width,height in [(1280,1800),(390,844)]:
    await page.set_viewport_size({'width':width,'height':height})
    await page.get_by_role('button',name='Night mode',exact=True).click()
    await expect(page.get_by_role('button',name='Night mode',exact=True)).to_have_attribute('aria-pressed','true')
    await page.wait_for_function('() => document.documentElement.classList.contains("dark")')
    await page.locator('#look-mode').screenshot(path=str(OUT/f'night-mode-{width}.png'))
    assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth')
    await page.get_by_role('button',name='Discard',exact=True).first.click()
    await page.wait_for_function('() => !document.documentElement.classList.contains("dark")')
   for width,height in [(1280,1800),(390,844)]:
    await page.set_viewport_size({'width':width,'height':height})
    for name,style in [('Ocean Teal','ocean'),('Midnight Indigo','midnight'),('Emerald Glass','emerald'),('Sunset Amber','sunset'),('Royal Slate','royal'),('Classic Neutral','classic')]:
     await page.locator('#look-settings-style').get_by_role('button',name=name,exact=True).click()
     await expect(shell).to_have_attribute('data-settings-style',style)
    await page.locator('#look-settings-style').get_by_role('button',name='Ocean Teal',exact=True).click()
    await page.get_by_role('button',name='Discard',exact=True).first.click()
    await expect(shell).to_have_attribute('data-settings-style','classic')
   await page.set_viewport_size({'width':1280,'height':1800})
   await page.locator('#look-settings-style').get_by_role('button',name='Ocean Teal',exact=True).click()
   await page.locator('#look-themes button[aria-pressed]').filter(has_text='Mission Control').click()
   await page.get_by_role('button',name='Use theme',exact=True).click()
   await page.get_by_role('button',name='Night mode',exact=True).click()
   await page.get_by_role('button',name='Save',exact=True).first.click()
   # The shell removes its sticky Save bar once all forms are clean.
   await expect(page.get_by_role('button',name='Save',exact=True)).to_have_count(0,timeout=60000)
   assert sql("SELECT value->>'designTheme' FROM public.radar_config WHERE key='settings'")=='mission'
   assert sql("SELECT value->>'settingsStyle' FROM public.radar_config WHERE key='settings'")=='ocean'
   assert sql("SELECT value->>'siteMode' FROM public.radar_config WHERE key='settings'")=='dark'
   await page.reload()
   await page.get_by_role('heading',name='Signature — Radar experiences').wait_for(timeout=90000)
   await page.evaluate('''document.querySelectorAll('[id^="look-"] h3 button[aria-expanded="false"]').forEach(b=>b.click())''')
   await expect(page.locator('html')).to_have_attribute('data-design-theme','mission')
   await expect(shell).to_have_attribute('data-settings-style','ocean')
   await expect(page.get_by_role('button',name='Night mode',exact=True)).to_have_attribute('aria-pressed','true')
   await page.wait_for_function('() => document.documentElement.classList.contains("dark")')
   await page.locator('#look-settings-style').get_by_role('button',name='Ocean Teal',exact=True).screenshot(path=str(OUT/'settings-saved.png'))
   await page.locator('#look-themes button[aria-pressed]').filter(has_text='Mission Control').screenshot(path=str(OUT/'admin-saved.png'))
   guest=await browser.new_context(viewport={'width':390,'height':844})
   await guest.route('**/*',backend.handle);await guest.route_web_socket('**/*',ws)
   visitor=await guest.new_page();visitor.on('pageerror',lambda e:errors.append(str(e)))
   await visitor.goto(APP+'/technologies')
   await expect(visitor.locator('html')).to_have_attribute('data-design-theme','mission',timeout=60000)
   await visitor.wait_for_function('() => document.documentElement.classList.contains("dark")')
   assert not await visitor.evaluate('document.documentElement.scrollWidth>innerWidth')
   await visitor.screenshot(path=str(OUT/'guest-saved.png'))
   # Force a normally light design to prove guests receive the explicit mode, not its default.
   sql("UPDATE public.radar_config SET value=value || '{\"designTheme\":\"classic\"}'::jsonb WHERE key='settings'")
   await visitor.reload()
   await expect(visitor.locator('html')).to_have_attribute('data-design-theme','classic',timeout=60000)
   await visitor.wait_for_function('() => document.documentElement.classList.contains("dark")')
   await visitor.get_by_role('heading',name='Technology tracking',exact=True).wait_for()
   await visitor.wait_for_timeout(1500)
   print('night colors',await visitor.evaluate('({bg:getComputedStyle(document.body).backgroundColor,fg:getComputedStyle(document.body).color,root:getComputedStyle(document.documentElement).getPropertyValue("--background")})'))
   await visitor.screenshot(path=str(OUT/'guest-night-classic.png'))
   unchanged=sql("SELECT md5(value::text) FROM public.radar_config WHERE key='settings'")
   await page.goto(APP+'/technologies')
   for actor,label in [(page,'account'),(visitor,'guest')]:
    for width,height in [(1280,1800),(390,844)]:
     await actor.set_viewport_size({'width':width,'height':height})
     await actor.wait_for_timeout(2000)
     # On a busy runner the first click can land before the header hydrates and do nothing.
     # Click again only while the button still offers "Turn off", so a late toggle is never undone.
     for _ in range(3):
      await actor.get_by_role('button',name='Turn off night mode',exact=True).click()
      try:
       await actor.get_by_role('button',name='Turn on night mode',exact=True).wait_for(timeout=5000)
       break
      except PlaywrightTimeoutError:
       if not await actor.get_by_role('button',name='Turn off night mode',exact=True).count():
        break
     try:
      await expect(actor.get_by_role('button',name='Turn on night mode',exact=True)).to_have_attribute('aria-pressed','false')
     except AssertionError:
      await actor.screenshot(path=str(OUT/f'debug-toggle-{label}-{width}.png'))
      print('DEBUG toggle', label, width, await actor.evaluate("[...document.querySelectorAll('button[aria-label*=night]')].map(b=>[b.getAttribute('aria-label'),b.getAttribute('aria-pressed'),b.offsetParent!==null])"), flush=True)
      raise
     await actor.reload()
     await expect(actor.get_by_role('button',name='Turn on night mode',exact=True)).to_be_visible(timeout=60000)
     await actor.wait_for_function('() => !document.documentElement.classList.contains("dark")')
     await actor.get_by_role('button',name='Turn on night mode',exact=True).click()
     await expect(actor.get_by_role('button',name='Turn off night mode',exact=True)).to_have_attribute('aria-pressed','true')
     await actor.reload()
     await expect(actor.get_by_role('button',name='Turn off night mode',exact=True)).to_be_visible(timeout=60000)
     await actor.wait_for_function('() => document.documentElement.classList.contains("dark")')
     assert not await actor.evaluate('document.documentElement.scrollWidth>innerWidth')
     await actor.locator('header').screenshot(path=str(OUT/f'{label}-toggle-{width}.png'))
   assert sql("SELECT md5(value::text) FROM public.radar_config WHERE key='settings'")==unchanged
   print('personal night mode account and guest toggle/reload passed without settings writes')
   assert not errors,errors
   print('shared design Save and guest read-back passed')
   await browser.close()
 finally:server.shutdown()
asyncio.run(main())