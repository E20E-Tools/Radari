"""English-only acceptance (B1, 2026-11-18) on a disposable DB: no hosted writes.
Stored/URL Arabic values are ignored; every key screen renders English, LTR, no Arabic text."""
import asyncio, re, sys, shutil
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright

OUT = Path('/tmp/browser/english-only')
ARABIC = re.compile('[\u0600-\u06FF]')

async def main():
    shutil.rmtree(OUT, ignore_errors=True); OUT.mkdir(parents=True)
    seed_users()
    sql("""INSERT INTO public.radar_items(id,data) VALUES('eo-item','{"id":"eo-item","name":"English Only Item","nameAr":"عنصر","quadrant":"tools","ring":"trial","description":"Overview text","descriptionAr":"نص","history":[{"date":"2026-11-01","ring":"trial"}]}') ON CONFLICT DO NOTHING""")
    backend = FakeBackend(); srv = backend.serve(); errors = []
    async def ws(route):
        if route.url.startswith(APP.replace('http', 'ws')): route.connect_to_server()
        else: await route.close()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        ctx = await browser.new_context(viewport={'width': 1280, 'height': 1800})
        await ctx.add_cookies([{'name': 'radar-lang', 'value': 'ar', 'url': APP}])
        await ctx.route('**/*', backend.handle); await ctx.route_web_socket('**/*', ws)
        page = await ctx.new_page()
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' else None)
        async def check(name, url, wait):
            await page.goto(APP + url, wait_until='domcontentloaded')
            await page.wait_for_selector(wait, timeout=45000)
            await page.wait_for_timeout(1500)
            html = await page.evaluate('[document.documentElement.lang, document.documentElement.dir]')
            text = await page.evaluate('document.body.innerText')
            await page.screenshot(path=str(OUT / f'{name}.png'))
            assert html == ['en', 'ltr'], (name, html)
            hits = ARABIC.findall(text)
            assert not hits, (name, ''.join(hits)[:80])
            assert await page.get_by_role('button', name=re.compile('^(ع|EN|English|العربية)$')).count() == 0, name
            print('PASS', name, html, flush=True)
        await page.goto(APP + '/auth', wait_until='domcontentloaded')
        await page.evaluate('()=>{localStorage.setItem("radar-lang","ar");localStorage.setItem("radar-ar-off","0")}')
        await check('1-entry', '/auth?lang=ar', 'input[type=email], button')
        await check('3-technologies', '/technologies?lang=ar', 'text=English Only Item')
        await check('4-technology', '/tech/eo-item?lang=ar', 'h1')
        await page.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS['admin']))
        # First visible circle: a bare 'svg circle' first matches nav icons that are hidden below 2xl.
        await check('2-radar-home', '/?lang=ar', 'svg circle >> visible=true')
        # Settings rebuild (1 Dec 2026): the old Branding section is the "Name, logo & About" tab of
        # Site look, and the landing page lists sections in group cards instead of a side menu.
        await check('5-settings', '/manage?section=branding&lang=ar', 'role=tab[name="Name, logo & About"]')
        await check('6-manage', '/manage?lang=ar', 'text=Site look')
        await browser.close()
    srv.shutdown()
    bad = [e for e in errors if 'Content Security Policy' in e or 'pageerror' in e or 'Refused' in e]
    print('console errors:', len(errors), errors[:5], flush=True)
    assert not bad, bad
    print('English-only acceptance passed', flush=True)

asyncio.run(main())
