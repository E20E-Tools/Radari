"""Batch F isolated browser check: request tracker, My requests chips, Settings targets and Teams
channel setup against a loopback stub (no real outbound traffic). Disposable SQL only."""
import asyncio, json, re, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/batch-f'); OUT.mkdir(parents=True, exist_ok=True)
STUB_PORT = 18931
received: list[dict] = []

class Stub(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get('content-length') or 0)
        received.append(json.loads(self.rfile.read(n) or b'{}'))
        self.send_response(202); self.end_headers()
    def log_message(self, *a): pass

V = USERS['viewer'].id
R1, R2, R3 = ('f1000000-0000-4000-8000-0000000000%02d' % i for i in (1, 2, 3))
L = {
  'en': dict(progress='Request progress', committee='Committee', overdue='Overdue', email='Request updates by email',
             targets='Response-time targets', kpi='Overdue requests', test='Send test message', passed='Test passed',
             failed='Test failed', save='Save', teams='Microsoft Teams', sent='Request submitted'),
}

def payload(name, ring='trial'):
    return json.dumps({"name": name, "ring": ring, "quadrant": "tools", "requesterName": "Viewer", "department": "IT",
                       "reason": "Need it", "description": "Language", "opportunities": "Tools"})

async def page_for(browser, backend, user, lang, width):
    c = await browser.new_context(viewport={'width': width, 'height': 1800 if width == 1280 else 812}, reduced_motion='reduce')
    await c.route('**/*', backend.handle)
    p = await c.new_page(); await p.goto(APP + '/auth', wait_until='domcontentloaded')
    await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS[user]))
    await p.evaluate('l=>{localStorage.setItem("radar-lang",l);localStorage.setItem("e20e-radar-tour-v1","done")}', lang)
    return c, p

async def no_overflow(p, label):
    assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'overflow {label}'

async def main():
    seed_users()
    sql(f"""update public.feature_flags set enabled=true where key in ('requests','request_sla','webhooks');
      insert into public.technology_requests(id,user_id,kind,payload) values
       ('{R1}','{V}','add','{payload("Overdue fixture")}'),
       ('{R2}','{V}','add','{payload("Committee fixture")}'),
       ('{R3}','{V}','add','{payload("Applied fixture", "adopt")}');
      update public.technology_requests set created_at=now()-interval '20 days' where id='{R1}';
      update public.technology_requests set created_at=now()-interval '6 days', committee_outcome='pending',
        conversation=('[{{"author":"admin","action":"comment","message":"Sent to committee: needs a vote","date":"'||to_char(now()-interval '2 days','YYYY-MM-DD"T"HH24:MI:SS"Z"')||'"}}]')::jsonb where id='{R2}';
      update public.technology_requests set created_at=now()-interval '15 days', status='approved', stage='decided',
        decided_at=now()-interval '5 days', published_at=now()-interval '4 days',
        conversation=('[{{"author":"admin","action":"approved","message":"Fits","date":"'||to_char(now()-interval '5 days','YYYY-MM-DD"T"HH24:MI:SS"Z"')||'"}}]')::jsonb where id='{R3}';""")
    notices = sql(f"select count(*) from public.notifications where request_id is not null and title_ar ~ '[\u0600-\u06FF]'")
    assert int(notices) >= 4, f'bilingual request notices missing: {notices}'
    stub = HTTPServer(('127.0.0.1', STUB_PORT), Stub); threading.Thread(target=stub.serve_forever, daemon=True).start()
    backend = FakeBackend(); srv = backend.serve()
    try:
      async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        for lang in ['en']:
          t = L[lang]
          for width in [1280, 375]:
            # Requester: My requests (chips + email opt-in) and request page tracker.
            c, p = await page_for(browser, backend, 'viewer', lang, width)
            await p.goto(APP + '/requests?tab=mine', wait_until='domcontentloaded')
            await expect(p.locator('[data-sla="overdue"]').first).to_be_visible(timeout=60000)
            await expect(p.locator('[data-sla="overdue"]').first).to_contain_text(t['overdue'])
            await expect(p.get_by_text(t['email']).first).to_be_visible()
            await p.screenshot(path=str(OUT / f'my-requests-{lang}-{width}.png'))
            await no_overflow(p, f'my requests {lang} {width}')
            await p.goto(APP + f'/requests/{R2}', wait_until='domcontentloaded')
            tracker = p.get_by_test_id('request-tracker')
            await tracker.wait_for(timeout=60000)
            await expect(tracker.get_by_role('heading', name=t['progress'])).to_be_visible()
            await expect(tracker.locator('li[aria-current="step"]')).to_contain_text(t['committee'])
            await tracker.scroll_into_view_if_needed()
            await p.screenshot(path=str(OUT / f'tracker-committee-{lang}-{width}.png'))
            await no_overflow(p, f'tracker {lang} {width}')
            assert await p.evaluate('document.documentElement.dir') == 'ltr'
            await p.goto(APP + f'/requests/{R3}', wait_until='domcontentloaded')
            await p.get_by_test_id('request-tracker').wait_for(timeout=60000)
            assert await p.locator('[data-testid="request-tracker"] li[aria-current="step"]').count() == 0
            await p.screenshot(path=str(OUT / f'tracker-applied-{lang}-{width}.png'))
            await c.unroute_all(behavior='ignoreErrors'); await c.close()
            # Admin: Settings → Requests targets, landing overdue line, Integrations Teams setup.
            c, p = await page_for(browser, backend, 'admin', lang, width)
            await p.goto(APP + '/manage?section=requests-review', wait_until='domcontentloaded')
            await p.get_by_role('heading', name=t['targets']).wait_for(timeout=60000)
            await p.screenshot(path=str(OUT / f'settings-targets-{lang}-{width}.png'))
            await no_overflow(p, f'settings {lang} {width}')
            await p.goto(APP + '/manage', wait_until='domcontentloaded')
            kpi = p.get_by_test_id('overdue-requests-kpi')
            await kpi.wait_for(timeout=60000)
            await expect(kpi).to_contain_text(t['kpi'])
            await p.goto(APP + '/manage?section=integrations&tab=notify', wait_until='domcontentloaded')
            if lang == 'en' and width == 1280:
              await p.locator('#wh-name').wait_for(timeout=60000)
              await p.locator('#wh-name').fill('Architecture channel')
              await p.locator('#wh-kind').select_option('teams')
              await expect(p.locator('#wh-secret')).to_have_value('TEAMS_WEBHOOK_URL')
              await p.get_by_label(t['sent'], exact=True).check()
              await p.locator('form', has=p.locator('#wh-name')).get_by_role('button', name=t['save'], exact=True).click()
              await expect(p.locator('[data-test-status="untested"]').first).to_be_visible(timeout=30000)
              assert sql("select url||'|'||url_secret||'|'||test_status from public.webhook_channels where name='Architecture channel'") == '|TEAMS_WEBHOOK_URL|untested'
              sql("insert into public.webhook_channels(name,kind,url,url_secret,events) values('Missing secret','teams','','TEAMS_WEBHOOK_URL_MISSING','{request_decided}')")
              await p.reload(wait_until='domcontentloaded')
            row = p.locator('li', has_text='Architecture channel').first
            await row.wait_for(timeout=60000)
            if lang == 'en' and width == 1280:
              await row.get_by_role('button', name=t['test']).click()
              await expect(row.locator('[data-test-status="ok"]')).to_be_visible(timeout=30000)
              miss = p.locator('li', has_text='Missing secret').first
              await miss.get_by_role('button', name=t['test']).click()
              await expect(miss.locator('[data-test-status="failed"]')).to_be_visible(timeout=30000)
            await expect(row.locator('[data-test-status="ok"]')).to_contain_text(t['passed'])
            await p.screenshot(path=str(OUT / f'teams-{lang}-{width}.png'))
            await no_overflow(p, f'integrations {lang} {width}')
            await c.unroute_all(behavior='ignoreErrors'); await c.close()
        await browser.close()
      assert len(received) == 1, f'expected one stub delivery, got {len(received)}'
      card = received[0]['attachments'][0]['content']
      card_text = json.dumps(card, ensure_ascii=False)
      # English-only since B3: the test card carries the English title and no Arabic script.
      assert card['type'] == 'AdaptiveCard' and 'Tech Radar test message' in card_text, card_text[:300]
      assert not re.search('[\u0600-\u06FF]', card_text), 'Arabic text in Teams card'
      assert '@' not in json.dumps(card), 'email-like text in card'
      assert sql("select test_status from public.webhook_channels where name='Missing secret'") == 'failed'
      assert sql("select count(*) from public.team_webhook_queue") == 0, 'nothing queued while Teams switch is off'
      print('batch F browser passed: tracker + My requests + targets + overdue line + Teams setup, English, desktop/phone; one stub test delivery')
    finally:
      srv.shutdown(); srv.server_close(); stub.shutdown()

asyncio.run(main())
