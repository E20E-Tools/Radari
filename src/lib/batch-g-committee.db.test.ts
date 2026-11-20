// Batch G part 1 rehearsal: one committee quorum (auto/fixed), majority rule tied to votes with override
// reasons, session guard, sample members (never emailed, removable) and self-approval off.
// Disposable local Postgres only; every case rolls back.
import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";
import { installBatchG, psql } from "../../scripts/batch-g-install";
if (!isIsolatedDb()) throw new Error("disposable_database_required");

const sql = (body: string) => psql(body);
// The live policy row allowed self-approval before the migration; recreate that starting point.
beforeAll(() =>
  installBatchG(() =>
    psql(`INSERT INTO public.governance_policy(id, allow_self_approval) VALUES (true, true)
      ON CONFLICT (id) DO UPDATE SET allow_self_approval = true`),
  ),
);

const A = "a6000000-0000-4000-8000-000000000001"; // admin
const M = "a6000000-0000-4000-8000-000000000002"; // committee manager (viewer role)
const V = "a6000000-0000-4000-8000-000000000003"; // viewer, not a manager
const A2 = "a6000000-0000-4000-8000-000000000004"; // second admin
const MT = "b6000000-0000-4000-8000-000000000001";
const CH = "b6000000-0000-4000-8000-000000000011";
const M1 = "b6000000-0000-4000-8000-000000000012";
const M2 = "b6000000-0000-4000-8000-000000000013";
const M3 = "b6000000-0000-4000-8000-000000000014";
const M4 = "b6000000-0000-4000-8000-000000000015";
const SE = "b6000000-0000-4000-8000-000000000016"; // secretary (non-voting)
const AG = "b6000000-0000-4000-8000-000000000021";
const voters = [CH, M1, M2, M3, M4];

// Users, a manager, and the five voting members + secretary. Sample rows are set aside per test.
const base = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@g.invalid'),('${M}','manager@g.invalid'),('${V}','viewer@g.invalid'),('${A2}','admin2@g.invalid');
  UPDATE public.user_roles SET role='admin' WHERE user_id IN ('${A}','${A2}');
  UPDATE public.user_roles SET role='viewer' WHERE user_id IN ('${M}','${V}');
  INSERT INTO public.committee_managers(user_id) VALUES ('${M}');
  INSERT INTO public.radar_config(key,value) VALUES('categories','[{"id":"tools","name":"Tools"}]') ON CONFLICT(key) DO UPDATE SET value=excluded.value;
  INSERT INTO public.radar_items(id,data,sort) VALUES('g-tech','{"name":"G Tech","ring":"assess","quadrant":"tools"}',1);
  ALTER TABLE public.committee_members DISABLE TRIGGER committee_members_feature_write;
  DELETE FROM public.committee_members WHERE is_sample;`;
const members = `INSERT INTO public.committee_members(id,full_name,email,role) VALUES
  ('${CH}','Chair','chair@example.com','chair'),('${M1}','One','one@example.com','member'),('${M2}','Two','two@example.com','member'),
  ('${M3}','Three','three@example.com','member'),('${M4}','Four','four@example.com','member'),('${SE}','Sec','sec@example.com','secretary');`;
const meeting = `INSERT INTO public.committee_meetings(id,title,meets_at,status) VALUES ('${MT}','G review',now(),'review');
  INSERT INTO public.committee_attendance(meeting_id,member_id,status) SELECT '${MT}', id, 'invited' FROM public.committee_members WHERE id IN (${[...voters, SE].map((v) => `'${v}'`).join(",")});
  INSERT INTO public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,proposal,proposal_ring)
    VALUES ('${AG}','${MT}',0,'radar','g-tech','g-tech','G Tech','move','trial');`;
const seed = `${base} ${members} ${meeting}`;
const as = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
const present = (ids: string[]) =>
  ids.map((id) => `SELECT public.committee_attendance_mark('${MT}','${id}','present');`).join(" ");
const votes = (pairs: [string, string][]) =>
  pairs.map(([id, v]) => `SELECT public.committee_vote_set('${AG}','${id}','${v}');`).join(" ");
const open = `${as(M)} SELECT public.committee_meeting_advance('${MT}','held');`;
const decide = (outcome: string, override: string | null) =>
  `SELECT public.committee_item_record_decision('${AG}','${outcome}','Recorded reason',${override === null ? "NULL" : `'${override}'`});`;
const result = `RESET ROLE; SELECT coalesce(outcome,'-')||'|'||coalesce(vote_result,'-')||'|'||coalesce(override_reason,'-') FROM public.committee_agenda_items WHERE id='${AG}'`;

test("internal helpers are server-only; client functions need a signed-in account", async () => {
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('committee_member_recused','committee_voting_count',
      'committee_quorum_required','committee_quorum_state','committee_vote_result','committee_assert_ready','committee_email_deliverable')`),
  ).toBe("t");
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND has_function_privilege('authenticated',p.oid,'EXECUTE'))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('committee_rules_get','committee_rules_save',
      'committee_sample_members_remove','committee_item_record_decision')`),
  ).toBe("t");
});

test("migration: quorum auto, simple majority, self-approval off, six sample members on *.invalid", async () => {
  expect(
    await sql(`SELECT quorum_mode||'/'||majority_rule FROM public.committee_settings WHERE id=1`),
  ).toBe("auto/simple");
  expect(await sql(`SELECT allow_self_approval FROM public.governance_policy WHERE id`)).toBe("f");
  expect(
    await sql(`SELECT count(*)||' '||string_agg(role, ',' ORDER BY role)||' '||bool_and(email LIKE '%@committee-sample.invalid' AND active)
      FROM public.committee_members WHERE is_sample`),
  ).toBe("6 chair,member,member,member,member,secretary true");
});

test("auto quorum = majority of active voting members; fixed quorum saved and audited", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} ${as(M)} SELECT (public.committee_rules_get()->>'voting')||'/'||(public.committee_rules_get()->>'required')||'/'||(public.committee_rules_get()->>'ready'); ROLLBACK;`,
    ),
  ).toBe("5/3/true");
  expect(
    await sql(`BEGIN; ${seed} ${as(M)} SELECT public.committee_rules_save('quarterly','fixed',4,'two_thirds');
      RESET ROLE; SELECT public.committee_quorum_required(5)||' '||(SELECT majority_rule FROM public.committee_settings)
        ||' '||(SELECT count(*) FROM public.admin_activity WHERE action='committee.rules_saved' AND user_id='${M}'); ROLLBACK;`),
  ).toBe("4 two_thirds 1");
  await expect(
    sql(
      `BEGIN; ${seed} ${as(M)} SELECT public.committee_rules_save('quarterly','fixed',0,'simple'); ROLLBACK;`,
    ),
  ).rejects.toThrow("invalid_quorum");
  await expect(
    sql(`BEGIN; ${seed} ${as(V)} SELECT public.committee_rules_get(); ROLLBACK;`),
  ).rejects.toThrow("not_authorized");
  // Legacy save: 0 still means "no fixed number" -> auto.
  expect(
    await sql(`BEGIN; ${seed} ${as(M)} SELECT public.committee_settings_update('semiannual',0);
      RESET ROLE; SELECT cadence||'/'||quorum_mode FROM public.committee_settings; ROLLBACK;`),
  ).toBe("semiannual/auto");
});

test("a session cannot open without enough active voting members", async () => {
  await expect(sql(`BEGIN; ${base} ${meeting} ${open} ROLLBACK;`)).rejects.toThrow(
    "no_voting_members",
  );
  await expect(
    sql(
      `BEGIN; ${seed} RESET ROLE; UPDATE public.committee_settings SET quorum_mode='fixed', quorum=6; ${open} ROLLBACK;`,
    ),
  ).rejects.toThrow("voting_members_below_quorum");
  await expect(
    sql(`BEGIN; ${seed} RESET ROLE; UPDATE public.committee_meetings SET status='draft' WHERE id='${MT}';
      UPDATE public.committee_members SET active=false WHERE role IN ('chair','member');
      ${as(M)} SELECT public.committee_meeting_set_status('${MT}','held'); ROLLBACK;`),
  ).rejects.toThrow("no_voting_members");
  expect(
    await sql(
      `BEGIN; ${seed} ${open} RESET ROLE; SELECT status FROM public.committee_meetings WHERE id='${MT}'; ROLLBACK;`,
    ),
  ).toBe("held");
});

test("decisions need quorum of present voting members (secretary does not count)", async () => {
  await expect(
    sql(
      `BEGIN; ${seed} ${open} ${present([CH, M1, SE])} ${votes([[CH, "for"]])} ${decide("approved", null)} ROLLBACK;`,
    ),
  ).rejects.toThrow("quorum_not_met");
  expect(
    await sql(
      `BEGIN; ${seed} ${open} ${present([CH, M1, M2])} ${votes([
        [CH, "for"],
        [M1, "for"],
        [M2, "against"],
      ])} ${decide("approved", null)} ${result}; ROLLBACK;`,
    ),
  ).toBe("approved|passed|-");
  await expect(
    sql(
      `BEGIN; ${seed} ${open} ${present([CH, M1, SE])} SELECT public.committee_vote_set('${AG}','${SE}','for'); ROLLBACK;`,
    ),
  ).rejects.toThrow("not_a_voting_member");
});

test("outcome against the vote result needs an override reason (>= 10 chars), stored and audited", async () => {
  const s = `${seed} ${open} ${present([CH, M1, M2])} ${votes([
    [CH, "for"],
    [M1, "for"],
    [M2, "against"],
  ])}`;
  await expect(sql(`BEGIN; ${s} ${decide("rejected", null)} ROLLBACK;`)).rejects.toThrow(
    "override_required",
  );
  await expect(sql(`BEGIN; ${s} ${decide("rejected", "too short")} ROLLBACK;`)).rejects.toThrow(
    "override_required",
  );
  expect(
    await sql(`BEGIN; ${s} ${decide("rejected", "Security review pending")} ${result}
      UNION ALL SELECT count(*)::text FROM public.admin_activity WHERE action='committee.decision_override' AND target='${AG}'; ROLLBACK;`),
  ).toBe("1");
  expect(
    await sql(`BEGIN; ${s} ${decide("rejected", "Security review pending")} ${result}; ROLLBACK;`),
  ).toBe("rejected|passed|Security review pending");
  // Deferral and changes requested never need an override.
  expect(await sql(`BEGIN; ${s} ${decide("deferred", null)} ${result}; ROLLBACK;`)).toBe(
    "deferred|passed|-",
  );
  // Clearing the decision clears the result and the override.
  expect(
    await sql(`BEGIN; ${s} ${decide("rejected", "Security review pending")}
      SELECT public.committee_item_record_decision('${AG}',NULL,'',NULL); ${result}; ROLLBACK;`),
  ).toBe("-|-|-");
  // The compatibility signature applies the same rule.
  await expect(
    sql(
      `BEGIN; ${s} SELECT public.committee_item_decide('${AG}','rejected','Recorded reason'); ROLLBACK;`,
    ),
  ).rejects.toThrow("override_required");
});

test("majority rules: abstentions excluded, chair casting vote on a tie, two-thirds, unanimous", async () => {
  const run = (rule: string, vs: [string, string][], outcome: string, override: string | null) =>
    sql(`BEGIN; ${seed} RESET ROLE; UPDATE public.committee_settings SET majority_rule='${rule}';
      ${open} ${present(voters)} ${votes(vs)} ${decide(outcome, override)} ${result}; ROLLBACK;`);
  // Tie 1-1 (+ abstain): chair voted for -> passed.
  expect(
    await run(
      "simple",
      [
        [CH, "for"],
        [M1, "against"],
        [M2, "abstain"],
      ],
      "approved",
      null,
    ),
  ).toBe("approved|passed|-");
  // Tie without a chair for/against vote -> not passed; approving needs an override.
  await expect(
    run(
      "simple",
      [
        [M1, "for"],
        [M2, "against"],
        [CH, "abstain"],
      ],
      "approved",
      null,
    ),
  ).rejects.toThrow("override_required");
  expect(
    await run(
      "two_thirds",
      [
        [CH, "for"],
        [M1, "for"],
        [M2, "against"],
      ],
      "approved",
      null,
    ),
  ).toBe("approved|passed|-");
  expect(
    await run(
      "two_thirds",
      [
        [CH, "for"],
        [M1, "for"],
        [M2, "for"],
        [M3, "against"],
        [M4, "against"],
      ],
      "rejected",
      null,
    ),
  ).toBe("rejected|not_passed|-");
  expect(
    await run(
      "unanimous",
      [
        [CH, "for"],
        [M1, "for"],
        [M2, "abstain"],
      ],
      "approved",
      null,
    ),
  ).toBe("approved|passed|-");
  await expect(
    run(
      "unanimous",
      [
        [CH, "for"],
        [M1, "for"],
        [M2, "against"],
      ],
      "approved",
      null,
    ),
  ).rejects.toThrow("override_required");
  // Only abstentions: no votes -> approving needs an override; deferring does not.
  expect(
    await run(
      "simple",
      [
        [CH, "abstain"],
        [M1, "abstain"],
      ],
      "approved",
      "Agreed by consensus in session",
    ),
  ).toBe("approved|no_votes|Agreed by consensus in session");
});

test("minutes recipients never include sample members, blank or *.invalid addresses", async () => {
  const F = "b6000000-0000-4000-8000-000000000031";
  const X = "b6000000-0000-4000-8000-000000000032";
  const B = "b6000000-0000-4000-8000-000000000033";
  expect(
    await sql(`BEGIN; ${base} ${members} RESET ROLE;
      INSERT INTO public.committee_members(id,full_name,email,role,is_sample) VALUES
        ('${X}','Invalid','x@corp.invalid','member',false),('${B}','Blank','','member',false);
      INSERT INTO public.committee_members(full_name,email,role,is_sample) VALUES ('Sample','sample@committee-sample.invalid','member',true),
        ('Sample real domain','sample@example.com','observer',true);
      INSERT INTO public.committee_meetings(id,title,meets_at,status) VALUES ('${F}','Done',now(),'draft');
      INSERT INTO public.committee_attendance(meeting_id,member_id,status) SELECT '${F}', id, 'present' FROM public.committee_members;
      UPDATE public.committee_meetings SET status='finalized' WHERE id='${F}';
      UPDATE public.committee_settings SET email_released=true WHERE id=1;
      ${as(M)} SELECT string_agg(email, ',' ORDER BY email) FROM public.committee_mom_send_begin('${F}'); ROLLBACK;`),
  ).toBe(
    "chair@example.com,four@example.com,one@example.com,sec@example.com,three@example.com,two@example.com",
  );
});

test("remove sample members: admin only, deletes unused rows, deactivates used ones, audited", async () => {
  const F = "b6000000-0000-4000-8000-000000000041";
  const restore = `RESET ROLE; ALTER TABLE public.committee_members ENABLE TRIGGER committee_members_feature_write;`;
  const withSamples = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@g.invalid'),('${M}','manager@g.invalid');
    UPDATE public.user_roles SET role='admin' WHERE user_id='${A}'; UPDATE public.user_roles SET role='viewer' WHERE user_id='${M}';
    INSERT INTO public.committee_managers(user_id) VALUES ('${M}');`;
  await expect(
    sql(
      `BEGIN; ${withSamples} ${as(M)} SELECT public.committee_sample_members_remove(); ROLLBACK;`,
    ),
  ).rejects.toThrow("not_authorized");
  expect(
    await sql(`BEGIN; ${withSamples} ${restore}
      INSERT INTO public.committee_meetings(id,title,meets_at,status) VALUES ('${F}','Old',now(),'draft');
      INSERT INTO public.committee_attendance(meeting_id,member_id,status)
        SELECT '${F}', id, 'present' FROM public.committee_members WHERE email='chair@committee-sample.invalid';
      UPDATE public.committee_meetings SET status='finalized' WHERE id='${F}';
      ${as(A)} SELECT public.committee_sample_members_remove()::text; RESET ROLE;
      SELECT (SELECT count(*) FROM public.committee_members WHERE is_sample)||'/'||(SELECT count(*) FROM public.committee_members WHERE is_sample AND active)
        ||' '||(SELECT details FROM public.admin_activity WHERE action='committee.sample_members_removed' AND user_id='${A}'); ROLLBACK;`),
  ).toBe("1/0 deleted=5 deactivated=1");
});

test("members: non-voting secretary, optional email (blank allowed twice), invalid email rejected", async () => {
  expect(
    await sql(`BEGIN; ${base} RESET ROLE; ALTER TABLE public.committee_members ENABLE TRIGGER committee_members_feature_write; ${as(M)}
      SELECT public.committee_member_upsert(NULL,'No Mail','','',true,'member') IS NOT NULL;
      SELECT public.committee_member_upsert(NULL,'No Mail 2','','',true,'secretary') IS NOT NULL;
      RESET ROLE; SELECT count(*)||' '||public.committee_voting_count() FROM public.committee_members WHERE email=''; ROLLBACK;`),
  ).toBe("2 1");
  await expect(
    sql(`BEGIN; ${base} RESET ROLE; ALTER TABLE public.committee_members ENABLE TRIGGER committee_members_feature_write; ${as(M)}
      SELECT public.committee_member_upsert(NULL,'Bad','','not-an-email',true,'member'); ROLLBACK;`),
  ).rejects.toThrow("invalid_email");
});

test("the retired decision form no longer bypasses votes", async () => {
  await expect(
    sql(
      `BEGIN; ${seed} ${as(M)} SELECT public.committee_decision_save('${AG}','move',NULL,'trial','Legacy',''); ROLLBACK;`,
    ),
  ).rejects.toThrow("use_item_decision");
});

test("self-approval is off: an admin cannot decide their own request; another admin can", async () => {
  const R = "c6000000-0000-4000-8000-000000000001";
  const req = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@g.invalid'),('${A2}','admin2@g.invalid');
    UPDATE public.user_roles SET role='admin' WHERE user_id IN ('${A}','${A2}');
    UPDATE public.governance_policy SET allow_self_approval = false WHERE id;
    INSERT INTO public.radar_config(key,value) VALUES('categories','[{"id":"tools","name":"Tools"}]') ON CONFLICT(key) DO UPDATE SET value=excluded.value;
    INSERT INTO public.technology_requests(id,user_id,kind,payload) VALUES('${R}','${A}','add',
      '{"name":"Zig","ring":"assess","quadrant":"tools","requesterName":"Admin","department":"IT","reason":"Fast","description":"Lang","opportunities":"Tools","item":{"license":"Opensource"}}');`;
  const rev = `(SELECT revision FROM public.technology_requests WHERE id='${R}')`;
  await expect(
    sql(
      `BEGIN; ${req} ${as(A)} SELECT public.request_act('${R}','approve','Mine',${rev}); ROLLBACK;`,
    ),
  ).rejects.toThrow("Requesters cannot review their own request");
  expect(
    await sql(`BEGIN; ${req} ${as(A2)} SELECT public.request_act('${R}','approve','Fits',${rev});
      RESET ROLE; SELECT status FROM public.technology_requests WHERE id='${R}'; ROLLBACK;`),
  ).toBe("approved");
});
