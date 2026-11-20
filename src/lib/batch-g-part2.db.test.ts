// Batch G part 2 rehearsal: conflicts of interest + automatic requester recusal, member account links,
// self e-voting, votes by circulation, public-safe latest decision, follow-up reminders and the
// committee notice hold. Disposable local Postgres only; every case rolls back.
import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";
import { installBatchG, psql } from "../../scripts/batch-g-install";
if (!isIsolatedDb()) throw new Error("disposable_database_required");

const sql = (body: string) => psql(body);
beforeAll(() => installBatchG());

const A = "a7000000-0000-4000-8000-000000000001"; // admin (radar editor)
const M = "a7000000-0000-4000-8000-000000000002"; // committee manager (viewer role)
const V = "a7000000-0000-4000-8000-000000000003"; // viewer, not linked
const U1 = "a7000000-0000-4000-8000-000000000011"; // linked to chair
const U2 = "a7000000-0000-4000-8000-000000000012"; // linked to member one (also the requester)
const U3 = "a7000000-0000-4000-8000-000000000013"; // linked to member two
const U4 = "a7000000-0000-4000-8000-000000000014"; // linked to the secretary
const UX = "a7000000-0000-4000-8000-000000000015"; // account on a reserved .invalid address
const MT = "b7000000-0000-4000-8000-000000000001";
const CH = "b7000000-0000-4000-8000-000000000011";
const M1 = "b7000000-0000-4000-8000-000000000012";
const M2 = "b7000000-0000-4000-8000-000000000013";
const M3 = "b7000000-0000-4000-8000-000000000014";
const SE = "b7000000-0000-4000-8000-000000000016";
const AG = "b7000000-0000-4000-8000-000000000021"; // radar item move proposal
const AR = "b7000000-0000-4000-8000-000000000022"; // agenda item from U2's request
const R = "c7000000-0000-4000-8000-000000000001";
const SAMPLE = `(SELECT id FROM public.committee_members WHERE is_sample AND role='chair')`;

const base = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@example.com'),('${M}','manager@example.com'),('${V}','viewer@example.com'),
    ('${U1}','u1@example.com'),('${U2}','u2@example.com'),('${U3}','u3@example.com'),('${U4}','u4@example.com'),('${UX}','ux@test.invalid');
  UPDATE public.user_roles SET role='admin' WHERE user_id='${A}';
  UPDATE public.user_roles SET role='viewer' WHERE user_id IN ('${M}','${V}','${U1}','${U2}','${U3}','${U4}','${UX}');
  INSERT INTO public.committee_managers(user_id) VALUES ('${M}');
  INSERT INTO public.radar_config(key,value) VALUES('categories','[{"id":"tools","name":"Tools"}]') ON CONFLICT(key) DO UPDATE SET value=excluded.value;
  INSERT INTO public.radar_items(id,data,sort) VALUES('g2-tech','{"name":"G2 Tech","ring":"assess","quadrant":"tools"}',1);
  ALTER TABLE public.committee_members DISABLE TRIGGER committee_members_feature_write;
  UPDATE public.committee_members SET active=false WHERE is_sample;
  INSERT INTO public.committee_members(id,full_name,email,role,user_id) VALUES
    ('${CH}','Chair','chair@example.com','chair','${U1}'),('${M1}','One','one@example.com','member','${U2}'),
    ('${M2}','Two','two@example.com','member','${U3}'),('${M3}','Three','three@example.com','member',NULL),
    ('${SE}','Sec','sec@example.com','secretary','${U4}');
  INSERT INTO public.technology_requests(id,user_id,kind,payload) VALUES('${R}','${U2}','add',
    '{"name":"Zig","ring":"assess","quadrant":"tools","requesterName":"One","department":"IT","reason":"Fast","description":"Lang","opportunities":"Tools","item":{"license":"Opensource"}}');
  INSERT INTO public.committee_meetings(id,title,meets_at,status) VALUES ('${MT}','G2 review',now(),'review');
  INSERT INTO public.committee_attendance(meeting_id,member_id,status)
    SELECT '${MT}', id, 'invited' FROM public.committee_members WHERE id IN ('${CH}','${M1}','${M2}','${M3}','${SE}');
  INSERT INTO public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,proposal,proposal_ring) VALUES
    ('${AG}','${MT}',0,'radar','g2-tech','g2-tech','G2 Tech','move','trial'),
    ('${AR}','${MT}',1,'request','${R}',NULL,'Zig','keep',NULL);`;
const as = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
const reset = `RESET ROLE;`;
const present = (ids: string[]) =>
  `${as(M)} ` +
  ids.map((id) => `SELECT public.committee_attendance_mark('${MT}','${id}','present');`).join(" ");
const held = `${as(M)} SELECT public.committee_meeting_advance('${MT}','held');`;
const self = (u: string, item: string, v: string | null) =>
  `${as(u)} SELECT public.committee_vote_cast_self('${item}',${v === null ? "NULL" : `'${v}'`});`;
const release = `${reset} UPDATE public.committee_settings SET notices_released=true;`;
const run = async (body: string) => sql(`BEGIN; ${base} ${body} ROLLBACK;`);

test("grants: new internal helpers are service-only; client functions need a signed-in account", async () => {
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('committee_my_member','committee_member_is_requester',
      'committee_notify','committee_recusal_can_manage','committee_reminder_run')`),
  ).toBe("t");
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND has_function_privilege('authenticated',p.oid,'EXECUTE'))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('committee_recusal_declare','committee_recusal_withdraw',
      'committee_item_recusals','committee_member_link','committee_vote_cast_self','committee_circulation_open',
      'committee_circulation_cancel','committee_circulation_state','committee_my_ballot','committee_public_decision')`),
  ).toBe("t");
  expect(
    await sql(`SELECT has_table_privilege('anon','public.committee_recusals','SELECT')::text||has_table_privilege('anon','public.committee_circulations','SELECT')::text
      ||has_table_privilege('authenticated','public.committee_recusals','INSERT')::text`),
  ).toBe("falsefalsefalse");
  // Same rule as the 0105 regression: no TRUNCATE/TRIGGER/REFERENCES or anon writes on the new tables.
  expect(
    await sql(`SELECT count(*) FROM unnest(ARRAY['public.committee_recusals','public.committee_circulations']) t,
      unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['TRUNCATE','TRIGGER','REFERENCES','INSERT','UPDATE','DELETE']) p
      WHERE has_table_privilege(r, t, p)`),
  ).toBe("0");
});

test("migration: samples unlinked (enforced), notices held, votes default to proxy", async () => {
  expect(
    await sql(`SELECT count(*) FILTER (WHERE user_id IS NOT NULL)||'/'||(SELECT notices_released FROM public.committee_settings WHERE id=1)
      FROM public.committee_members WHERE is_sample`),
  ).toBe("0/false");
  await expect(
    sql(`BEGIN; ALTER TABLE public.committee_members DISABLE TRIGGER committee_members_feature_write;
      UPDATE public.committee_members SET user_id=gen_random_uuid() WHERE is_sample; ROLLBACK;`),
  ).rejects.toThrow("committee_members_sample_unlinked");
  expect(
    await sql(
      `SELECT column_default FROM information_schema.columns WHERE table_name='committee_votes' AND column_name='cast_by'`,
    ),
  ).toContain("proxy");
});

test("linking accounts: administrators only, never samples, one member per account, audited", async () => {
  await expect(
    run(`${as(M)} SELECT public.committee_member_link('${M3}','${V}');`),
  ).rejects.toThrow("not_authorized");
  await expect(
    run(`${as(A)} SELECT public.committee_member_link(${SAMPLE},'${V}');`),
  ).rejects.toThrow("sample_cannot_link");
  await expect(
    run(`${as(A)} SELECT public.committee_member_link('${M3}','${U1}');`),
  ).rejects.toThrow("user_already_linked");
  await expect(
    run(
      `${as(A)} SELECT public.committee_member_link('${M3}','a7000000-0000-4000-8000-0000000000ff');`,
    ),
  ).rejects.toThrow("invalid_user");
  expect(
    await run(`${as(A)} SELECT public.committee_member_link('${M3}','${V}'); SELECT public.committee_member_link('${CH}',NULL);
      ${reset} SELECT (SELECT user_id FROM public.committee_members WHERE id='${M3}')||'|'||coalesce((SELECT user_id::text FROM public.committee_members WHERE id='${CH}'),'-')
        ||'|'||(SELECT count(*) FROM public.admin_activity WHERE action='committee.member_linked');`),
  ).toBe(`${V}|-|2`);
});

test("conflicts: member self, linked secretary or manager declare; others denied; vote removed; quorum and tally exclude", async () => {
  await expect(
    run(`${as(V)} SELECT public.committee_recusal_declare('${AG}','${M2}','Vendor relationship');`),
  ).rejects.toThrow("not_authorized");
  await expect(
    run(`${as(U3)} SELECT public.committee_recusal_declare('${AG}','${M3}','Not my conflict');`),
  ).rejects.toThrow("not_authorized");
  await expect(
    run(`${as(U3)} SELECT public.committee_recusal_declare('${AG}','${M2}','no');`),
  ).rejects.toThrow("recusal_reason_length");
  expect(
    await run(`${as(U3)} SELECT public.committee_recusal_declare('${AG}','${M2}','Former employer of the vendor');
      ${as(U4)} SELECT public.committee_recusal_declare('${AG}','${M3}','Declared by the secretary');
      ${reset} SELECT public.committee_voting_count('${AG}')||'/'||public.committee_voting_count(NULL)
        ||'|'||(SELECT count(*) FROM public.admin_activity WHERE action='committee.recusal_declared');`),
  ).toBe("2/4|2");
  // A recused member's existing vote is removed and they cannot vote again on that item.
  await expect(
    run(`${held} ${present([CH, M1, M2])} SELECT public.committee_vote_set('${AG}','${M2}','for');
      ${as(M)} SELECT public.committee_recusal_declare('${AG}','${M2}','Late declaration');
      ${reset} DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.committee_votes WHERE member_id='${M2}') THEN RAISE EXCEPTION 'vote_kept'; END IF; END $$;
      ${as(M)} SELECT public.committee_vote_set('${AG}','${M2}','for');`),
  ).rejects.toThrow("member_recused");
  expect(
    await run(`${as(M)} SELECT public.committee_recusal_declare('${AG}','${M2}','Former employer');
      SELECT public.committee_recusal_withdraw('${AG}','${M2}'); ${reset}
      SELECT public.committee_member_recused('${AG}','${M2}')::text||(SELECT count(*) FROM public.admin_activity WHERE action='committee.recusal_withdrawn');`),
  ).toBe("false1");
});

test("requester recusal: automatic, cannot be withdrawn or self-voted, frozen with the decision", async () => {
  expect(
    await run(
      `${reset} SELECT public.committee_member_recused('${AR}','${M1}')||'/'||public.committee_member_recused('${AG}','${M1}')`,
    ),
  ).toBe("true/false");
  await expect(
    run(`${as(U2)} SELECT public.committee_recusal_withdraw('${AR}','${M1}');`),
  ).rejects.toThrow("requester_recusal");
  await expect(run(`${held} ${present([CH, M1, M2])} ${self(U2, AR, "for")}`)).rejects.toThrow(
    "member_recused",
  );
  expect(
    await run(`${held} ${present([CH, M1, M2, M3])} ${self(U1, AR, "for")} ${self(U3, AR, "for")}
      ${as(M)} SELECT public.committee_item_record_decision('${AR}','approved','Keep it',NULL);
      ${reset} SELECT kind||'/'||(SELECT vote_note FROM public.committee_agenda_items WHERE id='${AR}')
        FROM public.committee_recusals WHERE agenda_item_id='${AR}' AND member_id='${M1}';`),
  ).toBe("requester/For 2 · Against 0 · Abstain 0");
});

test("self e-voting: own vote only, present, marked self; proxy cannot overwrite it", async () => {
  await expect(run(`${held} ${self(V, AG, "for")}`)).rejects.toThrow("not_linked_member");
  await expect(run(`${held} ${self(U4, AG, "for")}`)).rejects.toThrow("not_a_voting_member");
  await expect(run(`${held} ${self(U1, AG, "for")}`)).rejects.toThrow("member_not_present");
  await expect(run(`${self(U1, AG, "for")}`)).rejects.toThrow("voting_closed");
  await expect(
    run(
      `${held} ${present([CH, M1])} ${self(U1, AG, "for")} ${as(M)} SELECT public.committee_vote_set('${AG}','${CH}','against');`,
    ),
  ).rejects.toThrow("self_vote_locked");
  expect(
    await run(`${held} ${present([CH, M1])} ${self(U1, AG, "for")} ${as(M)} SELECT public.committee_vote_set('${AG}','${M1}','against');
      ${reset} SELECT string_agg(member_id::text||':'||vote||':'||cast_by, ',' ORDER BY cast_by) FROM public.committee_votes WHERE agenda_item_id='${AG}';`),
  ).toBe(`${M1}:against:proxy,${CH}:for:self`);
});

test("circulation: rules for opening, votes from own accounts, quorum = votes cast, outcome after all voted or deadline", async () => {
  await expect(
    run(`${as(M)} SELECT public.committee_circulation_open('${AG}',15);`),
  ).rejects.toThrow("invalid_deadline");
  await expect(
    run(`${as(V)} SELECT public.committee_circulation_open('${AG}',3);`),
  ).rejects.toThrow();
  await expect(
    run(`${held} ${as(M)} SELECT public.committee_circulation_open('${AG}',3);`),
  ).rejects.toThrow("circulation_meeting_stage");
  await expect(
    run(
      `${reset} UPDATE public.committee_agenda_items SET proposal=NULL, proposal_ring=NULL WHERE id='${AG}'; ${as(M)} SELECT public.committee_circulation_open('${AG}',3);`,
    ),
  ).rejects.toThrow("proposal_required");
  const opened = `${as(M)} SELECT public.committee_circulation_open('${AG}',3);`;
  await expect(run(`${opened} ${held}`)).rejects.toThrow("circulation_open");
  await expect(
    run(`${opened} ${as(M)} SELECT public.committee_circulation_open('${AG}',3);`),
  ).rejects.toThrow("circulation_open");
  // Two of four voting members (quorum 3) and not everyone linked has voted: still open.
  await expect(
    run(
      `${opened} ${self(U1, AG, "for")} ${self(U2, AG, "for")} ${as(M)} SELECT public.committee_item_record_decision('${AG}','approved','By circulation',NULL);`,
    ),
  ).rejects.toThrow("circulation_still_open");
  // All linked members voted (3 of 4, quorum 3): decision recorded, circulation closed, tally marked.
  expect(
    await run(`${opened} ${self(U1, AG, "for")} ${self(U2, AG, "against")} ${self(U3, AG, "for")}
      ${as(M)} SELECT public.committee_item_record_decision('${AG}','approved','By circulation',NULL)->>'result';
      ${reset} SELECT (SELECT status FROM public.committee_circulations WHERE agenda_item_id='${AG}')||'|'||vote_note||'|'||outcome
        ||'|'||(SELECT count(*) FROM public.admin_activity WHERE action='committee.circulation_decided') FROM public.committee_agenda_items WHERE id='${AG}';`),
  ).toBe("decided|For 2 · Against 1 · Abstain 0 · by circulation|approved|1");
  // After the deadline with too few votes cast: quorum not met. Deadline passed: no more votes.
  await expect(
    run(`${opened} ${self(U1, AG, "for")} ${reset} UPDATE public.committee_circulations SET opened_at=now()-interval '5 days', deadline=now()-interval '1 minute';
      ${as(M)} SELECT public.committee_item_record_decision('${AG}','approved','By circulation',NULL);`),
  ).rejects.toThrow("quorum_not_met");
  await expect(
    run(
      `${opened} ${reset} UPDATE public.committee_circulations SET opened_at=now()-interval '5 days', deadline=now()-interval '1 minute'; ${self(U1, AG, "for")}`,
    ),
  ).rejects.toThrow("voting_closed");
  // Majority/override rules are the same: approving a rejected vote needs an override reason.
  await expect(
    run(`${opened} ${self(U1, AG, "against")} ${self(U2, AG, "against")} ${self(U3, AG, "for")}
      ${as(M)} SELECT public.committee_item_record_decision('${AG}','approved','By circulation',NULL);`),
  ).rejects.toThrow("override_required");
  // Cancelling discards the circulation's votes.
  expect(
    await run(`${opened} ${self(U1, AG, "for")} ${as(M)} SELECT public.committee_circulation_cancel('${AG}');
      ${reset} SELECT (SELECT status FROM public.committee_circulations WHERE agenda_item_id='${AG}')||'/'||(SELECT count(*) FROM public.committee_votes WHERE agenda_item_id='${AG}');`),
  ).toBe("cancelled/0");
});

test("a circulation decision can be applied while its meeting is still at Review", async () => {
  expect(
    await run(`${as(M)} SELECT public.committee_circulation_open('${AG}',3); ${self(U1, AG, "for")} ${self(U2, AG, "for")} ${self(U3, AG, "for")}
      ${as(M)} SELECT public.committee_item_record_decision('${AG}','approved','By circulation',NULL);
      ${as(A)} SELECT public.committee_apply_decision('${AG}', (SELECT revision FROM public.radar_items WHERE id='g2-tech'));
      ${reset} SELECT data->>'ring' FROM public.radar_items WHERE id='g2-tech';`),
  ).toBe("trial");
});

test("notices: nothing queued while held; then linked, active, deliverable accounts only, bilingual, deduplicated", async () => {
  const count = `${reset} SELECT count(*) FROM public.notifications WHERE kind='committee' AND dedupe_key LIKE 'committee:circulation:%'`;
  expect(await run(`${as(M)} SELECT public.committee_circulation_open('${AG}',3); ${count};`)).toBe(
    "0",
  );
  // Member two's account moves to a reserved .invalid address: never notified.
  expect(
    await run(`${release} UPDATE public.committee_members SET user_id='${UX}' WHERE id='${M3}';
      ${as(M)} SELECT public.committee_circulation_open('${AG}',3);
      ${reset} SELECT string_agg(n.user_id::text, ',' ORDER BY n.user_id)||'|'||bool_and(n.title_ar ~ '[\u0600-\u06FF]')
        FROM public.notifications n WHERE n.kind='committee' AND n.dedupe_key LIKE 'committee:circulation:%';`),
  ).toBe(`${U1},${U2},${U3}|true`);
  // 1 day before the deadline: only linked members who have not voted; a second run adds nothing.
  expect(
    await run(`${release} ${as(M)} SELECT public.committee_circulation_open('${AG}',3); ${self(U1, AG, "for")}
      ${reset} UPDATE public.committee_circulations SET deadline=now()+interval '12 hours';
      SELECT public.committee_reminder_run(); SELECT public.committee_reminder_run();
      SELECT string_agg(user_id::text, ',' ORDER BY user_id) FROM public.notifications WHERE dedupe_key LIKE 'committee:circulation:%:due';`),
  ).toBe(`${U2},${U3}`);
});

test("overdue follow-ups: in-app reminder to the linked owner once per due date; never samples or unlinked owners", async () => {
  const actions = `${as(M)} SELECT public.committee_action_upsert(NULL,'${MT}',NULL,'Write the migration plan','${M2}','',(current_date - 3),'open');
    SELECT public.committee_action_upsert(NULL,'${MT}',NULL,'Unlinked owner task','${M3}','',(current_date - 3),'open');
    SELECT public.committee_action_upsert(NULL,'${MT}',NULL,'Not due yet','${M2}','',(current_date + 3),'open');`;
  const q = `SELECT count(*)||'/'||coalesce(string_agg(DISTINCT user_id::text, ','),'-') FROM public.notifications WHERE dedupe_key LIKE 'committee:action:%'`;
  expect(await run(`${actions} ${reset} SELECT public.committee_reminder_run(); ${q};`)).toBe(
    "0/-",
  );
  expect(
    await run(
      `${actions} ${release} SELECT public.committee_reminder_run(); SELECT public.committee_reminder_run(); ${q};`,
    ),
  ).toBe(`1/${U3}`);
});

test("my ballot: linked member sees open items, own vote and conflicts; unlinked sees none", async () => {
  expect(
    await run(`${as(V)} SELECT coalesce(public.committee_my_ballot()->>'member','none');`),
  ).toBe("none");
  expect(
    await run(`${as(M)} SELECT public.committee_circulation_open('${AG}',3); ${self(U2, AG, "for")}
      ${as(U2)} SELECT string_agg((i->>'title')||':'||(i->>'mode')||':'||coalesce(i->>'myVote','-')||':'||(i->>'requester'), ',' ORDER BY i->>'sort')
        FROM jsonb_array_elements(public.committee_my_ballot()->'items') i;`),
  ).toBe("G2 Tech:circulation:for:false,Zig:upcoming:-:true");
  await expect(
    run(`${as(V)} SELECT public.committee_item_recusals(ARRAY['${AR}']::uuid[]);`),
  ).rejects.toThrow("not_authorized");
  expect(
    await run(
      `${as(M)} SELECT string_agg(member_id::text||':'||kind, ',') FROM public.committee_item_recusals(ARRAY['${AR}']::uuid[]);`,
    ),
  ).toBe(`${M1}:requester`);
});

test("public-safe latest decision: finalized only, outcome/date/ring change only, signed-in accounts", async () => {
  const decided = `${held} ${present([CH, M1, M2])} SELECT public.committee_vote_set('${AG}','${CH}','for'); SELECT public.committee_vote_set('${AG}','${M1}','for');
    SELECT public.committee_item_record_decision('${AG}','approved','Secret rationale',NULL);
    SELECT public.committee_item_record_decision('${AR}','deferred','Later',NULL);`;
  expect(
    await run(
      `${decided} ${as(V)} SELECT count(*) FROM public.committee_public_decision('g2-tech');`,
    ),
  ).toBe("0");
  expect(
    await run(`${decided} ${as(M)} SELECT public.committee_meeting_advance('${MT}','finalized');
      ${as(V)} SELECT outcome||'|'||decision||'|'||from_ring||'>'||to_ring||'|'||(decided_on IS NOT NULL) FROM public.committee_public_decision('g2-tech');`),
  ).toBe("approved|move|assess>trial|true");
  expect(
    await sql(
      `SELECT pg_get_function_result('public.committee_public_decision(text)'::regprocedure)`,
    ),
  ).toBe("TABLE(outcome text, decision text, from_ring text, to_ring text, decided_on date)");
});

test("existing rows untouched by part 2: samples unlinked, no circulations, recusals or released notices", async () => {
  expect(
    await sql(`SELECT (SELECT count(*) FROM public.committee_circulations)||'/'||(SELECT count(*) FROM public.committee_recusals)
      ||'/'||(SELECT count(*) FROM public.committee_votes WHERE cast_by='self')`),
  ).toBe("0/0/0");
});

test("circulation needs item-level quorum after recusals and at least one linked voter", async () => {
  const recuse = (ids: string[]) =>
    `${as(M)} ` +
    ids
      .map((id) => `SELECT public.committee_recusal_declare('${AG}','${id}','Conflict declared');`)
      .join(" ");
  await expect(
    run(`${reset} UPDATE public.committee_settings SET quorum_mode='fixed', quorum=3; ${recuse([M2, M3])}
      ${as(M)} SELECT public.committee_circulation_open('${AG}',3);`),
  ).rejects.toThrow("item_below_quorum");
  await expect(
    run(`${recuse([CH, M1, M2])} ${as(M)} SELECT public.committee_circulation_open('${AG}',3);`),
  ).rejects.toThrow("no_linked_voters");
});

test("a declaration cannot replace the automatic requester recusal", async () => {
  await expect(
    run(`${as(M)} SELECT public.committee_recusal_declare('${AR}','${M1}','Requested it myself');`),
  ).rejects.toThrow("requester_recusal");
});

test("clearing a circulation decision cancels the circulation so it no longer authorises applying at Agenda", async () => {
  expect(
    await run(`${as(M)} SELECT public.committee_circulation_open('${AG}',3); ${self(U1, AG, "for")} ${self(U2, AG, "for")} ${self(U3, AG, "for")}
      ${as(M)} SELECT public.committee_item_record_decision('${AG}','approved','By circulation',NULL);
      ${held} ${as(M)} SELECT public.committee_item_record_decision('${AG}',NULL,NULL,NULL);
      ${reset} SELECT status FROM public.committee_circulations WHERE agenda_item_id='${AG}';`),
  ).toBe("cancelled");
});

test("my ballot: meetings still at the Agenda stage stay hidden unless an item is out for circulation", async () => {
  expect(
    await run(`${reset} UPDATE public.committee_meetings SET status='draft' WHERE id='${MT}';
      ${as(U2)} SELECT jsonb_array_length(public.committee_my_ballot()->'items');`),
  ).toBe("0");
  expect(
    await run(`${reset} UPDATE public.committee_meetings SET status='draft' WHERE id='${MT}';
      ${as(M)} SELECT public.committee_circulation_open('${AG}',3);
      ${as(U2)} SELECT string_agg(i->>'title', ',') FROM jsonb_array_elements(public.committee_my_ballot()->'items') i;`),
  ).toBe("G2 Tech");
});
