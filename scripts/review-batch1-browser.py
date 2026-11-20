"""Review acceptance uses synthetic accounts and a socket-only DB; no hosted requests."""
import asyncio, os, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/review-batch1'); OUT.mkdir(parents=True, exist_ok=True)

async def main():
    seed_users()
    backend = FakeBackend(); srv = backend.serve()
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            c = await browser.new_context(viewport={'width':1280,'height':1800})
            await c.route('**/*', backend.handle)
            p = await c.new_page()
            await p.goto(APP+'/auth', wait_until='networkidle')
            assert await p.get_by_role('heading', name='Sign in', exact=True).count() == 1
            email = p.get_by_label('Email', exact=True)
            password = p.get_by_label('Password', exact=True)
            assert await email.get_attribute('autocomplete') == 'username'
            assert await email.get_attribute('inputmode') == 'email'
            assert await password.get_attribute('autocomplete') == 'current-password'
            await password.fill('synthetic-wrong-password')
            await p.get_by_role('button', name='Show password', exact=True).click()
            assert await password.get_attribute('type') == 'text'
            await p.get_by_role('button', name='Hide password', exact=True).click()
            assert await password.get_attribute('type') == 'password'
            await email.fill(USERS['viewer'].email)
            await p.get_by_role('button', name='Sign in', exact=True).click()
            await p.get_by_text('Email or password is incorrect', exact=True).wait_for()
            await expect(p.get_by_role('button', name='Sign in', exact=True)).to_be_enabled(timeout=45000)
            # A failed network operation must also release busy, without a session.
            async def fail_login(route):
                if '/auth/v1/token' in route.request.url: return await route.abort()
                return await route.fallback()
            await c.route('**/*', fail_login)
            await p.get_by_role('button', name='Sign in', exact=True).click()
            await p.get_by_role('button', name='Sign in', exact=True).wait_for()
            await p.wait_for_function("!Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Signing in…')")
            await expect(p.get_by_role('button', name='Sign in', exact=True)).to_be_enabled(timeout=45000)
            await c.unroute('**/*', fail_login)
            await p.screenshot(path=str(OUT/'sign-in-controls.png'))
            await email.fill(USERS['viewer'].email)
            await p.get_by_label('Password', exact=True).fill(USERS['viewer'].password)
            await p.get_by_role('button', name='Sign in', exact=True).click()
            await p.wait_for_url(lambda u: '/auth' not in u, timeout=60000)
            print('viewer sign-in destination:', p.url)
            await p.screenshot(path=str(OUT/'viewer-login.png'))
            if os.environ.get('REVIEW_BASELINE') != '1':
                assert p.url.rstrip('/') == APP.rstrip('/'), p.url
            # Voice preference is browser-local and text survives reduced motion.
            await p.emulate_media(reduced_motion='reduce')
            await p.evaluate("sessionStorage.removeItem('archy_welcomed_v1')")
            await p.reload(wait_until='domcontentloaded')
            await p.get_by_role('button', name='Mute Archy voice', exact=True).wait_for(timeout=20000)
            await p.get_by_role('button', name='Mute Archy voice', exact=True).click()
            assert await p.evaluate("localStorage.getItem('archy-voice-muted-v1')") == '1'
            await p.screenshot(path=str(OUT/'archy-muted.png'))
            await p.evaluate("sessionStorage.removeItem('archy_welcomed_v1')")
            await p.reload(wait_until='domcontentloaded')
            await p.get_by_role('button', name='Unmute Archy voice', exact=True).wait_for(timeout=20000)
            print('password reveal, generic failure, failed-network retry and persisted Archy mute passed')
            await browser.close()
    finally:
        srv.shutdown()
    print('review batch1 browser acceptance passed')
asyncio.run(main())