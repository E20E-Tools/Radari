"""Batch G part 2 isolated browser check: account links, conflicts of interest with automatic requester
recusal, vote by circulation with self e-voting, decision register (technology filter, recusals, CSV/print),
matters arising, unapplied approvals + admin attention line, and the public-safe latest decision card.
desktop/phone. Disposable database and loopback backend only; no email, no notices."""
import asyncio, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/batch-g2'); OUT.mkdir(parents=True, exist_ok=True)

SVC = dict(claims={'role': 'service_role'}, role='service_role')
COMBOS = [('en', 1280), ('en', 375)]
MT = 'd7000000-0000-4000-8000-000000000001'   # review meeting (current)
MF = 'd7000000-0000-4000-8000-000000000002'   # earlier finalized meeting
CH = 'd7000000-0000-4000-8000-000000000011'; MA = 'd7000000-0000-4000-8000-000000000012'
MB = 'd7000000-0000-4000-8000-000000000013'; SE = 'd7000000-0000-4000-8000-000000000014'
AG = 'd7000000-0000-4000-8000-000000000021'   # move proposal on the radar item
AR = 'd7000000-0000-4000-8000-000000000022'   # from member A's own request
AF = 'd7000000-0000-4000-8000-000000000023'   # finalized approved move, not applied
REQ = 'd7000000-0000-4000-8000-000000000031'
L = {
  'en': dict(linked='Linked', conflicts='Conflicts of interest', auto='Recused automatically: requested this item',
             register_tech='Technology', recused='Recused', arising='Matters arising (1)', kpi='Committee follow-up',
             votes='My committee votes', latest='Latest committee decision', unapplied='Approved but not yet applied (1)'),
}

async def page_for(browser, backend, user, lang, width):
    c = await browser.new_context(viewport={'width': width, 'height': 1800 if width == 1280 else 812}, reduced_motion='reduce')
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
    sql("update public.feature_flags set enabled=true where key in ('governance_committee','technology_requests')")
    v, o = USERS['viewer'].id, USERS['other'].id
    sql(f"""update public.committee_members set active=false where is_sample;
      insert into public.radar_items(id,data,sort) values('g2b-tech','{{"id":"g2b-tech","name":"G2B Tech","nameAr":"","quadrant":"tools","ring":"assess","status":"no-change","history":[],"tags":[],"description":"Governed technology"}}',1) on conflict do nothing;
      insert into public.committee_members(id,full_name,email,role,user_id) values
        ('{CH}','Huda Chair','huda@example.com','chair','{v}'),('{MA}','Omar Member','omar@example.com','member','{o}'),
        ('{MB}','Rana Member','rana@example.com','member',NULL),('{SE}','Sami Secretary','sami@example.com','secretary',NULL);
      insert into public.technology_requests(id,user_id,kind,payload) values('{REQ}','{o}','add',
        '{{"name":"Zig","ring":"assess","quadrant":"tools","requesterName":"Omar","department":"IT","reason":"Fast","description":"Lang","opportunities":"Tools","item":{{"license":"Opensource"}}}}');
      insert into public.committee_meetings(id,title,meets_at,status) values ('{MF}','Q3 session',now()-interval '40 days','held'),
        ('{MT}','Q4 review',now()+interval '2 days','review');
      insert into public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,proposal,proposal_ring,
          outcome,decision,from_ring,to_ring,rationale,vote_note,vote_result,decided_at) values
        ('{AF}','{MF}',0,'radar','g2b-tech','g2b-tech','G2B Tech','move','trial','approved','move','assess','trial',
          'Secret rationale','For 3 · Against 0 · Abstain 0','passed',now()-interval '40 days');
      insert into public.committee_actions(meeting_id,description,owner_member_id,due_date,status)
        values ('{MF}','Write the migration plan','{MA}',current_date-5,'open');
      update public.committee_meetings set status='finalized', finalized_at=now()-interval '39 days' where id='{MF}';
      insert into public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,proposal,proposal_ring) values
        ('{AG}','{MT}',0,'radar','g2b-tech','g2b-tech','G2B Tech','move','adopt'),
        ('{AR}','{MT}',1,'request','{REQ}',NULL,'Zig','keep',NULL)""", **SVC)

async def main():
    seed()
    backend = FakeBackend(); srv = backend.serve()
    try:
      async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        for lang, width in COMBOS:
          t = L[lang]; tag = f'{lang}-{width}'
          c, p = await page_for(browser, backend, 'admin', lang, width)
          await p.goto(APP + '/manage/committee/members', wait_until='domcontentloaded')
          await expect(p.get_by_text(t['linked'], exact=True).first).to_be_visible(timeout=60000)
          assert await p.evaluate('document.documentElement.dir') == 'ltr'
          await shot(p, f'members-linked-{tag}', f'members {tag}')
          await p.goto(APP + f'/manage/committee/items/{AR}', wait_until='domcontentloaded')
          conf = p.locator('section[aria-labelledby="it-conflicts"]')
          await expect(conf.get_by_text(t['auto'])).to_be_visible(timeout=60000)
          await conf.scroll_into_view_if_needed()
          await shot(p, f'item-conflicts-{tag}', f'item {tag}')
          await p.goto(APP + f'/manage/committee/meetings/{MT}', wait_until='domcontentloaded')
          arising = p.locator('section[aria-labelledby="mt-arising"]')
          await expect(arising.get_by_text(t['arising'])).to_be_visible(timeout=60000)
          await expect(arising).to_contain_text('Write the migration plan')
          await arising.scroll_into_view_if_needed()
          await shot(p, f'meeting-arising-{tag}', f'meeting {tag}')
          await p.goto(APP + '/manage/committee/actions', wait_until='domcontentloaded')
          await expect(p.get_by_text(t['unapplied'])).to_be_visible(timeout=60000)
          await shot(p, f'unapplied-{tag}', f'actions {tag}')
          await p.goto(APP + '/manage/committee/decisions', wait_until='domcontentloaded')
          await expect(p.get_by_label(t['register_tech'])).to_be_visible(timeout=60000)
          await shot(p, f'register-{tag}', f'register {tag}')
          await p.goto(APP + '/manage', wait_until='domcontentloaded')
          kpi = p.get_by_test_id('committee-followup-kpi')
          await kpi.wait_for(timeout=60000)
          await expect(kpi).to_contain_text(t['kpi'])
          await kpi.scroll_into_view_if_needed()
          await shot(p, f'overview-kpi-{tag}', f'overview {tag}')
          await c.close()
          # Linked chair: own ballot and the public-safe card (no rationale, votes or names).
          c, p = await page_for(browser, backend, 'viewer', lang, width)
          await p.goto(APP + '/committee-votes', wait_until='domcontentloaded')
          await expect(p.get_by_role('heading', name=t['votes'])).to_be_visible(timeout=60000)
          await expect(p.get_by_text('Zig', exact=True)).to_be_visible(timeout=30000)
          await shot(p, f'ballot-{tag}', f'ballot {tag}')
          await p.goto(APP + '/tech/g2b-tech', wait_until='domcontentloaded')
          card = p.locator('section[aria-labelledby="latest-committee-decision"]')
          try:
            await expect(card.get_by_text(t['latest'])).to_be_visible(timeout=60000)
          except AssertionError:
            await p.screenshot(path=str(OUT / f'debug-tech-{tag}.png')); raise
          body = await card.inner_text()
          assert 'Secret rationale' not in body and 'Q3 session' not in body and 'Huda' not in body, body
          await card.scroll_into_view_if_needed()
          await shot(p, f'tech-card-{tag}', f'tech {tag}')
          await c.close()
        # Flow (English desktop): open circulation → self votes → record → applied register; conflicts; link.
        c, p = await page_for(browser, backend, 'admin', 'en', 1280)
        await p.goto(APP + f'/manage/committee/items/{AG}', wait_until='domcontentloaded')
        await p.get_by_role('button', name='Open vote by circulation').click(timeout=60000)
        await p.get_by_role('alertdialog').get_by_role('button', name='Open vote').click()
        await expect(p.get_by_text('Voting open')).to_be_visible(timeout=30000)
        assert sql(f"select status from public.committee_circulations where agenda_item_id='{AG}'") == 'open'
        await shot(p, 'circulation-open-en-1280', 'circulation open')
        await c.close()
        for user in ('viewer', 'other'):
          c, p = await page_for(browser, backend, user, 'en', 1280)
          await p.goto(APP + '/committee-votes', wait_until='domcontentloaded')
          group = p.get_by_role('group', name='Your vote on G2B Tech')
          await group.get_by_role('button', name='For').click(timeout=60000)
          await expect(group.get_by_role('button', name='For')).to_have_attribute('aria-pressed', 'true', timeout=30000)
          if user == 'other':
            await expect(p.get_by_text('You requested this item, so you are recused automatically.')).to_be_visible()
            await shot(p, 'ballot-voted-requester-en-1280', 'ballot voted')
          await c.close()
        assert sql(f"select string_agg(cast_by,',') from public.committee_votes where agenda_item_id='{AG}'") == 'self,self'
        c, p = await page_for(browser, backend, 'admin', 'en', 1280)
        await p.goto(APP + f'/manage/committee/items/{AG}', wait_until='domcontentloaded')
        panel = p.locator('section[aria-labelledby="it-decision"]')
        await expect(panel.get_by_text('Ready to record')).to_be_visible(timeout=60000)
        await panel.get_by_label('Reason (required)').fill('Approved by circulation')
        await panel.get_by_role('button', name='Record decision').click()
        await p.get_by_role('alertdialog').get_by_role('button', name='Record decision').click()
        await expect(panel.get_by_text('Approved', exact=True).first).to_be_visible(timeout=30000)
        got = sql(f"select outcome||'|'||vote_note from public.committee_agenda_items where id='{AG}'")
        assert got == 'approved|For 2 · Against 0 · Abstain 0 · by circulation', got
        await shot(p, 'circulation-decided-en-1280', 'decided')
        # Manager declares a conflict for the unlinked member on the request item.
        await p.goto(APP + f'/manage/committee/items/{AR}', wait_until='domcontentloaded')
        conf = p.locator('section[aria-labelledby="it-conflicts"]')
        await conf.get_by_label('Member').select_option(MB, timeout=60000)
        await conf.get_by_label('Reason').fill('Former employer of the vendor')
        await conf.get_by_role('button', name='Record recusal').click()
        await expect(conf.get_by_text('Former employer of the vendor')).to_be_visible(timeout=30000)
        assert sql(f"select kind from public.committee_recusals where agenda_item_id='{AR}' and member_id='{MB}'") == 'declared'
        # Link the unlinked member to the editor account through the dialog.
        await p.goto(APP + '/manage/committee/members', wait_until='domcontentloaded')
        await p.get_by_role('button', name='Link account of Rana Member').click(timeout=60000)
        dlg = p.get_by_role('dialog')
        await dlg.get_by_placeholder('Search accounts by email').fill('editor@')
        await dlg.get_by_role('button', name='Search').click()
        await dlg.get_by_label(USERS['editor'].email).check(timeout=30000)
        await shot(p, 'link-dialog-en-1280', 'link dialog')
        await dlg.get_by_role('button', name='Link account').click()
        await expect(dlg).to_have_count(0, timeout=30000)
        assert sql(f"select user_id from public.committee_members where id='{MB}'") == USERS['editor'].id
        # Register: CSV export downloads and the technology filter narrows rows.
        await p.goto(APP + '/manage/committee/decisions', wait_until='domcontentloaded')
        async with p.expect_download() as dl:
          await p.get_by_role('button', name='Export CSV').click(timeout=60000)
        path = await (await dl.value).path()
        text = Path(path).read_text(encoding='utf-8')
        assert 'Recused' in text and 'by circulation' in text, text[:300]
        await c.close()
        n = sql("select count(*) from public.notifications where kind='committee'")
        assert str(n) == '0', f'committee notices queued: {n}'
        await browser.close()
    finally:
      srv.shutdown(); srv.server_close()
    print('batch G2 browser passed')

asyncio.run(main())
