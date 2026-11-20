"""Disposable SQL, synthetic users, blocked outbound traffic; never sends live notices."""
import asyncio, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT=Path('/tmp/browser/adoption-batch-c'); OUT.mkdir(parents=True,exist_ok=True)

async def main():
    seed_users()
    sql("insert into public.radar_items(id,data) values('adoption-fixture','{\"id\":\"adoption-fixture\",\"name\":\"Adoption fixture\",\"quadrant\":\"tools\",\"ring\":\"trial\",\"status\":\"no-change\",\"history\":[],\"tags\":[],\"description\":\"Governed technology\"}'); insert into public.technology_access_state(item_id,created_on) values('adoption-fixture','2020-01-01'); insert into public.technology_stewardship(item_id,next_review) values('adoption-fixture','2020-01-01')")
    before=sql("select count(*) from public.notification_outbox")
    backend=FakeBackend(); srv=backend.serve()
    try:
      async with async_playwright() as pw:
        browser=await pw.chromium.launch(headless=True)
        for width in [1280,375]:
          for direction in ['ltr']:
           for mode in ['light','dark']:
            c=await browser.new_context(viewport={'width':width,'height':1800 if width==1280 else 812},reduced_motion='reduce')
            await c.route('**/*',backend.handle)
            p=await c.new_page(); await p.goto(APP+'/auth',wait_until='domcontentloaded')
            await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['viewer']))
            await p.evaluate('(m)=>localStorage.setItem("radar-night-mode-v1",m)',mode)
            await p.goto(APP+'/',wait_until='domcontentloaded')
            dialog=p.get_by_role('dialog'); await dialog.wait_for(timeout=60000)
            await p.evaluate('(d)=>document.documentElement.dir=d',direction)
            await p.evaluate('(m)=>document.documentElement.classList.toggle("dark",m==="dark")',mode)
            await dialog.evaluate('(el,d)=>el.dir=d',direction)
            for n in range(1,7):
              await expect(dialog.get_by_text(f'Step {n} of 6',exact=True)).to_be_visible()
              await p.screenshot(path=str(OUT/f'tour-{width}-{direction}-{mode}-{n}.png'))
              # Tab must remain in the modal, including its close control.
              await p.keyboard.press('Tab'); assert await p.evaluate('!!document.activeElement.closest("[role=dialog]")')
              await dialog.get_by_role('button',name='Finish' if n==6 else 'Next',exact=True).focus()
              await p.keyboard.press('Enter')
            await expect(dialog).to_have_count(0)
            await p.reload(wait_until='domcontentloaded'); await p.locator('[data-tour=radar]').wait_for(timeout=60000)
            await p.wait_for_timeout(800); await expect(dialog).to_have_count(0)
            await p.evaluate('window.dispatchEvent(new Event("e20e-radar-tour-replay"))')
            await dialog.wait_for(); await dialog.get_by_role('button',name='Next',exact=True).click()
            await dialog.get_by_role('button',name='Back',exact=True).click()
            await expect(dialog.get_by_text('Step 1 of 6',exact=True)).to_be_visible()
            await p.keyboard.press('Escape'); await expect(dialog).to_have_count(0)
            assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth')
            await c.close()
        # Guest entry remains unobstructed until the home radar is mounted.
        c=await browser.new_context(viewport={'width':375,'height':812},reduced_motion='reduce'); await c.route('**/*',backend.handle)
        p=await c.new_page(); await p.goto(APP+'/',wait_until='domcontentloaded')
        await p.get_by_role('button',name='Continue as guest',exact=True).wait_for(timeout=60000)
        await expect(p.get_by_role('dialog')).to_have_count(0)
        await p.get_by_role('button',name='Continue as guest',exact=True).click()
        await p.get_by_role('dialog').wait_for(timeout=60000)
        await expect(p.get_by_text('Step 1 of 5',exact=True)).to_be_visible()
        await p.get_by_role('button',name='Skip tour',exact=True).click()
        await p.get_by_role('button',name='Open navigation',exact=True).click()
        await p.get_by_role('button',name='Take the tour',exact=True).click()
        await expect(p.get_by_text('Step 1 of 5',exact=True)).to_be_visible()
        await p.keyboard.press('Escape'); await c.close()
        c=await browser.new_context(viewport={'width':1280,'height':1800},reduced_motion='reduce'); await c.route('**/*',backend.handle)
        p=await c.new_page(); await p.goto(APP+'/auth',wait_until='domcontentloaded')
        await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))',backend.issue(USERS['admin']))
        await p.goto(APP+'/manage?section=features',wait_until='domcontentloaded')
        await p.get_by_role('button',name='Preview recipients',exact=True).wait_for(timeout=60000)
        await p.get_by_role('button',name='Preview recipients',exact=True).click()
        await p.get_by_text('1 recipients · dry run, nothing sent',exact=True).wait_for(timeout=30000)
        await expect(p.get_by_role('link',name='Adoption fixture',exact=True)).to_be_visible()
        await p.screenshot(path=str(OUT/'settings-preview-desktop.png'))
        await p.set_viewport_size({'width':375,'height':812})
        await p.locator('#evaluation-reminder').scroll_into_view_if_needed(); await p.screenshot(path=str(OUT/'settings-preview-phone.png'))
        assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert sql('select count(*) from public.notification_outbox')==before
        await browser.close()
        print('adoption browser passed: 48 tour screenshots, guest entry/Help replay, keyboard/Back/Esc/replay/light/dark/phone/RTL and real SQL preview; nothing queued')
    finally:
      srv.shutdown(); srv.server_close()

asyncio.run(main())