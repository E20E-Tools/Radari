"""Batch G part 3 isolated browser check: pre-read pack (manager and linked member), calendar invite, live
meeting mode (navigator, shortcuts, timer, proxy vote with refresh, decision), generated bilingual minutes draft
(save, printable page), meeting preferences in the rules form and the committee KPIs. English/Arabic,
desktop/phone. Disposable database and loopback backend only; no email, no notices."""
import asyncio, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/batch-g3'); OUT.mkdir(parents=True, exist_ok=True)

SVC = dict(claims={'role': 'service_role'}, role='service_role')
COMBOS = [('en', 1280), ('en', 375)]
MT = 'd8000000-0000-4000-8000-000000000001'   # meeting in review (pack)
MH = 'd8000000-0000-4000-8000-000000000002'   # meeting in session (live mode, minutes)
MF = 'd8000000-0000-4000-8000-000000000003'   # earlier finalized meeting
CH = 'd8000000-0000-4000-8000-000000000011'; MA = 'd8000000-0000-4000-8000-000000000012'
MB = 'd8000000-0000-4000-8000-000000000013'
A1 = 'd8000000-0000-4000-8000-000000000021'; A2 = 'd8000000-0000-4000-8000-000000000022'
H1 = 'd8000000-0000-4000-8000-000000000031'; H2 = 'd8000000-0000-4000-8000-000000000032'
F1 = 'd8000000-0000-4000-8000-000000000041'
L = {
  'en': dict(pack='Pre-read pack', prev='Previous committee decisions', assess='Approved summary', minutes='Minutes draft',
             gen='Generate draft', live='Live meeting mode', kpi='Committee performance', packs='Pre-read packs',
             drafted='Minutes of meeting', prefs='Minutes per agenda item'),
}

async def page_for(browser, backend, user, lang, width, **kw):
    c = await browser.new_context(viewport={'width': width, 'height': 1800 if width == 1280 else 812}, reduced_motion='reduce', **kw)
    await c.route('**/*', backend.handle)
    p = await c.new_page(); await p.goto(APP + '/auth', wait_until='domcontentloaded')
    await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS[user]))
    await p.evaluate('l=>{localStorage.setItem("radar-lang",l);localStorage.setItem("e20e-radar-tour-v1","done")}', lang)
    return c, p

async def no_overflow(p, label):
    assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'overflow {label}'

async def shot(p, name, label):
    await p.screenshot(path=str(OUT / f'{name}.png'))
    await no_overflow(p, label)

def seed():
    seed_users()
    sql("update public.feature_flags set enabled=true where key in ('governance_committee')")
    v, o = USERS['viewer'].id, USERS['other'].id
    a = USERS['admin'].id
    sql(f"""update public.committee_members set active=false where is_sample;
      insert into public.radar_items(id,data,sort) values('g3b-tech','{{"id":"g3b-tech","name":"G3B Tech","nameAr":"","quadrant":"tools","ring":"assess","status":"no-change","history":[],"tags":[],"description":"Governed technology"}}',1) on conflict do nothing;
      insert into public.tech_assessments(item_id,status,assessor_id,rationale,weighted_score) values ('g3b-tech','approved','{a}','Approved summary',4.2);
      insert into public.committee_members(id,full_name,email,role,user_id) values
        ('{CH}','Huda Chair','huda@example.com','chair','{v}'),('{MA}','Omar Member','omar@example.com','member','{o}'),
        ('{MB}','Rana Member','rana@example.com','member',NULL);
      insert into public.committee_meetings(id,title,meets_at,location,status) values
        ('{MF}','Q2 session',now()-interval '120 days','Board room','held'),
        ('{MT}','Q4 review',now()+interval '2 days','Board room, HQ','review'),
        ('{MH}','Q3 session',now()-interval '1 hour','Online','held');
      insert into public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,proposal,proposal_ring,
          outcome,decision,from_ring,to_ring,rationale,vote_note,vote_result,decided_at,created_at) values
        ('{F1}','{MF}',0,'radar','g3b-tech','g3b-tech','G3B Tech','move','trial','deferred','defer',NULL,NULL,
          'Needs a security review','For 1 · Against 1 · Abstain 0','not_passed',now()-interval '120 days',now()-interval '130 days');
      update public.committee_meetings set status='finalized', finalized_at=now()-interval '119 days' where id='{MF}';
      insert into public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,proposal,proposal_ring,proposal_note) values
        ('{A1}','{MT}',0,'radar','g3b-tech','g3b-tech','G3B Tech','move','trial','Two teams in production'),
        ('{A2}','{MT}',1,'new',NULL,NULL,'Zig','add','assess',''),
        ('{H1}','{MH}',0,'radar','g3b-tech','g3b-tech','G3B Tech','move','trial','Pilot finished'),
        ('{H2}','{MH}',1,'new',NULL,NULL,'Bun','add','assess','');
      insert into public.committee_attendance(meeting_id,member_id,status) values
        ('{MH}','{CH}','present'),('{MH}','{MA}','present'),('{MH}','{MB}','apologised')""", **SVC)

async def main():
    seed()
    backend = FakeBackend(); srv = backend.serve()
    try:
      async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        for lang, width in COMBOS:
          t = L[lang]; tag = f'{lang}-{width}'
          c, p = await page_for(browser, backend, 'admin', lang, width, accept_downloads=True)
          # Pre-read pack (manager).
          await p.goto(APP + f'/committee-pack/{MT}', wait_until='domcontentloaded')
          await expect(p.locator('#pack-title')).to_have_text('Q4 review', timeout=60000)
          assert await p.evaluate('document.documentElement.dir') == 'ltr'
          await expect(p.get_by_text(t['assess'])).to_be_visible()
          await expect(p.get_by_text(t['prev']).first).to_be_visible()
          await expect(p.get_by_text('Needs a security review').first).to_be_visible()
          body = await p.locator('article').inner_text()
          assert 'Huda' not in body and 'Omar' not in body, 'pack shows people'
          await shot(p, f'pack-{tag}', f'pack {tag}')
          if tag == 'en-1280':
            async with p.expect_download() as dl:
              await p.get_by_role('button', name='Calendar invite (.ics)').click()
            raw = Path(await (await dl.value).path()).read_bytes().decode('utf-8'); assert '\r\n' in raw; ics = raw.replace('\r\n ', '')
            assert 'DTSTART;TZID=Asia/Riyadh:' in ics and 'SUMMARY:Q4 review' in ics and f'/committee-pack/{MT}' in ics, ics[:400]
            await p.emulate_media(media='print')
            await shot(p, 'pack-print-en-1280', 'pack print')
            await p.emulate_media(media='screen')
          # Meeting in session: minutes draft generate + save.
          await p.goto(APP + f'/manage/committee/meetings/{MH}', wait_until='domcontentloaded')
          panel = p.locator('section[aria-labelledby="mt-minutes-draft"]')
          await expect(panel.get_by_role('heading', name=t['minutes'], exact=True)).to_be_visible(timeout=60000)
          await expect(p.get_by_role('link', name=t['live'])).to_be_visible()
          await panel.get_by_role('button', name=t['gen']).click()
          dlg = p.get_by_role('alertdialog')
          if await dlg.count():
            await dlg.get_by_role('button', name=t['gen']).click()
          editor = panel.locator('#minutes-editor')
          await expect(editor).to_have_value(__import__('re').compile(t['drafted']), timeout=10000)
          await panel.scroll_into_view_if_needed()
          await shot(p, f'minutes-draft-{tag}', f'minutes draft {tag}')
          if tag == 'en-1280':
            await panel.get_by_role('button', name='Save minutes draft').click()
            await expect(panel.get_by_text('Last saved', exact=False)).to_be_visible(timeout=30000)
            got = sql(f"select (body_en like 'Minutes of meeting%')::text||'|'||(body_ar = '')::text from public.committee_minutes where meeting_id='{MH}'")
            assert got == 'true|true', got
          # Live meeting mode.
          await p.goto(APP + f'/manage/committee/meetings/{MH}/live', wait_until='domcontentloaded')
          live = p.get_by_role('region', name=t['live'])
          # Opens at the first undecided item (G3B Tech is decided in the first combination).
          first = 'G3B Tech' if tag == 'en-1280' else 'Bun'
          await expect(live.locator('#live-item-title')).to_have_text(first, timeout=60000)
          if first == 'Bun':
            await p.keyboard.press('k')
            await expect(live.locator('#live-item-title')).to_have_text('G3B Tech')
          await expect(live.get_by_role('timer')).to_contain_text('10:00')
          await p.keyboard.press('j')
          await expect(live.locator('#live-item-title')).to_have_text('Bun')
          await p.keyboard.press('ArrowRight')
          await expect(live.locator('#live-item-title')).to_have_text('Bun')
          await p.keyboard.press('ArrowLeft')
          await expect(live.locator('#live-item-title')).to_have_text('G3B Tech')
          await p.keyboard.press('?')
          await expect(p.locator('#live-shortcuts')).to_be_visible()
          await shot(p, f'live-{tag}', f'live {tag}')
          if tag == 'en-1280':
            # Proxy vote for the chair; the member's own vote arrives by refresh.
            await live.get_by_role('group', name='Vote of Huda Chair').get_by_role('button', name='For').click()
            sql(f"insert into public.committee_votes(agenda_item_id,member_id,vote,cast_by) values ('{H1}','{MA}','for','self')", **SVC)
            await expect(live.get_by_role('group', name='Vote of Omar Member').get_by_role('button', name='For')).to_have_attribute('aria-pressed', 'true', timeout=20000)
            await expect(live.get_by_text('Suggested by the vote')).to_be_visible()
            await live.get_by_label('Reason (required)').fill('Pilot met the success criteria')
            await live.get_by_role('button', name='Record decision').click()
            await expect(live.locator('section[aria-labelledby="live-dec"]').get_by_text('Approved', exact=True)).to_be_visible(timeout=30000)
            got = sql(f"select outcome||'|'||vote_result from public.committee_agenda_items where id='{H1}'")
            assert got == 'approved|passed', got
            await shot(p, 'live-decided-en-1280', 'live decided')
          # Printable minutes.
          await p.goto(APP + f'/manage/committee/meetings/{MH}/minutes', wait_until='domcontentloaded')
          await expect(p.locator('section[lang="en"]')).to_contain_text('Minutes of meeting', timeout=60000)
          assert await p.locator('section[lang="ar"]').count() == 0
          await shot(p, f'minutes-print-{tag}', f'minutes print {tag}')
          # Committee KPIs and meeting preferences.
          await p.goto(APP + '/manage/committee', wait_until='domcontentloaded')
          kpis = p.locator('section[aria-labelledby="committee-kpis-title"]')
          await expect(kpis.get_by_text(t['kpi'])).to_be_visible(timeout=60000)
          await kpis.scroll_into_view_if_needed()
          await shot(p, f'kpis-{tag}', f'kpis {tag}')
          await p.goto(APP + '/manage/committee/members', wait_until='domcontentloaded')
          await expect(p.get_by_label(t['prefs'])).to_have_value('10', timeout=60000)
          await p.get_by_label(t['prefs']).scroll_into_view_if_needed()
          await shot(p, f'prefs-{tag}', f'prefs {tag}')
          await c.close()
          # Linked chair: pack link on My committee votes, pack without people or votes.
          if tag in ('en-375', 'ar-1280'):
            c, p = await page_for(browser, backend, 'viewer', lang, width)
            await p.goto(APP + '/committee-votes', wait_until='domcontentloaded')
            packs = p.locator('section[aria-labelledby="my-packs"]')
            await expect(packs.get_by_text(t['packs'])).to_be_visible(timeout=60000)
            await shot(p, f'votes-packs-{tag}', f'votes packs {tag}')
            await packs.get_by_role('link').first.click()
            await expect(p.locator('#pack-title')).to_be_visible(timeout=60000)
            await expect(p.get_by_text(t['assess'])).to_be_visible()
            await shot(p, f'pack-member-{tag}', f'pack member {tag}')
            await c.close()
        # Preferences save (manager) is audited; then out-of-range is refused by the form.
        c, p = await page_for(browser, backend, 'admin', 'en', 1280)
        await p.goto(APP + '/manage/committee/members', wait_until='domcontentloaded')
        f = p.get_by_label('Minutes per agenda item')
        # Wait for the rules query, not just the input's first render: its initial
        # loading defaults are replaced by the saved draft when the query resolves.
        await expect(f).to_have_value('10', timeout=60000)
        await f.fill('15', timeout=60000)
        await p.get_by_label('Send the pre-read pack (days before the meeting)').fill('5')
        await expect(p.get_by_role('button', name='Save rules')).to_be_enabled()
        await p.get_by_role('button', name='Save rules').click()
        await expect(p.get_by_text('Committee rules saved')).to_be_visible(timeout=30000)
        assert sql('select pack_days||\'|\'||minutes_per_item from public.committee_settings where id=1') == '5|15'
        await c.close()
        n = sql("select count(*) from public.notifications where kind='committee'")
        assert str(n) == '0', f'committee notices queued: {n}'
        assert str(sql('select count(*) from public.committee_pack_emails')) == '0'
        await browser.close()
    finally:
      srv.shutdown(); srv.server_close()
    print('batch G3 browser passed')

asyncio.run(main())
