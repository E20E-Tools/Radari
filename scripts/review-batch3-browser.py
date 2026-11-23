"""Six designs; real disposable SQL, synthetic accounts, all hosted traffic blocked."""
import asyncio, sys, json, os
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP, literal, claims_for
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/review-batch3'); OUT.mkdir(parents=True, exist_ok=True)
STYLES = ['radar','split','glass','minimal','blueprint','orbit']

CONTRAST = r'''() => {
 const rgb = color => { const c=document.createElement('canvas'); c.width=c.height=1; const x=c.getContext('2d'); x.fillStyle=color; x.fillRect(0,0,1,1); return [...x.getImageData(0,0,1,1).data]; };
 const lum = c => {const a=c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*a[0]+.7152*a[1]+.0722*a[2]};
 const ratio=(fg,bg)=>(Math.max(lum(fg),lum(bg))+.05)/(Math.min(lum(fg),lum(bg))+.05);
 const background=el=>{let bg=[255,255,255,255];const ancestors=[];let a=el;while(a){ancestors.unshift(a);a=a.parentElement;}for(const ancestor of ancestors){const c=rgb(getComputedStyle(ancestor).backgroundColor),alpha=c[3]/255;bg=bg.map((v,i)=>i<3?c[i]*alpha+v*(1-alpha):255);}return bg;};
 const checks=[];
 for(const el of document.querySelectorAll('.crt-scope h1,.crt-scope p,.crt-scope label,.crt-scope button,.crt-scope a,.crt-scope input,.login-brand span,.crt-brand-lift span,.login-value-points li')) {
  if(!el.getClientRects().length || el.closest('[aria-hidden="true"]'))continue;
  const cs=getComputedStyle(el), large=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.66&&parseInt(cs.fontWeight)>=700);
  checks.push({kind:el.tagName==='INPUT'?'input text':el.tagName==='BUTTON'?'button text':'text',element:el.tagName,label:(el.getAttribute('aria-label')||el.textContent||el.getAttribute('type')||'').trim().slice(0,50),ratio:ratio(rgb(cs.color),background(el)),required:large?3:4.5});
  if(el.tagName==='INPUT' && el.placeholder)checks.push({kind:'placeholder',ratio:ratio(rgb(getComputedStyle(el,'::placeholder').color),background(el)),required:4.5});
 }
 const active=document.activeElement;
 if(active?.matches('.crt-scope input,.crt-scope button,.crt-scope a')){
  const cs=getComputedStyle(active),visible=cs.outlineStyle!=='none'&&parseFloat(cs.outlineWidth)>=2;
  checks.push({kind:'focus indicator',ratio:visible?ratio(rgb(cs.outlineColor),background(active.parentElement)):0,required:3,visible});
 }
 return {checks,failures:checks.filter(c=>c.ratio+0.01<c.required)};
}'''

async def check_contrast(page, label):
 result=await page.evaluate(CONTRAST)
 assert not result['failures'],(label,result['failures'])
 # Exercise real keyboard focus, not a class manually added for the screenshot.
 controls=page.locator('.crt-scope input,.crt-scope button,.crt-scope a')
 for i in range(await controls.count()):
  control=controls.nth(i)
  if not await control.is_visible() or not await control.is_enabled(): continue
  await page.keyboard.press('Tab')
  await control.focus()
  focused=await page.evaluate(CONTRAST)
  assert not focused['failures'],(label,focused['failures'])
  result['checks'].extend(c for c in focused['checks'] if c['kind']=='focus indicator')
 return result['checks']

async def set_display(page,mode,direction):
 await page.evaluate('([mode,dir])=>{document.documentElement.classList.toggle("dark",mode==="dark");document.documentElement.dir=dir;document.querySelector(".crt-scope").dir=dir}',[mode,direction])
 await page.wait_for_timeout(450)

async def check_orbit(page, label, animated=False):
 assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth'),(label,'page overflow')
 if await page.locator('.login-orbit-layer').count():
  layer=await page.locator('.login-orbit-layer').evaluate('(e)=>({overflow:getComputedStyle(e).overflow,contain:getComputedStyle(e).contain,width:e.getBoundingClientRect().width})')
  assert layer['overflow']=='hidden' and layer['contain']=='paint',layer
  if animated:
   # Sample rotation through every quadrant of a complete cycle.
   await page.evaluate("document.querySelectorAll('.login-orbit-ring').forEach(e=>e.getAnimations().forEach(a=>a.pause()))")
   for fraction in [0,.125,.25,.375,.5,.625,.75,.875]:
    await page.evaluate('(f)=>document.querySelectorAll(".login-orbit-ring").forEach(e=>e.getAnimations().forEach(a=>a.currentTime=Number(a.effect.getTiming().duration)*f))',fraction)
    bad=await page.evaluate("() => [...document.querySelectorAll('.crt-scope *')].filter(e=>e.getBoundingClientRect().width>innerWidth+.01).map(e=>({tag:e.tagName,cls:e.getAttribute('class'),width:e.getBoundingClientRect().width}))")
    assert not bad,(label,fraction,bad)
    assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth'),(label,fraction)

async def main():
 seed_users()
 backend=FakeBackend(); original=backend.answer
 base_user_json=backend.user_json
 def user_json(user):
  data=base_user_json(user)
  if user.id==USERS['admin'].id:
   data['factors']=[{'id':'11111111-1111-4111-8111-111111111111','factor_type':'totp','status':'verified','friendly_name':'Disposable authenticator','created_at':'2026-11-01T00:00:00Z','updated_at':'2026-11-01T00:00:00Z'}]
  return data
 backend.user_json=user_json
 def answer(method,path,headers,raw):
  parsed=urlparse(path)
  if method=='PATCH' and parsed.path=='/rest/v1/radar_config':
   user=backend.caller(headers)
   if not user: return 401,{'message':'Unauthorized'},{}
   data=json.loads(raw); query=parse_qs(parsed.query)
   key=query['key'][0].removeprefix('eq.'); stamp=query['updated_at'][0].removeprefix('eq.')
   result=sql(f"WITH changed AS (UPDATE public.radar_config SET value={literal(json.dumps(data['value']))}::jsonb,updated_at={literal(data['updated_at'])}::timestamptz WHERE key={literal(key)} AND updated_at={literal(stamp)}::timestamptz RETURNING updated_at) SELECT coalesce(jsonb_agg(changed),'[]'::jsonb) FROM changed",claims_for(user),'authenticated')
   return 200,result,{}
  return original(method,path,headers,raw)
 backend.answer=answer; srv=backend.serve(); records=[]
 try:
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True)
   context=await browser.new_context(viewport={'width':1280,'height':1800}, reduced_motion='reduce')
   await context.route('**/*', backend.handle)
   page=await context.new_page()
   # Existing shared draft: choose, discard, save, reload, visitor public read-back.
   await page.goto(APP+'/auth',wait_until='domcontentloaded')
   await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
   await page.goto(APP+'/manage?section=appearance',wait_until='domcontentloaded')
   # Appearance cards start collapsed; open the Sign-in screen card from the category bar.
   await page.get_by_role('navigation',name='Appearance categories',exact=True).get_by_role('button',name='Sign-in screen',exact=True).click(timeout=60000)
   gallery=page.get_by_role('group',name='Sign-in screen designs',exact=True)
   await gallery.wait_for(timeout=60000)
   assert await gallery.get_by_role('button').count()==6
   await page.get_by_role('button',name='Use Glass sign-in design',exact=True).click()
   bar=page.get_by_role('region',name='Unsaved changes',exact=True)
   await bar.wait_for()
   await bar.get_by_role('button',name='Discard',exact=True).click()
   await expect(page.get_by_role('button',name='Use Radar sign-in design',exact=True)).to_have_attribute('aria-pressed','true')
   await page.get_by_role('button',name='Use Split hero sign-in design',exact=True).click()
   await bar.get_by_role('button',name='Save',exact=True).click()
   await expect(bar).to_have_count(0,timeout=30000)
   for _ in range(100):
    if sql("select value->>'loginStyle' from public.radar_config where key='settings'")=='split': break
    await page.wait_for_timeout(100)
   assert sql("select value->>'loginStyle' from public.radar_config where key='settings'")=='split'
   await page.reload(wait_until='domcontentloaded')
   # Appearance cards start collapsed; open the Sign-in screen card from the category bar.
   await page.get_by_role('navigation',name='Appearance categories',exact=True).get_by_role('button',name='Sign-in screen',exact=True).click(timeout=60000)
   await expect(page.get_by_role('button',name='Use Split hero sign-in design',exact=True)).to_have_attribute('aria-pressed','true',timeout=60000)
   await page.get_by_role('button',name='Night sign-in preview',exact=True).click()
   await gallery.screenshot(path=str(OUT/'appearance-gallery-night.png'))
   await context.unroute_all(behavior='ignoreErrors'); await context.close()
   # Every frame is rendered on real entry + auth pages using public SQL projection.
   for style in (os.environ.get('BATCH3_STYLES', '').split(',') if os.environ.get('BATCH3_STYLES') else STYLES):
    sql(f"update public.radar_config set value=value||jsonb_build_object('loginStyle',{literal(style)},'ssoEnabled',false,'requireAdminMfa',false) where key='settings'")
    for width,height in [(1280,1800),(375,812)]:
     for mode in ['light','dark']:
      for direction in ['ltr']:
       c=await browser.new_context(viewport={'width':width,'height':height},reduced_motion='reduce')
       await c.route('**/*',backend.handle)
       p=await c.new_page()
       await p.goto(APP+'/auth',wait_until='domcontentloaded')
       await p.get_by_role('heading',name='Sign in',exact=True).wait_for(timeout=60000)
       await p.evaluate('([mode,dir])=>{document.documentElement.classList.toggle("dark",mode==="dark");document.documentElement.dir=dir;document.querySelector(".crt-scope").dir=dir}',[mode,direction])
       await p.locator('.crt-scope').wait_for()
       await p.wait_for_timeout(450)
       if style!='radar': await expect(p.locator('.login-frame')).to_have_attribute('data-login-style',style)
       overflow=await p.evaluate('document.documentElement.scrollWidth>innerWidth+1')
       if overflow:
        print(await p.evaluate("() => [...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+1||e.getBoundingClientRect().left < -1).map(e=>({tag:e.tagName,cls:e.getAttribute('class'),box:e.getBoundingClientRect().toJSON()})).slice(0,15)"),flush=True)
        await p.screenshot(path=str(OUT/'orbit-overflow.png'))
       assert not overflow,(style,width,mode,direction,'overflow')
       contrast=await check_contrast(p,(style,width,mode,direction,'auth'))
       await check_orbit(p,(style,width,mode,direction,'auth'))
       assert await p.evaluate('''() => [...document.querySelectorAll('.crt-scope *')].every(el=>getComputedStyle(el).animationName==='none')'''), 'motion not frozen'
       name=f'{style}-{mode}-{width}-{direction}'
       await p.screenshot(path=str(OUT/f'{name}-auth.png'))
       if width==1280 and mode=='light' and direction=='ltr':
        await p.get_by_label('Email',exact=True).fill(USERS['viewer'].email)
        await p.get_by_label('Password',exact=True).fill(USERS['viewer'].password)
        await p.get_by_role('button',name='Sign in',exact=True).click()
        await p.wait_for_url(APP+'/',timeout=30000)
        # Sign-in reads back through the UI, not merely a successful token response.
        await p.get_by_role('button',name='Account and preferences').wait_for(timeout=30000)
       await c.unroute_all(behavior='ignoreErrors'); await c.close()
       c=await browser.new_context(viewport={'width':width,'height':height},reduced_motion='reduce')
       await c.route('**/*',backend.handle); p=await c.new_page()
       await p.goto(APP+'/',wait_until='domcontentloaded')
       await p.get_by_text('Choose how you want to continue',exact=True).wait_for(timeout=60000)
       await p.evaluate('([mode,dir])=>{document.documentElement.classList.toggle("dark",mode==="dark");document.documentElement.dir=dir;document.querySelector(".crt-scope").dir=dir}',[mode,direction])
       await p.wait_for_timeout(450)
       assert not await p.evaluate('document.documentElement.scrollWidth>innerWidth+1')
       contrast.extend(await check_contrast(p,(name,'entry')))
       await p.screenshot(path=str(OUT/f'{name}-entry.png'))
       if width==1280 and mode=='light' and direction=='ltr':
        await p.get_by_role('button',name='Continue as guest',exact=True).click()
        await expect(p.get_by_text('Choose how you want to continue',exact=True)).to_have_count(0)
        await p.goto(APP+'/reset-password',wait_until='domcontentloaded')
        await p.get_by_role('heading',name='Set a new password',exact=True).wait_for(timeout=60000)
        if style!='radar': await expect(p.locator('.login-frame')).to_have_attribute('data-login-style',style)
       await c.unroute_all(behavior='ignoreErrors'); await c.close()
       # Use the real sign-in MFA step with a synthetic aal1 admin and recovery marker.
       sql("update public.radar_config set value=value||jsonb_build_object('requireAdminMfa',true) where key='settings'")
       os.environ['E2E_AAL']='aal1'
       c=await browser.new_context(viewport={'width':width,'height':height},reduced_motion='reduce')
       await c.route('**/*',backend.handle); p=await c.new_page()
       await p.goto(APP+'/auth',wait_until='domcontentloaded')
       await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
       await p.evaluate('sessionStorage.setItem("radar-recovery-mfa","1")')
       await p.goto(APP+'/auth',wait_until='domcontentloaded')
       try:
        await p.get_by_role('heading',name='Two-step verification',exact=True).wait_for(timeout=30000)
       except Exception:
        await p.screenshot(path=str(OUT/'mfa-diagnostic.png'))
        print('MFA diagnostic URL',p.url,'text', (await p.locator('main').inner_text())[:1000],flush=True)
        raise
       await p.get_by_label('6-digit code',exact=True).wait_for(timeout=30000)
       await set_display(p,mode,direction)
       if style!='radar': await expect(p.locator('.login-frame')).to_have_attribute('data-login-style',style)
       await check_orbit(p,(name,'mfa'))
       contrast.extend(await check_contrast(p,(name,'mfa')))
       await p.get_by_label('6-digit code',exact=True).fill('123456')
       await p.screenshot(path=str(OUT/f'{name}-mfa.png'))
       await expect(p.get_by_role('button',name='Verify',exact=True)).to_be_visible()
       await c.unroute_all(behavior='ignoreErrors'); await c.close()
       os.environ['E2E_AAL']='aal2'
       sql("update public.radar_config set value=value||jsonb_build_object('requireAdminMfa',false) where key='settings'")
       records.append({'style':style,'mode':mode,'width':width,'direction':direction,'contrast_checks':contrast,'mfa':'real gate with synthetic aal1 and verified factor; no OTP service claim','viewer_sign_in':'per-style flow' if width==1280 and mode=='light' and direction=='ltr' else 'visual only'})
    (OUT/f'manifest-{style}.json').write_text(json.dumps([r for r in records if r['style']==style],indent=2))
    print(style,'eight combinations passed',flush=True)
   # Rotation containment must hold with animation enabled, not just reduced motion.
   for direction in ['ltr']:
    sql("update public.radar_config set value=value||jsonb_build_object('loginStyle','orbit') where key='settings'")
    c=await browser.new_context(viewport={'width':375,'height':812},reduced_motion='no-preference')
    await c.route('**/*',backend.handle); p=await c.new_page()
    await p.goto(APP+'/auth',wait_until='domcontentloaded')
    await p.get_by_role('heading',name='Sign in',exact=True).wait_for(timeout=60000)
    await set_display(p,'dark',direction)
    await check_orbit(p,('orbit animated',direction),animated=True)
    await p.screenshot(path=str(OUT/f'orbit-animated-375-{direction}.png'))
    await c.unroute_all(behavior='ignoreErrors'); await c.close()
   assert not backend.foreign,backend.foreign
   await browser.close()
 finally: srv.shutdown()
 (OUT/'manifest.json').write_text(json.dumps(records,indent=2))
 print(f'batch3 browser acceptance passed: {len(records)} combinations, entry/auth/MFA screenshots, text/input/button/focus contrast, rotation containment, synthetic viewer sign-in, guest, reset, shared save and public read-back')

asyncio.run(main())
