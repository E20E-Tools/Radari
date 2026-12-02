"""Home layout acceptance: disposable SQL backend, blocked hosted traffic, no real settings writes."""
import asyncio,json,sys,re,tempfile
import numpy as np
from PIL import Image
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'e2e/security'))
from fixtures import FakeBackend,USERS,seed_users,sql,literal,APP,claims_for
from playwright.async_api import async_playwright, expect
OUT=Path(tempfile.gettempdir())/'browser'/'home-layout-visual-font';OUT.mkdir(parents=True,exist_ok=True)
# Waits on a loaded machine: each local backend call starts psql, so saves can take a minute.
SLOW=int(__import__('os').environ.get('E2E_SLOW_MS','120000'))
# Requests the signed-in page has open, with start times, to explain a slow save.
INFLIGHT={}
def track(page):
 import time as _t
 page.on('request',lambda r:INFLIGHT.__setitem__(id(r),(_t.monotonic(),r.method,r.url.split('?')[0][-90:])))
 for ev in ('requestfinished','requestfailed'):page.on(ev,lambda r:INFLIGHT.pop(id(r),None))
async def published(page,font):
 try:await page.get_by_text('Home layout published.',exact=True).last.wait_for()
 except Exception:
  import time as _t
  shown=await page.evaluate('()=>[...document.querySelectorAll("[role=alert],[role=status],[data-sonner-toast]")].map(e=>e.innerText.trim()).filter(Boolean)')
  now=_t.monotonic();open_=sorted(((round(now-t),m,u) for t,m,u in INFLIGHT.values()),reverse=True)[:15]
  print('requests still open at publish failure (seconds, method, url):',open_,flush=True)
  raise AssertionError(('publish not confirmed',font,shown))
async def main():
 seed_users();backend=FakeBackend();srv=backend.serve();errors=[]
 original=backend.answer
 def answer(method,path,headers,raw):
  route=urlparse(path).path
  if route in ('/rest/v1/rpc/home_layout_read','/rest/v1/rpc/home_layout_save'):
   user=backend.caller(headers)
   if not user:return 401,{'message':'Unauthorized'},{}
   data=json.loads(raw or '{}')
   if route.endswith('read'):result=sql('select public.home_layout_read()',claims_for(user),'authenticated')
   else:
    args=','.join([literal(json.dumps(data['_layout']))+'::jsonb', 'NULL' if data.get('_expected') is None else literal(data['_expected'])+'::timestamptz',literal(data['_action']), 'NULL' if not data.get('_version') else literal(data['_version']), 'NULL' if not data.get('_confirmation') else literal(data['_confirmation'])])
    result=sql(f'select public.home_layout_save({args})',claims_for(user),'authenticated')
   return 200,result,{}
  return original(method,path,headers,raw)
 backend.answer=answer
 async def handle(route):
  if urlparse(route.request.url).hostname in ('fonts.googleapis.com','fonts.gstatic.com'):
   # Only credential-free public font GET requests leave isolation.
   assert route.request.method=='GET'
   headers=await route.request.all_headers()
   assert not any(k in headers for k in ['authorization','cookie','apikey'])
   await route.continue_();return
  await backend.handle(route)
 async def ws(ws):
  if ws.url.startswith(APP.replace('http','ws')):ws.connect_to_server()
  else:await ws.close()
 try:
  async with async_playwright() as p:
   browser=await p.chromium.launch(headless=True,env={k:v for k,v in __import__('os').environ.items() if k not in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']})
   ctx=await browser.new_context(viewport={'width':1280,'height':1800},accept_downloads=True);ctx.set_default_timeout(SLOW);await ctx.route('**/*',handle);await ctx.route_web_socket('**/*',ws)
   try:
    font_requests=[]
    ctx.on('response',lambda r:font_requests.append(r.url) if r.url.startswith(APP+'/fonts/files/') and r.url.endswith('.woff2') and r.status==200 else None)
    page=await ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));track(page)
    await page.goto(APP+'/auth',wait_until='domcontentloaded');await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
    await page.goto(APP+'/manage?section=home-page',wait_until='domcontentloaded');await page.get_by_role('button',name='Save draft',exact=True).wait_for(timeout=90000)
 
    await expect(page.get_by_role('button',name='Save draft',exact=True)).to_be_enabled(timeout=60000)
    def order(): return page.locator('[data-sortable]').evaluate_all('(es)=>es.filter(e=>Array.from(e.querySelectorAll("button")).some(b=>b.getAttribute("aria-label")?.startsWith("Move up"))).map(e=>e.dataset.sortable)')
    before=await order()
    source=page.get_by_role('button',name='Drag entry-title',exact=True).first
    target=page.get_by_role('button',name='Drag entry-subtitle',exact=True).first
    a=await source.bounding_box();b=await target.bounding_box();assert a and b
    await page.mouse.move(a['x']+a['width']/2,a['y']+a['height']/2)
    await page.mouse.down();await page.mouse.move(b['x']+b['width']/2,b['y']+b['height']/2,steps=20);await page.mouse.up()
    after=await order();assert after!=before,(before,after)
    await page.get_by_role('button',name='Undo',exact=True).click();assert await order()==before
    await page.get_by_role('button',name='Redo',exact=True).click();assert await order()==after
    await page.get_by_role('button',name='Move up entry-subtitle',exact=True).click();assert await order()!=after
    await page.get_by_role('button',name='Discard',exact=True).click()
    print('pointer drag/reorder/undo/redo with order assertions passed',flush=True)
    await page.get_by_role('button',name='Visitor view',exact=True).click()
    for screen in ['Entry','Radar']:
     await page.get_by_role('group',name='Screen',exact=True).get_by_role('button',name=screen,exact=True).click()
     for device in ['desktop','tablet','mobile']:
      await page.get_by_label('Device preview',exact=True).select_option(device)
      await page.set_viewport_size({'width':{'desktop':1280,'tablet':768,'mobile':375}[device],'height':1800})
      if device!='desktop': await page.get_by_role('button',name='Canvas' if device=='tablet' else 'Read-only preview',exact=True).click()
      for _ in range(8):await page.get_by_role('button',name='Zoom in',exact=True).click()
      for dark in [False,True]:
       btn=page.get_by_role('button',name='Dark' if not dark else 'Light',exact=True)
       if await btn.count():await btn.click()
       for rtl in [False]:  # English-only (LTR) since 2026-11-18
        await page.add_style_tag(content='*,*::before,*::after { animation:none!important; transition:none!important; caret-color:transparent!important; } .radar-animation,.radar-design-sweep { display:none!important; }')
        await page.evaluate('document.documentElement.dataset.motion="off"')
        canvas=page.locator('.home-builder-preview')
        await canvas.screenshot(path=str(OUT/f'parity-{screen}-{device}-{dark}-{rtl}-grid.png'))
        await page.get_by_role('button',name='Compare original',exact=True).click()
        await canvas.screenshot(path=str(OUT/f'parity-{screen}-{device}-{dark}-{rtl}-original.png'))
        await page.get_by_role('button',name='Compare original',exact=True).click()
        grid=np.array(Image.open(OUT/f'parity-{screen}-{device}-{dark}-{rtl}-grid.png').convert('RGB'))
        orig=np.array(Image.open(OUT/f'parity-{screen}-{device}-{dark}-{rtl}-original.png').convert('RGB'))
        h=max(grid.shape[0],orig.shape[0]);w=max(grid.shape[1],orig.shape[1]);aa=np.zeros((h,w,3));bb=aa.copy();aa[:grid.shape[0],:grid.shape[1]]=grid;bb[:orig.shape[0],:orig.shape[1]]=orig
        diff=float(np.mean(np.max(np.abs(aa-bb),axis=2)>16));print('parity',screen,device,dark,diff,grid.shape,orig.shape,flush=True)
        assert diff < 0.005,(screen,device,dark,diff)
    # Ring and quadrant list-open parity, all devices, themes (LTR only).
    await page.get_by_role('group',name='Screen',exact=True).get_by_role('button',name='Radar',exact=True).click()
    for device in ['desktop','tablet','mobile']:
     await page.get_by_label('Device preview',exact=True).select_option(device)
     await page.set_viewport_size({'width':{'desktop':1280,'tablet':768,'mobile':375}[device],'height':1800})
     if device!='desktop':await page.get_by_role('button',name='Canvas' if device=='tablet' else 'Read-only preview',exact=True).click()
     for _ in range(8):await page.get_by_role('button',name='Zoom in',exact=True).click()
     for dark in [False,True]:
      btn=page.get_by_role('button',name='Dark' if not dark else 'Light',exact=True)
      if await btn.count():await btn.click()
      for rtl in [False]:  # English-only (LTR) since 2026-11-18
       canvas=page.locator('.home-builder-preview')
       for kind in ['ring','quadrant']:
        control=canvas.locator('svg [role="button"]').filter(has_text=re.compile('Adopt' if kind=='ring' else 'Tools',re.I)).first
        await control.press('Enter')
        await expect(canvas.get_by_role('button',name='Close technology list',exact=True)).to_be_visible()
        chart=canvas.locator('[data-home-block="radar-chart"] > *');side=canvas.get_by_role('complementary')
        box=await chart.bounding_box();sb=await side.bounding_box()
        assert box and sb
        if device=='desktop':
         assert abs(box['y']-sb['y'])<1,(box,sb)
         assert abs(float((await side.evaluate('(e)=>getComputedStyle(e).width')).removesuffix('px'))-288)<1
         css=await side.evaluate('(e)=>{const s=getComputedStyle(e);return [s.position,s.overflowY,s.maxHeight]}')
         assert css==['sticky','auto','1440px'],css
        else:assert sb['y']>=box['y']+box['height'],(box,sb)
        tag=f'list-{kind}-{device}-{dark}-{rtl}'
        await canvas.screenshot(path=str(OUT/(tag+'-grid.png')))
        await page.get_by_role('button',name='Compare original',exact=True).click()
        if not await canvas.get_by_role('button',name='Close technology list',exact=True).count():
         await canvas.locator('svg [role="button"]').filter(has_text=re.compile('Adopt' if kind=='ring' else 'Tools',re.I)).first.press('Enter')
        await expect(canvas.get_by_role('button',name='Close technology list',exact=True)).to_be_visible()
        await canvas.screenshot(path=str(OUT/(tag+'-original.png')))
        grid=np.array(Image.open(OUT/(tag+'-grid.png')).convert('RGB'));orig=np.array(Image.open(OUT/(tag+'-original.png')).convert('RGB'))
        assert grid.shape==orig.shape,(tag,grid.shape,orig.shape)
        diff=float(np.mean(np.max(np.abs(grid.astype(float)-orig.astype(float)),axis=2)>16))
        print('list parity',tag,diff,flush=True);assert diff<0.005,(tag,diff)
        await canvas.get_by_role('button',name='Close technology list',exact=True).press('Enter')
        await page.get_by_role('button',name='Compare original',exact=True).click()
    await page.set_viewport_size({'width':1280,'height':1800})
    # Container backgrounds must not recolour descendant primary buttons/chips.
    async def set_card_background():
     await page.get_by_label('background mode',exact=True).select_option('custom')
     for mode,value in [('light','#000000'),('dark','#000000')]:
      field=page.get_by_label('background '+mode+' hex',exact=True)
      await field.fill(value);await field.press('Tab')
    async def contrast(card,control):
     return await control.evaluate('''(e, cardSelector)=>{
      const card=document.querySelector(cardSelector);
      const rgb=color=>{const c=document.createElement('canvas');c.width=c.height=1;
       const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3)};
      const lum=color=>rgb(color).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
      const bg=getComputedStyle(card).backgroundColor,button=getComputedStyle(e).backgroundColor;
      const a=lum(bg),b=lum(button);return {card:bg,control:button,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
     }''',card)
    await page.get_by_role('group',name='Screen',exact=True).get_by_role('button',name='Entry',exact=True).click()
    await page.get_by_label('Device preview',exact=True).select_option('desktop')
    await page.get_by_label('Add block',exact=True).select_option('card')
    await page.get_by_label('title',exact=True).fill('Contrast regression card')
    await page.get_by_label('label',exact=True).fill('Open radar')
    await page.get_by_label('Internal destination',exact=True).select_option('/')
    await set_card_background()
    custom=page.locator('.home-builder-preview [data-home-block]').filter(has=page.get_by_role('heading',name='Contrast regression card'))
    custom_id=await custom.get_attribute('data-home-block')
    for dark in [False,True]:
     toggle=page.get_by_role('button',name='Dark' if not dark else 'Light',exact=True)
     if await toggle.count():await toggle.click()
     evidence=await contrast(f'[data-home-block="{custom_id}"] > div',custom.get_by_role('link',name='Open radar',exact=True))
     assert evidence['ratio']>=3,evidence
     print('custom card button contrast',dark,evidence,flush=True)
     await custom.screenshot(path=str(OUT/f'contrast-custom-{dark}.png'))
    await page.get_by_role('button',name='Discard',exact=True).click()
    await page.get_by_role('group',name='Screen',exact=True).get_by_role('button',name='Radar',exact=True).click()
    await page.get_by_role('button',name='radar-filters',exact=True).click();await set_card_background()
    card=page.locator('[data-home-block="radar-filters"]')
    await card.get_by_role('button',name='Tools',exact=True).press('Enter')
    for dark in [False,True]:
     toggle=page.get_by_role('button',name='Dark' if not dark else 'Light',exact=True)
     if await toggle.count():await toggle.click()
     evidence=await contrast('[data-home-block="radar-filters"] > div',card.get_by_role('button',name='Tools',exact=True))
     assert await card.get_by_role('button',name='Tools',exact=True).get_attribute('aria-pressed')=='true'
     assert evidence['ratio']>=3,evidence
     print('active quadrant chip contrast',dark,evidence,flush=True)
     await card.screenshot(path=str(OUT/f'contrast-filters-{dark}.png'))
    await page.get_by_role('button',name='Discard',exact=True).click()
    # Every custom root receives styles, including button/link and non-text roots.
    await page.get_by_role('group',name='Screen',exact=True).get_by_role('button',name='Entry',exact=True).click()
    custom_style_report=[]
    for kind in ['heading','text','button','image','card','stats','latest','callout','divider','spacer']:
     await page.get_by_label('Add block',exact=True).select_option(kind)
     for name,value in [('title','Styled '+kind),('text','Technology Radar styled content'),('label','Open radar')]:
      field=page.get_by_label(name,exact=True)
      if await field.count():await field.fill(value)
     destination=page.get_by_label('Internal destination',exact=True)
     if await destination.count():await destination.select_option('/')
     if kind=='image':
      await page.get_by_label('Image URL',exact=True).fill('/brand/logo-styletest123.png')
      await page.get_by_label('Alt text',exact=True).fill('Styled technology image')
     for field,value in [('background','#123456'),('color','#ffffff')]:
      await page.get_by_label(field+' mode',exact=True).select_option('custom')
      for mode in ['light','dark']:
       control=page.get_by_label(field+' '+mode+' hex',exact=True)
       await control.fill(value);await control.press('Tab')
     await page.get_by_label('Block font',exact=True).select_option('Nunito')
     target=page.locator('.home-builder-preview [data-home-block]').last.locator(':scope > *').first
     for dark in [False,True]:
      toggle=page.get_by_role('button',name='Dark' if not dark else 'Light',exact=True)
      if await toggle.count():await toggle.click()
      css=await target.evaluate('(e)=>{const s=getComputedStyle(e);return {tag:e.tagName,bg:s.backgroundColor,color:s.color,font:s.fontFamily,card:s.getPropertyValue("--card"),primary:s.getPropertyValue("--primary")}}')
      assert css['bg']=='rgb(18, 52, 86)' and css['color']=='rgb(255, 255, 255)' and 'Nunito' in css['font'],(kind,dark,css)
      if kind=='button':assert css['tag']=='A' and css['primary'].strip()=='#123456',css
      if kind=='card':
       assert css['primary'].strip()!='#123456',css
       nested=target.get_by_role('link',name='Open radar',exact=True)
       assert await nested.count()==1 and await nested.evaluate('(e)=>e.tagName')=='A'
       preserved=await nested.evaluate('(e)=>getComputedStyle(e).getPropertyValue("--primary").trim()')
       assert preserved==css['primary'].strip(),(kind,dark,preserved,css)
      assert await target.is_visible(),(kind,dark)
      await target.screenshot(path=str(OUT/f'custom-style-{kind}-{dark}.png'))
      custom_style_report.append({'type':kind,'dark':dark,**css})
     await page.get_by_role('button',name='Discard',exact=True).click()
    (OUT/'custom-styles.json').write_text(json.dumps(custom_style_report,indent=2))
    print('all 10 custom block roots styled in light/dark canvas (20 checks)',flush=True)
    # Every HOME_FONTS option: canvas + real visitor screen after isolated Publish.
    await page.set_viewport_size({'width':1280,'height':1800})
    await page.get_by_role('group',name='Screen',exact=True).get_by_role('button',name='Entry',exact=True).click()
    await page.get_by_label('Device preview',exact=True).select_option('desktop')
    await page.get_by_role('button',name='entry-title',exact=True).click()
    fonts=await page.get_by_label('Block font',exact=True).locator('option').evaluate_all('(es)=>es.map(e=>e.value)')
    expected=json.loads(__import__('subprocess').check_output(['bun','-e','import {HOME_FONTS} from "./src/lib/home-layout";console.log(JSON.stringify(HOME_FONTS))'],text=True))
    assert fonts==expected,(fonts,expected)
    font_report=[]
    async def prove_font(target,font):
     computed=await target.evaluate('(e)=>getComputedStyle(e).fontFamily')
     family=font if font!='theme' else computed.split(',')[0].strip().strip('"')
     await page.wait_for_function('f=>[...document.fonts].some(x=>x.family.replaceAll(/^["\x27]|["\x27]$/g,"")===f)',arg=family,timeout=30000)
     await page.evaluate('async f=>{await document.fonts.load(`400 16px "${f}"`,"Technology Radar");await document.fonts.ready}',family)
     evidence=await page.evaluate('f=>({check:document.fonts.check(`400 16px "${f}"`),faces:[...document.fonts].filter(x=>x.family.replaceAll(/^["\x27]|["\x27]$/g,"")===f).map(x=>x.status),requests:performance.getEntriesByType("resource").filter(x=>x.name.startsWith("https://fonts.gstatic.com/")).map(x=>x.name)})',family)
     assert family in computed and evidence['check'] and 'loaded' in evidence['faces'] and font_requests,(font,computed,evidence)
     # CDP resolves actual glyph fonts: computed family alone could silently fall back.
     cdp=await page.context.new_cdp_session(page)
     await cdp.send('DOM.enable');await cdp.send('CSS.enable')
     root=await cdp.send('DOM.getDocument');node=await cdp.send('DOM.querySelector',{'nodeId':root['root']['nodeId'],'selector':'[data-home-block="entry-title"] .crt-entry-title'})
     actual=await cdp.send('CSS.getPlatformFontsForNode',{'nodeId':node['nodeId']})
     await cdp.detach()
     normalized=re.sub('[^a-z]','',family.lower())
     assert any(x['isCustomFont'] and x['glyphCount']>0 and normalized in re.sub('[^a-z]','',x['familyName'].lower()) for x in actual['fonts']),(family,actual)
     return {'font':font,'computed':computed,'loaded':evidence['faces'],'successfulFontRequests':len(font_requests),'actual':actual['fonts']}
    violations=[]
    await page.evaluate('window.__fontViolations=[];document.addEventListener("securitypolicyviolation",e=>{if(e.blockedURI.includes("fonts."))window.__fontViolations.push(e.blockedURI)})')
    for font in fonts:
     await page.get_by_label('Block font',exact=True).select_option(font)
     target=page.locator('[data-home-block="entry-title"] .crt-entry-title')
     canvas_evidence=await prove_font(target,font)
     links=await page.locator('link[id^="home-fonts-"]').evaluate_all('(es)=>es.map(x=>x.href)')
     assert len(links)==(0 if font=='theme' else 1),links
     # Fonts are served by the site (public/fonts/v/<slug>.<hash>.css): one stylesheet per chosen family.
     if font!='theme':assert re.fullmatch(r'.*/fonts/v/[a-z0-9-]+\.[0-9a-f]{8}\.css',links[0]),links
     await page.get_by_role('button',name='Publish',exact=True).click();await page.get_by_role('button',name='Publish layout',exact=True).click();await published(page,font)
     guestctx=await browser.new_context(viewport={'width':1280,'height':1800});guestctx.set_default_timeout(SLOW);await guestctx.route('**/*',handle);await guestctx.route_web_socket('**/*',ws)
     visitor=await guestctx.new_page();await visitor.goto(APP,wait_until='domcontentloaded')
     # Fresh anonymous visitor reaches ACTIVE Entry, not the signed-in bypass or retired Welcome.
     await visitor.evaluate('sessionStorage.removeItem("radar-welcomed")');await visitor.reload(wait_until='domcontentloaded')
     if font=='theme':
      old=page;page=visitor
      live=await prove_font(visitor.locator('[data-home-block="entry-title"] .crt-entry-title'),font)
      page=old
     else:
      old=page;page=visitor
      live=await prove_font(visitor.locator('[data-home-block="entry-title"] .crt-entry-title'),font)
      page=old
     await visitor.screenshot(path=str(OUT/('font-live-'+font.replace(' ','-')+'.png')));await guestctx.unroute_all(behavior='ignoreErrors');await guestctx.close()
     font_report.append({'canvas':canvas_evidence,'live':live})
    violations=await page.evaluate('window.__fontViolations');assert not violations,violations
    (OUT/'fonts.json').write_text(json.dumps(font_report,indent=2));print('all',len(fonts),'font options load and render in canvas + isolated published home',flush=True)
    # Restore default home, then test existing site fonts, independent of HomeFonts.
    await page.get_by_role('button',name='Reset to default layout',exact=True).click();await page.get_by_label('Reset confirmation').fill('RESET');await page.get_by_role('button',name='Reset layout',exact=True).click();await page.get_by_role('dialog').wait_for(state='hidden')
    await page.goto(APP+'/manage?section=appearance',wait_until='domcontentloaded')
    site_font_report=[]
    async def rendered_fonts(selector):
     target=page.locator(selector).first
     await target.wait_for()
     family=await target.evaluate('(e)=>getComputedStyle(e).fontFamily.split(",")[0].trim().replaceAll(/^\"|\"$/g,"")')
     await page.evaluate('async f=>{await document.fonts.load(`600 16px "${f}"`);await document.fonts.ready}',family)
     statuses=await page.evaluate('f=>[...document.fonts].filter(x=>x.family.replaceAll(/^\"|\"$/g,"")===f).map(x=>x.status)',family)
     assert await page.evaluate('f=>document.fonts.check(`600 16px "${f}"`)',family)
     await target.evaluate('(e)=>e.setAttribute("data-font-proof","current")')
     cdp=await ctx.new_cdp_session(page);await cdp.send('DOM.enable');await cdp.send('CSS.enable')
     root=await cdp.send('DOM.getDocument');node=await cdp.send('DOM.querySelector',{'nodeId':root['root']['nodeId'],'selector':'[data-font-proof="current"]'})
     actual=(await cdp.send('CSS.getPlatformFontsForNode',{'nodeId':node['nodeId']}))['fonts'];await cdp.detach()
     await target.evaluate('(e)=>e.removeAttribute("data-font-proof")')
     assert any(x['glyphCount']>0 for x in actual),actual
     if family not in ['Georgia','Segoe UI']:
      assert 'loaded' in statuses,(family,statuses)
      normalized=re.sub('[^a-z]','',family.lower())
      assert any(x['isCustomFont'] and x['glyphCount']>0 and normalized in re.sub('[^a-z]','',x['familyName'].lower()) for x in actual),(family,actual)
     return {'family':family,'faces':statuses,'glyphs':actual}
    font_themes=['modern','classic','rounded','mono','elegant','hub']
    for option in font_themes:
     sql("update public.radar_config set value=jsonb_set(value,'{fontTheme}',"+literal(json.dumps(option))+"::jsonb) where key='settings'")
     for path in ['/technologies','/manage?section=appearance']:
      await page.goto(APP+path,wait_until='domcontentloaded')
      await page.wait_for_function('f=>document.documentElement.dataset.fontTheme===f',arg=option)
      # The idle loader adds a stylesheet per needed family set (none for system-only themes).
      try:
       await page.locator('link[data-theme-fonts], link[rel=stylesheet][href*="family="]').first.wait_for(state='attached',timeout=15000)
      except Exception:
       pass
      assert await page.locator('link[id^="home-fonts-"]').count()==0
      body=await rendered_fonts('#main-content p')
      # Technologies has had no visible display-font title since 30 Nov 2026 (quiet page titles, #54);
      # there a probe heading in the page's own content proves the saved theme's display font.
      if await page.locator('#main-content .font-display').count()==0:
       await page.evaluate('()=>{const h=document.createElement("h2");h.className="font-display text-2xl font-semibold";h.dataset.fontProbe="heading";h.textContent="Technology tracking";document.querySelector("#main-content").prepend(h)}')
      heading=await rendered_fonts('#main-content .font-display')
      site_font_report.append({'option':option,'path':path,'heading':heading,'body':body})
      print('saved fontTheme',option,path,heading['family'],body['family'],flush=True)
    (OUT/'site-fonts.json').write_text(json.dumps(site_font_report,indent=2))
    print('all 6 saved fontTheme options on technologies and Settings (12 page checks)',flush=True)
   finally:
    for context in list(browser.contexts):
     await context.unroute_all(behavior="ignoreErrors");await context.close()
    await browser.close()
 finally:srv.shutdown();srv.server_close()
 assert not errors,errors
 assert not backend.foreign,backend.foreign
 print('Home visual font acceptance passed',flush=True)
asyncio.run(main())
