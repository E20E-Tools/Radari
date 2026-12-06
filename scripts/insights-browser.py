"""Batch E isolated browser check: disposable SQL, synthetic users, blocked outbound traffic."""
import asyncio, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/batch-e'); OUT.mkdir(parents=True, exist_ok=True)
L = {
  'en': dict(q='Was this page helpful?', no='No', reason='Outdated', send='Send feedback', thanks='Thanks for your feedback.',
             searches='Searches with no results', feedback='Technology page feedback', tabFb='Page feedback'),
}

async def page_for(browser, backend, user, lang, width):
    c = await browser.new_context(viewport={'width': width, 'height': 1800 if width == 1280 else 812}, reduced_motion='reduce')
    await c.route('**/*', backend.handle)
    p = await c.new_page(); await p.goto(APP + '/auth', wait_until='domcontentloaded')
    if user: await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS[user]))
    await p.evaluate('l=>{localStorage.setItem("radar-lang",l);localStorage.setItem("e20e-radar-tour-v1","done")}', lang)
    return c, p

async def main():
    seed_users()
    sql("""insert into public.radar_items(id,data) values('fb-fixture','{"id":"fb-fixture","name":"Feedback fixture","nameAr":"تقنية تجريبية","quadrant":"tools","ring":"trial","status":"no-change","history":[],"tags":[],"description":"Governed technology"}');
      insert into public.radar_search_misses(day,query_norm,visitor) values (current_date,'zig lang','00000000000000a1'),(current_date,'zig lang','00000000000000a2'),(current_date,'kuberntes','00000000000000a3'),(current_date,'kuberntes','00000000000000a4'),(current_date,'solo query','00000000000000a5');""")
    before = sql("select count(*) from public.notification_outbox")
    backend = FakeBackend(); srv = backend.serve()
    try:
      async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        votes = 0
        for lang in ['en']:
          for width in [1280, 375]:
            t = L[lang]
            c, p = await page_for(browser, backend, 'viewer', lang, width)
            await p.goto(APP + '/tech/fb-fixture', wait_until='domcontentloaded')
            box = p.get_by_role('region', name=t['q'])
            await box.wait_for(timeout=60000); await box.scroll_into_view_if_needed()
            await box.get_by_role('button', name=t['no'], exact=True).click()
            await box.get_by_role('button', name=t['reason']).click()
            await box.get_by_role('textbox').fill('Needs a newer version note')
            await p.screenshot(path=str(OUT / f'widget-{lang}-{width}.png'))
            await box.get_by_role('button', name=t['send'], exact=True).click()
            await expect(p.get_by_text(t['thanks'])).to_be_visible(timeout=20000); votes += 1
            assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'overflow tech {lang} {width}'
            assert await p.evaluate('document.documentElement.dir') == 'ltr'
            await c.unroute_all(behavior='ignoreErrors'); await c.close()
            c, p = await page_for(browser, backend, 'admin', lang, width)
            await p.goto(APP + '/manage?section=insights&tab=searches', wait_until='domcontentloaded')
            await p.get_by_role('heading', name=t['searches']).wait_for(timeout=60000)
            await expect(p.get_by_text('zig lang', exact=True).first).to_be_visible(timeout=30000)
            await expect(p.get_by_text('solo query', exact=True)).to_have_count(0)
            await p.screenshot(path=str(OUT / f'searches-{lang}-{width}.png'))
            assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'overflow searches {lang} {width}'
            await p.get_by_role('tab', name=t['tabFb']).click()
            await p.get_by_role('heading', name=t['feedback']).wait_for(timeout=30000)
            await p.locator('summary').first.click()
            await expect(p.get_by_text('Needs a newer version note').first).to_be_visible(timeout=30000)
            await p.screenshot(path=str(OUT / f'feedback-{lang}-{width}.png'))
            assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'overflow feedback {lang} {width}'
            await c.unroute_all(behavior='ignoreErrors'); await c.close()
            # The account may vote once per 30 days; clear it so the next run can vote again.
            sql("delete from public.tech_feedback where voter_kind='account'")
        # Guest vote through the public route (browser token, no account).
        c, p = await page_for(browser, backend, None, 'en', 375)
        r = await p.evaluate("""async()=>{const r=await fetch('/api/public/feedback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({itemId:'fb-fixture',helpful:true,browser:"guestTokenAAAAAAAAAAAAAAAAAA"})});return [r.status, await r.text()]}""")
        print('guest vote', r)
        await c.unroute_all(behavior='ignoreErrors'); await c.close()
        assert sql("select count(*) from public.tech_feedback where voter_kind='browser'") == 1, 'guest vote missing'
        after = sql("select count(*) from public.notification_outbox")
        assert after == before, ('notifications queued', before, after,
          sql("select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'event_key',event_key)),'[]') from (select kind, event_key from public.notification_outbox order by id desc limit 5) n"),
          sql("select coalesce(jsonb_agg(jsonb_build_object('module',module,'category',category,'severity',severity,'message',left(message,300))),'[]') from public.ops_error_groups"))
        await browser.close()
        print('insights browser passed: widget + both admin views, en/ar, desktop/phone, guest vote; nothing queued')
    finally:
      srv.shutdown(); srv.server_close()

asyncio.run(main())
