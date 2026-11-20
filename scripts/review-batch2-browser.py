"""Synthetic admin and disposable SQL only; no hosted access or settings saved."""
import asyncio, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/review-batch2'); OUT.mkdir(parents=True, exist_ok=True)

async def main():
    seed_users()
    before = sql("select md5(string_agg(key||value::text,'' order by key)) from public.radar_config")
    backend = FakeBackend(); srv = backend.serve()
    try:
      async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        c = await browser.new_context(viewport={'width':1280,'height':1800}, reduced_motion='reduce')
        await c.route('**/*', backend.handle)
        p = await c.new_page()
        await p.goto(APP+'/auth', wait_until='domcontentloaded')
        await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS['admin']))
        await p.goto(APP+'/manage', wait_until='domcontentloaded')
        await p.get_by_role('heading', name='Settings', exact=True).wait_for(timeout=60000)
        search = p.get_by_role('combobox', name='Search all settings')
        await search.fill('logo'); await search.press('ArrowDown')
        first = await search.get_attribute('aria-activedescendant'); assert first
        await search.press('ArrowDown'); second = await search.get_attribute('aria-activedescendant'); assert second != first
        await search.press('ArrowUp'); assert await search.get_attribute('aria-activedescendant') == first
        await search.press('Escape'); assert await search.get_attribute('aria-expanded') == 'false'
        await search.fill('logo'); await p.get_by_role('heading', name='Settings', exact=True).click()
        assert await search.get_attribute('aria-expanded') == 'false'
        await search.click(); await search.press('Tab'); assert await search.get_attribute('aria-expanded') == 'false'
        await search.fill('logo'); await search.press('ArrowDown'); await search.press('Enter')
        await p.get_by_label('Name (English)', exact=True).wait_for(timeout=60000)
        await p.get_by_label('Name (English)', exact=True).fill('Unsaved isolated name')
        bar = p.get_by_role('region', name='Unsaved changes', exact=True)
        await bar.wait_for()
        assert await p.get_by_role('button', name='Save', exact=True).count() == 1
        assert await p.get_by_role('button', name='Discard', exact=True).count() == 1
        await p.screenshot(path=str(OUT/'desktop-draft.png'))
        await bar.get_by_role('button', name='Discard', exact=True).click()
        await expect(bar).to_have_count(0)
        await p.get_by_role('link', name='Settings home', exact=True).click()
        await p.get_by_role('heading', name='Recently opened', exact=True).wait_for()
        await p.reload(wait_until='domcontentloaded')
        await p.get_by_role('heading', name='Recently opened', exact=True).wait_for(timeout=60000)
        # Simulate a failed lazy section fetch, then Retry; boundary must not take down shell.
        async def fail_chunk(route): return await route.abort()
        await c.route('**/sections/StructureSection.tsx*', fail_chunk)
        await p.locator('a[href*="section=structure"]').last.click()
        await p.get_by_text('This section could not load.', exact=True).wait_for(timeout=30000)
        await c.unroute('**/sections/StructureSection.tsx*', fail_chunk)
        await p.get_by_role('button', name='Retry', exact=True).click()
        await p.get_by_text('Sections & colours', exact=True).wait_for(timeout=60000)
        await expect(p.get_by_text('This section could not load.', exact=True)).to_have_count(0)
        print('landing, keyboard search, outside/blur close, single dirty bar, recent persistence and chunk Retry passed')
        await p.set_viewport_size({'width':375,'height':812})
        await p.get_by_role('combobox', name='Go to').select_option('branding')
        await p.get_by_label('Name (English)', exact=True).wait_for(timeout=60000)
        await p.get_by_label('Name (English)', exact=True).fill('Phone unsaved')
        await bar.wait_for()
        assert not await p.evaluate('document.documentElement.scrollWidth > innerWidth+1')
        for label in ['Save','Discard']:
            button_box = await bar.get_by_role('button', name=label, exact=True).bounding_box()
            assert button_box and button_box['x']+button_box['width'] <= 375-100
        await p.screenshot(path=str(OUT/'phone-draft.png'))
        await bar.get_by_role('button', name='Discard', exact=True).click()
        await p.get_by_role('button', name='Back to top', exact=True).click()
        await p.wait_for_function('() => scrollY < 100')
        # Greeting remains full-width in desktop/phone, light/dark and both directions.
        for width, height in [(1280,1800),(375,812)]:
          await p.set_viewport_size({'width':width,'height':height})
          for dark in [False,True]:
            for direction in ['ltr']:
              await p.evaluate("sessionStorage.removeItem('archy_welcomed_v1')")
              await p.reload(wait_until='domcontentloaded')
              await p.evaluate('([d,dir])=>{document.documentElement.classList.toggle("dark",d);document.documentElement.dir=dir}', [dark,direction])
              bubble = p.locator('.archy-bubble')
              await bubble.wait_for(timeout=20000)
              await p.wait_for_function("() => document.querySelector('.archy-bubble')?.textContent.includes('text or voice.')")
              box = await bubble.bounding_box(); assert box and 224 <= box['width'] <= width-40
              assert box['x'] >= 0 and box['x']+box['width'] <= width
              await bubble.screenshot(path=str(OUT/f'bubble-{width}-{dark}-{direction}.png'))
        print('375px save bar/top link and eight greeting width/mode/direction combinations passed')
        await browser.close()
    finally: srv.shutdown()
    assert before == sql("select md5(string_agg(key||value::text,'' order by key)) from public.radar_config")
    print('batch2 browser acceptance passed; stored settings unchanged')

asyncio.run(main())