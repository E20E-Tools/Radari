"""Synthetic local SQL and mocked advisory AI only; all external traffic blocked."""
import asyncio, json, re, sys, base64
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, literal, APP
from playwright.async_api import async_playwright
OUT=Path('/tmp/browser/move-oversight'); OUT.mkdir(parents=True,exist_ok=True)

async def main():
  seed_users()
  sql("update public.feature_flags set enabled=true where key in ('ai','ai_classify','dependencies','security_audit','ops_monitoring','dependency_monitoring','technologies_list')")
  items=[{'id':f'circle-{i}','name':name,'ring':ring,'quadrant':'tools','status':'new','tags':[],'history':[],'description':'Synthetic pilot technology'} for i,(name,ring) in enumerate([('Docker','adopt'),('Terraform','trial'),('Backstage','assess'),('Jenkins','hold')])]
  for i,item in enumerate(items): sql(f"insert into public.radar_items(id,data,sort) values({literal(item['id'])},{literal(json.dumps(item))},{i+10})")
  sql("insert into public.technology_stewardship(item_id,dependencies,relations) values('circle-0',ARRAY['circle-1'],'[{\"target\":\"circle-1\",\"type\":\"depends_on\",\"note\":\"Synthetic\"},{\"target\":\"circle-2\",\"type\":\"integrates_with\",\"note\":\"Synthetic\"}]'),('circle-2','{}','[{\"target\":\"circle-3\",\"type\":\"replaces\",\"note\":\"Synthetic\"}]')")
  backend=FakeBackend(); srv=backend.serve(); errors=[]; advice_calls=0
  try:
    async with async_playwright() as p:
      browser=await p.chromium.launch(headless=True)
      for width in [1280,390]:
        context=await browser.new_context(viewport={'width':width,'height':1800 if width==1280 else 844})
        async def handle(route):
          nonlocal advice_calls
          url=route.request.url
          if '/_serverFn/' in url:
            decoded=base64.urlsafe_b64decode(url.split('/_serverFn/')[1].split('?')[0]+'===').decode()
            if "getTechnologyPolicy" in decoded:
              await route.fulfill(status=200,content_type="application/json",body=json.dumps({"result":{"installed":False,"items":[],"createQuadrants":[]}})); return
            if 'adviseOnDraft' in decoded:
              advice_calls+=1
              result={'ok':True,'advice':{'fit':'fit','quadrant':'tools','ring':'assess','reason':'Synthetic advice: retain the human decision.'}} if advice_calls%2 else {'ok':False,'error':'Synthetic AI unavailable'}
              await route.fulfill(status=200,content_type='application/json',body=json.dumps({'result':result})); return
          await backend.handle(route)
        await context.route('**/*',handle)
        async def ws_route(ws):
          if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
          else: await ws.close()
        await context.route_web_socket('**/*',ws_route)
        page=await context.new_page(); page.on('pageerror',lambda e:errors.append(str(e)))
        await page.goto(APP+'/auth',wait_until='networkidle')
        await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
        await page.goto(APP+'/technologies',wait_until='domcontentloaded')
        await page.locator("button[aria-expanded]").filter(has_text="Docker").last.wait_for(timeout=60000)
        await page.locator("button[aria-expanded]").filter(has_text="Docker").last.click()
        await page.get_by_role('button',name='Full details',exact=True).first.wait_for(timeout=60000)
        await page.get_by_role('button',name='Full details',exact=True).first.click()
        expanded=page.get_by_role('dialog'); await expanded.wait_for()
        name=await expanded.locator('h2').first.inner_text()
        before=sql(f"select data from public.radar_items where id='circle-0'")
        await expanded.get_by_role('button',name='Manage',exact=True).click(); await page.get_by_role('menuitem',name='Move to Trial',exact=True).click()
        dialog=page.get_by_role('dialog',name='Move '+name,exact=True)
        await dialog.get_by_label('Reason for ring move (required)',exact=False).fill('Synthetic pilot approved')
        await dialog.get_by_role('button',name='Get AI opinion',exact=True).click()
        await dialog.get_by_text('Synthetic advice: retain the human decision.',exact=True).wait_for()
        assert sql(f"select data from public.radar_items where id={literal(before['id'])}")==before
        await dialog.get_by_role('button',name='Ignore advice',exact=True).click()
        await dialog.get_by_role('button',name='Cancel',exact=True).click()
        assert sql(f"select data from public.radar_items where id={literal(before['id'])}")==before
        await expanded.get_by_role('button',name='Manage',exact=True).click(); await page.get_by_role('menuitem',name='Move to Trial',exact=True).click()
        await dialog.get_by_label('Reason for ring move (required)',exact=False).fill('Synthetic pilot approved')
        await dialog.get_by_role('button',name='Get AI opinion',exact=True).click()
        await dialog.get_by_text('Synthetic AI unavailable',exact=True).wait_for()
        await dialog.screenshot(path=str(OUT/f'{width}-move.png'))
        await dialog.get_by_role('button',name='Confirm move',exact=True).click()
        await dialog.wait_for(state='hidden',timeout=60000)
        after=sql(f"select data from public.radar_items where id={literal(before['id'])}")
        assert after['ring']=='trial'; assert after['history'][-1]['note']=='Synthetic pilot approved'
        # Restore synthetic fixture between viewport runs only.
        sql(f"update public.radar_items set data={literal(json.dumps(before))} where id={literal(before['id'])}")
        # Settings > Monitoring now shows one link card per monitoring page.
        await page.goto(APP+'/manage?section=monitoring',wait_until='domcontentloaded')
        for text,path in [('Security audit','/security'),('Error & service monitoring','/monitoring'),('Dependency monitoring','/dependency-monitoring')]:
          link=page.locator(f'main a[href="{path}"]').filter(has_text=text).first
          await link.wait_for(timeout=60000); await link.click(); await page.wait_for_url('**'+path)
          await page.goto(APP+'/manage?section=monitoring',wait_until='domcontentloaded')
        await page.screenshot(path=str(OUT/f'{width}-oversight.png'))
        await page.goto(APP+'/dependencies',wait_until='domcontentloaded')
        network=page.get_by_role('group',name='Technology dependency network',exact=True)
        await network.locator('[role=button]').first.wait_for(timeout=60000)
        # Three synthetic links; integrates_with is two-way, so it is drawn without an arrow.
        await network.locator('g[pointer-events=none] > path').nth(2).wait_for(state='attached',timeout=30000)
        edges=await network.locator('g[pointer-events=none] > path').count()
        assert edges==3,(width,edges)
        assert await network.locator('path[marker-end]').count()==2
        for theme in ['classic','quantum','circuit','holo','neural','orbit']:
          await page.evaluate('(theme)=>{document.documentElement.setAttribute("data-design-theme",theme);document.documentElement.classList.add("dark");document.documentElement.dir="rtl"}',theme)
          assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
          await page.get_by_role('button',name='Reset view',exact=True).click()
          metrics=await network.evaluate('el=>{const s=el.getScreenCTM();const g=el.querySelector("g[transform]");return [...g.querySelectorAll("text")].map(t=>{const m=t.getScreenCTM();return parseFloat(getComputedStyle(t).fontSize)*Math.hypot(m.a,m.b)})}')
          assert min(metrics)>=10.9,metrics
          await network.screenshot(path=str(OUT/f'{width}-{theme}-map.png'))
        initial=await network.locator('g[transform]').get_attribute('transform')
        await page.get_by_role('button',name='Zoom in',exact=True).click()
        assert await network.locator('g[transform]').get_attribute('transform')!=initial
        await page.get_by_role('button',name='Reset view',exact=True).click()
        await network.get_by_role('button',name=re.compile(r'^Docker · Adopt')).first.focus(); await page.keyboard.press('Enter')
        await page.get_by_role('link',name='Open technology',exact=True).click()
        await page.wait_for_url(re.compile(r'/tech/[^/?#]+'),wait_until='commit'); print('OPENED',page.url,flush=True)
        await page.get_by_role('heading',name='Docker',exact=True).first.wait_for(timeout=60000)
        await page.wait_for_load_state('networkidle')
        await context.close()
      # Named security viewer keeps a direct header entry; Settings itself stays admin-only.
      sql(f"insert into public.security_viewers(user_id,granted_by) values({literal(USERS['viewer'].id)},{literal(USERS['admin'].id)}) on conflict do nothing")
      for width in [1280,390]:
        for role in ['admin','viewer','editor','other','guest']:
          context=await browser.new_context(viewport={'width':width,'height':1800 if width==1280 else 844})
          await context.route('**/*',backend.handle)
          await context.route_web_socket('**/*',ws_route)
          page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
          await page.goto(APP+'/auth',wait_until='networkidle')
          if role!='guest':
            await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS[role]))
          if role=='admin':
            await page.goto(APP+'/manage?section=monitoring',wait_until='domcontentloaded')
            link=page.locator('main a[href="/security"]').filter(has_text='Security audit').first
            await link.wait_for(timeout=60000);await link.click()
          else:
            await page.goto(APP+'/technologies',wait_until='domcontentloaded')
            if role!='guest': await page.locator('button[aria-expanded]').filter(has_text='Docker').last.wait_for(timeout=60000)
            if role=='viewer':
              if width<1024: await page.get_by_role('button',name='Open navigation',exact=True).click()
              link=page.locator('header a[href="/security"], [role=dialog] a[href="/security"]').filter(visible=True).first
              await link.wait_for(timeout=60000);await link.click()
            else:
              assert await page.locator('a[href="/security"]').count()==0
              await page.goto(APP+'/security',wait_until='domcontentloaded')
          if role in ['admin','viewer']:
            await page.get_by_role('tab',name='Overview',exact=True).wait_for(timeout=60000)
            assert await page.get_by_role('tab',name='Viewers',exact=True).count()==(1 if role=='admin' else 0)
            await page.get_by_role('tab',name='Investigate',exact=True).click()
            await page.get_by_role('table').wait_for(timeout=60000)
          elif role=='guest':
            await page.wait_for_url('**/auth**',timeout=60000)
          else:
            await page.get_by_text('You do not have access to security events.',exact=False).wait_for(timeout=60000)
            assert await page.get_by_role('tab',name='Overview',exact=True).count()==0
          await page.screenshot(path=str(OUT/f'{width}-security-{role}.png'))
          await page.wait_for_load_state('networkidle')
          await context.close()
      assert not errors,errors; assert not backend.foreign,backend.foreign
      await browser.close()
    print('Move/oversight browser passed: cancel/save/read-back, optional/failing advice, Settings navigation, six-theme circular maps; Security admin/granted viewer allowed, editor/ungranted viewer/guest denied at desktop/phone; synthetic data only.')
  finally: srv.shutdown();srv.server_close()
asyncio.run(main())