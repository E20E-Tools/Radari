"""Real editor -> local HTTP stand-in -> socket-only disposable SQL; no production accounts or data."""
import asyncio
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, literal, APP
from playwright.async_api import async_playwright

OUT=Path('/tmp/browser/technology-policy'); OUT.mkdir(parents=True, exist_ok=True)
ITEM='policy-browser'
def stored():
    return sql(f"select data from public.radar_items where id={literal(ITEM)}")

async def main():
    seed_users()
    sql("update public.feature_flags set enabled=false where key not in ('radar_home','tech_detail','technologies_list','settings_core','account_auth','permission_matrix')")
    original={'id':ITEM,'name':'Policy browser','nameAr':'','ring':'trial','quadrant':'tools','status':'new','tags':['original'],'history':[], 'description':'Original description','descriptionAr':'','rationale':'Original rationale','rationaleAr':'','license':'MIT','securityStatus':'Pending review','techChampion':'Original owner','teamsUsing':'Original department'}
    sql(f"insert into public.radar_items(id,data,sort) values({literal(ITEM)},{literal(json.dumps(original))},0)")
    sql(f"insert into public.technology_access_state(item_id,owner_id,created_on) values({literal(ITEM)},{literal(USERS['viewer'].id)},current_date)")
    sql(f"insert into public.editor_quadrants values({literal(USERS['editor'].id)},'tools')")
    sql(f"insert into public.technology_cybersecurity_grants(user_id,granted_by) values({literal(USERS['other'].id)},{literal(USERS['admin'].id)})")
    backend=FakeBackend(); srv=backend.serve()
    errors=[]; count=0
    try:
      async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        for width in [1280,390]:
          for role in ['admin','editor','viewer','other']:
            context=await browser.new_context(viewport={'width':width,'height':1800 if width==1280 else 844})
            await context.route('**/*',backend.handle)
            async def ws_route(ws):
              if ws.url.startswith(APP.replace('http','ws')): ws.connect_to_server()
              else: await ws.close()
            await context.route_web_socket('**/*',ws_route)
            page=await context.new_page()
            page.on('pageerror',lambda e: errors.append(str(e)))
            await page.goto(APP+'/auth',wait_until='domcontentloaded')
            await page.wait_for_load_state("networkidle",timeout=30000)
            session=backend.issue(USERS[role])
            await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',session)
            await page.goto(APP+'/tech/'+ITEM,wait_until='domcontentloaded')
            edit=page.get_by_role('button',name='Edit',exact=True)
            await page.screenshot(path=str(OUT/f"{width}-{role}-start.png"))
            await edit.wait_for(timeout=60000)
            # Full detail group and common editor must use exactly the confirmed heading.
            await page.get_by_role('tab',name='Owner & Department',exact=True).click()
            await page.screenshot(path=str(OUT/f'{width}-{role}-details.png'))
            await edit.click()
            dialog=page.get_by_role('dialog',name='Edit technology',exact=True)
            await dialog.wait_for()
            await dialog.get_by_text('Owner & Department',exact=True).scroll_into_view_if_needed()
            assert await dialog.get_by_text('Owner & Department',exact=True).is_visible()
            await dialog.screenshot(path=str(OUT/f'{width}-{role}-editor.png'))
            metadata=role!='other'; security=role in ['admin','other']
            assert await dialog.get_by_label('Name (English)',exact=True).is_enabled()==metadata
            assert await dialog.get_by_label('Cybersecurity Approval',exact=True).is_enabled()==security
            before=stored()
            values={'Name (English)':f'Policy {width} {role}','Fixed label (English)':'Strategic','Tags (comma separated)':'cloud, governance', 'Overview (English)':'Updated description','Rationale (English)':'Updated rationale','Recommended alternative':'Alternative','When to use':'When appropriate','When not to use':'Avoid obsolete usage','Owner':'Display owner','Department':'Display department','Official documentation':'https://example.org/docs','Internal ADR / RFC':'https://example.org/adr'}
            async def change():
              if metadata:
                for label,value in values.items(): await dialog.get_by_label(label,exact=False).fill(value)
                await dialog.get_by_label('License',exact=True).select_option('Commercial' if role=='editor' else 'Opensource')
                date=sql("select to_char((current_date+interval '6 months')::date,'YYYY-MM-DD')")
                await dialog.get_by_label('Next review date',exact=True).fill(date)
              if security: await dialog.get_by_label('Cybersecurity Approval',exact=True).select_option('Approved' if before.get('securityStatus')!='Approved' else 'Not approved')
            await change()
            await dialog.get_by_role('button',name='Cancel',exact=True).click()
            assert stored()==before, 'Cancel modified stored data'
            await edit.click(); await dialog.wait_for(); await change()
            await dialog.get_by_role('button',name='Save',exact=True).click()
            await dialog.wait_for(state='hidden',timeout=30000)
            after=stored()
            if metadata:
              keys={'Name (English)':'name','Fixed label (English)':'badge','Overview (English)':'description','Rationale (English)':'rationale','Recommended alternative':'recommendedAlternative','When to use':'whenToUse','When not to use':'whenNotToUse','Owner':'techChampion','Department':'teamsUsing','Official documentation':'documentationUrl','Internal ADR / RFC':'adrUrl'}
              for label,key in keys.items(): assert after.get(key)==values[label],key
              assert after['tags']==['cloud','governance']
              assert after['license']==('Commercial' if role=='editor' else 'Opensource')
            else:
              assert {k:v for k,v in after.items() if k!='securityStatus'}=={k:v for k,v in before.items() if k!='securityStatus'}
            if not security: assert after.get('securityStatus')==before.get('securityStatus')
            assert after['history']==before['history']; assert after['id']==ITEM
            await page.reload(wait_until='domcontentloaded'); await edit.wait_for(timeout=30000); await edit.click()
            await dialog.wait_for(); assert await dialog.get_by_label('Name (English)',exact=True).input_value()==after['name']
            await dialog.get_by_role('button',name='Cancel',exact=True).click()
            print(f'PASS {width}px {role}: all fields save/read-back, cancel, license, approval rights and heading',flush=True)
            count+=1; await context.close()
        assert not errors,errors
        assert not backend.foreign,backend.foreign
        await browser.close()
    finally: srv.shutdown(); srv.server_close()
    print(f'Technology editor acceptance passed: {count} role/viewport flows; no production traffic',flush=True)
asyncio.run(main())
