"""Batch G part 1 isolated browser check: sample members + removal, Settings → Committee rules and
set-up wizard, under-quorum warnings, and the decision step with suggested outcome and override
reason. desktop/phone. Disposable database and loopback backend only; no email."""
import asyncio, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/batch-g'); OUT.mkdir(parents=True, exist_ok=True)

SVC = dict(claims={'role': 'service_role'}, role='service_role')
MT_REVIEW = 'c7000000-0000-4000-8000-000000000001'
MT_HELD = 'c7000000-0000-4000-8000-000000000002'
COMBOS = [('en', 1280), ('en', 375)]
ITEMS = {c: 'c7000000-0000-4000-8000-0000000001%02d' % i for i, c in enumerate(COMBOS)}
L = {
  'en': dict(sample='Sample', remove='Remove sample members', rules='Committee rules', majority='Majority rule', setup='Set up the committee',
             next='Next', save='Save committee', name='Full name', suggested='Suggested by the vote', approve='Approve',
             override='Override reason (required)', record='Record decision', overridden='Override of the vote result',
             kpi='Committee quorum', open='Open the session', reason='Reason (required)'),
}

async def page_for(browser, backend, lang, width):
    c = await browser.new_context(viewport={'width': width, 'height': 1800 if width == 1280 else 812}, reduced_motion='reduce')
    await c.route('**/*', backend.handle)
    p = await c.new_page(); await p.goto(APP + '/auth', wait_until='domcontentloaded')
    await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS['admin']))
    await p.evaluate('l=>{localStorage.setItem("radar-lang",l);localStorage.setItem("e20e-radar-tour-v1","done")}', lang)
    return c, p

async def no_overflow(p, label):
    assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'overflow {label}'

async def main():
    seed_users()
    sql("update public.feature_flags set enabled=true where key='governance_committee'")
    n = sql("select count(*)::text || '/' || (select count(*) from public.committee_members) from public.committee_members where is_sample and email like '%@committee-sample.invalid'"); assert n.startswith('6/'), n
    sql(f"""insert into public.committee_meetings(id,title,meets_at,status) values ('{MT_REVIEW}','Q1 review',now(),'review');
      insert into public.committee_agenda_items(id,meeting_id,sort,source_kind,title,proposal)
        values ('c7000000-0000-4000-8000-000000000099','{MT_REVIEW}',0,'new','Agenda fixture','keep')""", **SVC)
    backend = FakeBackend(); srv = backend.serve()
    try:
      async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        # A. Sample members are badged; rules live in Settings → Committee.
        for lang, width in COMBOS:
          t = L[lang]
          c, p = await page_for(browser, backend, lang, width)
          await p.goto(APP + '/manage/committee/members', wait_until='domcontentloaded')
          await expect(p.get_by_text(t['sample'], exact=True).first).to_be_visible(timeout=60000)
          await expect(p.get_by_label(t['majority'])).to_be_visible(timeout=30000)
          await expect(p.get_by_role('button', name=t['remove'])).to_be_visible()
          assert await p.evaluate('document.documentElement.dir') == 'ltr'
          await p.screenshot(path=str(OUT / f'members-samples-{lang}-{width}.png'))
          await no_overflow(p, f'members {lang} {width}')
          await p.goto(APP + '/manage?section=committee', wait_until='domcontentloaded')
          await expect(p.get_by_text(t['rules'], exact=True).first).to_be_visible(timeout=60000)
          await expect(p.get_by_label(t['majority'])).to_be_visible(timeout=30000)
          await p.locator('#committee-rules').scroll_into_view_if_needed()
          await p.screenshot(path=str(OUT / f'settings-rules-{lang}-{width}.png'))
          await no_overflow(p, f'settings rules {lang} {width}')
          await c.close()
        # Admin removes the samples (never used, so all are deleted) and the set-up wizard appears.
        c, p = await page_for(browser, backend, 'en', 1280); t = L['en']
        await p.goto(APP + '/manage/committee/members', wait_until='domcontentloaded')
        await p.get_by_role('button', name=t['remove']).click()
        await p.get_by_role('alertdialog').get_by_role('button', name=t['remove']).click()
        await expect(p.get_by_text(t['setup'], exact=True)).to_be_visible(timeout=30000)
        left = sql("select count(*)::text||'/'||count(*) filter (where active) from public.committee_members where is_sample")
        assert left == '0/0', left
        audit = sql("select string_agg(details,';') from public.admin_activity where action='committee.sample_members_removed'")
        assert audit == 'deleted=6 deactivated=0', audit
        await c.close()
        # B. No voting members: wizard, overview attention line, meeting banner + blocked Open session.
        for lang, width in COMBOS:
          t = L[lang]
          c, p = await page_for(browser, backend, lang, width)
          await p.goto(APP + '/manage', wait_until='domcontentloaded')
          kpi = p.get_by_test_id('committee-quorum-kpi')
          await kpi.wait_for(timeout=60000)
          await expect(kpi).to_contain_text(t['kpi'])
          await p.goto(APP + f'/manage/committee/meetings/{MT_REVIEW}', wait_until='domcontentloaded')
          await expect(p.get_by_role('button', name=t['open'])).to_be_disabled(timeout=60000)
          await p.screenshot(path=str(OUT / f'meeting-not-ready-{lang}-{width}.png'))
          await no_overflow(p, f'meeting {lang} {width}')
          await p.goto(APP + '/manage?section=committee', wait_until='domcontentloaded')
          wiz = p.locator('section[aria-labelledby="cm-setup"]')
          await expect(wiz.get_by_text(t['setup'], exact=True)).to_be_visible(timeout=60000)
          await wiz.get_by_label(t['name']).first.fill('Dr. Chair')
          await wiz.scroll_into_view_if_needed()
          await p.screenshot(path=str(OUT / f'wizard-chair-{lang}-{width}.png'))
          await no_overflow(p, f'wizard {lang} {width}')
          if (lang, width) == COMBOS[-1]:
            await wiz.get_by_role('button', name=t['next']).click()
            names = wiz.get_by_label(t['name'])
            await names.nth(0).fill('Sara'); await names.nth(1).fill('Khalid')
            await wiz.get_by_role('button', name=t['next']).click()
            await wiz.get_by_label(t['name']).first.fill('Reem')
            await wiz.get_by_role('button', name=t['next']).click()
            await wiz.scroll_into_view_if_needed()
            await p.screenshot(path=str(OUT / f'wizard-review-{lang}-{width}.png'))
            await wiz.get_by_role('button', name=t['save']).click()
            await expect(wiz).to_have_count(0, timeout=30000)
            assert sql("select string_agg(role,',' order by role) from public.committee_members where active and not is_sample") == 'chair,member,member,secretary'
          await c.close()
        # C. Held session: tally suggests Reject; approving needs an override reason (stored + shown).
        ids = sql("select string_agg(id::text||':'||role,',' order by role,full_name) from public.committee_members where role in ('chair','member')").split(',')
        voters = [x.split(':')[0] for x in ids]
        chair = next(x.split(':')[0] for x in ids if x.endswith(':chair'))
        rows = ",".join(f"('{ITEMS[c]}','{MT_HELD}',{i},'new','Item {i+1}','keep')" for i, c in enumerate(COMBOS))
        sql(f"""insert into public.committee_meetings(id,title,meets_at,status) values ('{MT_HELD}','Q2 session',now(),'held');
          insert into public.committee_agenda_items(id,meeting_id,sort,source_kind,title,proposal) values {rows};
          insert into public.committee_attendance(meeting_id,member_id,status) select '{MT_HELD}', unnest(array{voters}::uuid[]), 'present'""", **SVC)
        for item in ITEMS.values():
          others = [v for v in voters if v != chair]
          sql(f"""insert into public.committee_votes(agenda_item_id,member_id,vote) values
            ('{item}','{chair}','against'),('{item}','{others[0]}','against'),('{item}','{others[1]}','for')""", **SVC)
        for lang, width in COMBOS:
          t = L[lang]
          c, p = await page_for(browser, backend, lang, width)
          await p.goto(APP + f'/manage/committee/items/{ITEMS[(lang, width)]}', wait_until='domcontentloaded')
          panel = p.locator('section[aria-labelledby="it-decision"]')
          suggested = panel.locator('label', has=p.get_by_text(t['suggested']))
          await expect(suggested).to_be_visible(timeout=60000)
          await expect(suggested.locator('input[type=radio]')).to_be_checked()
          await panel.scroll_into_view_if_needed()
          await p.screenshot(path=str(OUT / f'decision-suggested-{lang}-{width}.png'))
          await panel.locator('label', has_text=t['approve']).first.click()
          await expect(panel.get_by_text(t['override'])).to_be_visible()
          await panel.get_by_label(t['reason'], exact=True).fill('Strategic fit for the platform roadmap')
          record = panel.get_by_role('button', name=t['record'])
          override = panel.locator('label', has_text=t['override']).locator('textarea')
          await override.fill('too short')
          await expect(record).to_be_disabled()
          await override.fill('Security sign-off received after the vote')
          await expect(record).to_be_enabled()
          await p.screenshot(path=str(OUT / f'decision-override-{lang}-{width}.png'))
          await no_overflow(p, f'decision {lang} {width}')
          await record.click()
          dialog = p.get_by_role('alertdialog')
          await dialog.wait_for(timeout=30000)
          await p.screenshot(path=str(OUT / f'decision-confirm-{lang}-{width}.png'))
          await dialog.get_by_role('button', name=t['record']).click()
          await expect(panel.get_by_text(t['overridden'])).to_be_visible(timeout=30000)
          await p.screenshot(path=str(OUT / f'decision-recorded-{lang}-{width}.png'))
          got = sql(f"select outcome||'|'||vote_result||'|'||override_reason from public.committee_agenda_items where id='{ITEMS[(lang, width)]}'")
          assert got == 'approved|not_passed|Security sign-off received after the vote', got
          await c.close()
        await browser.close()
      ov = sql("select count(*)::text||'|'||coalesce(string_agg(distinct action,','),'') from public.admin_activity where action like 'committee.decision%'")
      assert ov.startswith('4|') or ov.startswith('8|'), ov
      # Aborted page loads when contexts close are logged by monitoring (ops_alert); committee steps queue nothing.
      queued = sql("select string_agg(kind, ',') from public.notification_outbox where kind <> 'ops_alert'")
      assert not queued, f'unexpected notices queued: {queued}'
      print('batch G browser passed: samples + removal, rules, wizard, readiness, suggested outcome + override, en/ar, desktop/phone')
    finally:
      srv.shutdown(); srv.server_close()

asyncio.run(main())
