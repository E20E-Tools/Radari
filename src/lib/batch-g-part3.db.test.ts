// Batch G part 3 rehearsal: meeting preferences, the committee email hold, the editable minutes draft,
// the pre-read pack (managers + linked members), pack notices behind the notice hold and pack emails
// behind the email hold. Disposable local Postgres only; every case rolls back.
import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";
import { installBatchG, psql } from "../../scripts/batch-g-install";
if (!isIsolatedDb()) throw new Error("disposable_database_required");

const sql = (body: string) => psql(body);
beforeAll(() => installBatchG());

const A = "a8000000-0000-4000-8000-000000000001"; // admin
const M = "a8000000-0000-4000-8000-000000000002"; // committee manager (viewer role)
const V = "a8000000-0000-4000-8000-000000000003"; // viewer, not linked
const U1 = "a8000000-0000-4000-8000-000000000011"; // linked to the chair
const U2 = "a8000000-0000-4000-8000-000000000012"; // linked to member one
const UX = "a8000000-0000-4000-8000-000000000015"; // linked, but on a reserved .invalid address
const MT = "b8000000-0000-4000-8000-000000000001"; // meeting in Review, in 2 days
const DR = "b8000000-0000-4000-8000-000000000002"; // meeting at the Agenda stage
const OLD = "b8000000-0000-4000-8000-000000000003"; // earlier finalized meeting
const CH = "b8000000-0000-4000-8000-000000000011";
const M1 = "b8000000-0000-4000-8000-000000000012";
const M2 = "b8000000-0000-4000-8000-000000000013";
const MX = "b8000000-0000-4000-8000-000000000014";
const AG = "b8000000-0000-4000-8000-000000000021";
const AO = "b8000000-0000-4000-8000-000000000022";

const base = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@example.com'),('${M}','manager@example.com'),('${V}','viewer@example.com'),
    ('${U1}','u1@example.com'),('${U2}','u2@example.com'),('${UX}','ux@test.invalid');
  UPDATE public.user_roles SET role='admin' WHERE user_id='${A}';
  UPDATE public.user_roles SET role='viewer' WHERE user_id IN ('${M}','${V}','${U1}','${U2}','${UX}');
  INSERT INTO public.committee_managers(user_id) VALUES ('${M}');
  INSERT INTO public.radar_config(key,value) VALUES('categories','[{"id":"tools","name":"Tools"}]') ON CONFLICT(key) DO UPDATE SET value=excluded.value;
  INSERT INTO public.radar_items(id,data,sort) VALUES('g3-tech','{"name":"G3 Tech","ring":"assess","quadrant":"tools"}',1);
  INSERT INTO public.tech_assessments(item_id,status,assessor_id,rationale,weighted_score,updated_at) VALUES
    ('g3-tech','approved','${A}','Approved summary',72.5,now()-interval '2 days'),('g3-tech','draft','${A}','Draft only',10,now());
  ALTER TABLE public.committee_members DISABLE TRIGGER committee_members_feature_write;
  UPDATE public.committee_members SET active=false WHERE is_sample;
  INSERT INTO public.committee_members(id,full_name,email,role,user_id) VALUES
    ('${CH}','Chair','chair@example.com','chair','${U1}'),('${M1}','One','one@example.com','member','${U2}'),
    ('${M2}','Two','two@example.com','member',NULL),('${MX}','Invalid','x@corp.invalid','member','${UX}');
  INSERT INTO public.committee_meetings(id,title,meets_at,status) VALUES
    ('${MT}','G3 review',now()+interval '2 days','review'),('${DR}','G3 agenda',now()+interval '20 days','draft'),
    ('${OLD}','G3 earlier',now()-interval '90 days','draft');
  INSERT INTO public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,proposal,proposal_ring,attachments) VALUES
    ('${AG}','${MT}',0,'radar','g3-tech','g3-tech','G3 Tech','move','trial','[{"title":"Spec","url":"https://example.com/spec"}]');
  INSERT INTO public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,item_id,title,outcome,decision,from_ring,to_ring,rationale,decided_at) VALUES
    ('${AO}','${OLD}',0,'radar','g3-tech','g3-tech','G3 Tech','deferred','defer','assess',NULL,'Needs a pilot',now()-interval '90 days');
  UPDATE public.committee_meetings SET status='finalized' WHERE id='${OLD}';`;
const as = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
const reset = `RESET ROLE;`;
const run = async (body: string) => sql(`BEGIN; ${base} ${body} ROLLBACK;`);

test("grants: new tables are read-only to signed-in accounts, invisible to anon; job functions service-only", async () => {
  expect(
    await sql(`SELECT count(*) FROM unnest(ARRAY['public.committee_minutes','public.committee_pack_emails']) t,
      unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['TRUNCATE','TRIGGER','REFERENCES','INSERT','UPDATE','DELETE']) p
      WHERE has_table_privilege(r, t, p)`),
  ).toBe("0");
  expect(
    await sql(
      `SELECT has_table_privilege('anon','public.committee_minutes','SELECT')::text||has_table_privilege('authenticated','public.committee_minutes','SELECT')::text`,
    ),
  ).toBe("falsetrue");
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND has_function_privilege('authenticated',p.oid,'EXECUTE'))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('committee_meeting_prefs_save','committee_minutes_save','committee_meeting_pack')`),
  ).toBe("t");
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('committee_pack_email_claim','committee_reminder_run')`),
  ).toBe("t");
});

test("defaults: pack 3 days before, 10 minutes per item, email and notices held; rules payload carries them", async () => {
  expect(
    await sql(
      `SELECT pack_days||'/'||minutes_per_item||'/'||email_released||'/'||notices_released FROM public.committee_settings WHERE id=1`,
    ),
  ).toBe("3/10/false/false");
  expect(
    await run(
      `${as(M)} SELECT (r->>'packDays')||'/'||(r->>'minutesPerItem')||'/'||(r->>'emailReleased') FROM public.committee_rules_get() r;`,
    ),
  ).toBe("3/10/false");
});

test("meeting preferences: managers save within range, audited; others denied", async () => {
  await expect(run(`${as(V)} SELECT public.committee_meeting_prefs_save(5,15);`)).rejects.toThrow(
    "not_authorized",
  );
  await expect(run(`${as(M)} SELECT public.committee_meeting_prefs_save(31,15);`)).rejects.toThrow(
    "invalid_pack_days",
  );
  await expect(run(`${as(M)} SELECT public.committee_meeting_prefs_save(3,0);`)).rejects.toThrow(
    "invalid_minutes_per_item",
  );
  expect(
    await run(`${as(M)} SELECT public.committee_meeting_prefs_save(0,15);
      ${reset} SELECT pack_days||'/'||minutes_per_item||'/'||email_released||'/'||(SELECT count(*) FROM public.admin_activity WHERE action='committee.meeting_prefs_saved')
      FROM public.committee_settings WHERE id=1;`),
  ).toBe("0/15/false/1");
});

test("minutes draft: only while in session, managers only, readable by managers, locked when finalized", async () => {
  await expect(
    run(`${as(M)} SELECT public.committee_minutes_save('${MT}','Draft','مسودة');`),
  ).rejects.toThrow("minutes_session_only");
  const open = `${reset} UPDATE public.committee_meetings SET status='held' WHERE id='${MT}';`;
  await expect(
    run(`${open} ${as(V)} SELECT public.committee_minutes_save('${MT}','Draft','مسودة');`),
  ).rejects.toThrow("not_authorized");
  await expect(
    run(`${open} ${as(M)} SELECT public.committee_minutes_save('${MT}',repeat('x',20001),'');`),
  ).rejects.toThrow("minutes_too_long");
  expect(
    await run(`${open} ${as(M)} SELECT public.committee_minutes_save('${MT}','Draft one','مسودة'); SELECT public.committee_minutes_save('${MT}','Draft two','مسودة ٢');
      SELECT body_en||'|'||body_ar FROM public.committee_minutes WHERE meeting_id='${MT}';`),
  ).toBe("Draft two|مسودة ٢");
  expect(
    await run(`${open} ${as(M)} SELECT public.committee_minutes_save('${MT}','Draft','مسودة');
      ${as(V)} SELECT count(*) FROM public.committee_minutes;`),
  ).toBe("0");
  expect(
    await run(`${open} ${as(M)} SELECT public.committee_minutes_save('${MT}','Draft','مسودة');
      ${reset} SELECT count(*) FROM public.admin_activity WHERE action='committee.minutes_saved';`),
  ).toBe("1");
  const finalized = `${open} ${as(M)} SELECT public.committee_minutes_save('${MT}','Draft','مسودة');
    ${reset} UPDATE public.committee_meetings SET status='finalized' WHERE id='${MT}';`;
  await expect(
    run(`${finalized} ${as(M)} SELECT public.committee_minutes_save('${MT}','Changed','');`),
  ).rejects.toThrow("meeting_finalized");
  await expect(
    run(
      `${finalized} UPDATE public.committee_minutes SET body_en='Changed' WHERE meeting_id='${MT}';`,
    ),
  ).rejects.toThrow("meeting_finalized");
});

test("pre-read pack: managers and linked members (past Agenda); approved assessment, earlier finalized decisions; no votes or members", async () => {
  const pack = (who: string, id = MT) => `${as(who)} SELECT public.committee_meeting_pack('${id}')`;
  await expect(run(`${pack(V)};`)).rejects.toThrow("not_authorized");
  await expect(run(`${pack(U1, DR)};`)).rejects.toThrow("not_authorized");
  expect(await run(`${pack(M, DR)}->'meeting'->>'status';`)).toBe("draft");
  // pack() ends with the function call, so the JSON path above applies to its result.
  expect(
    await run(`${as(U1)} SELECT x->'meeting'->>'title'||'|'||(x->>'manager')||'|'||(x->>'minutesPerItem')||'|'||(x->'items'->0->>'currentRing')
        ||'|'||(x->'items'->0->'assessment'->>'summary')||'|'||(x->'items'->0->'assessment'->>'score')
        ||'|'||jsonb_array_length(x->'items'->0->'previous')||'|'||(x->'items'->0->'previous'->0->>'outcome')
        ||'|'||(x->'items'->0->'links'->0->>'url')
      FROM (SELECT public.committee_meeting_pack('${MT}') AS x) s;`),
  ).toBe("G3 review|false|10|assess|Approved summary|72.50|1|deferred|https://example.com/spec");
  expect(
    await run(
      `${as(M)} SELECT (x::text ~* 'vote|attendance|email|full_?name')::text FROM (SELECT public.committee_meeting_pack('${MT}') AS x) s;`,
    ),
  ).toBe("false");
  // A deactivated link loses access.
  await expect(
    run(`${reset} UPDATE public.committee_members SET active=false WHERE id='${CH}'; ${pack(U1)};`),
  ).rejects.toThrow("not_authorized");
});

test("pack notices: nothing while the notice hold is on; then linked, active, deliverable members once per meeting date", async () => {
  const q = `${reset} SELECT count(*)||'/'||coalesce(string_agg(user_id::text, ',' ORDER BY user_id),'-')||'/'||coalesce(bool_and(title_ar ~ '[\u0600-\u06FF]')::text,'-')
    FROM public.notifications WHERE dedupe_key LIKE 'committee:pack:%'`;
  expect(await run(`${reset} SELECT public.committee_reminder_run(); ${q};`)).toBe("0/-/-");
  const release = `${reset} UPDATE public.committee_settings SET notices_released=true;`;
  expect(
    await run(
      `${release} SELECT public.committee_reminder_run(); SELECT public.committee_reminder_run(); ${q};`,
    ),
  ).toBe(`2/${U1},${U2}/true`);
  // Lead time 1 day: the meeting in 2 days is not due yet; 0 days: never.
  expect(
    await run(
      `${release} UPDATE public.committee_settings SET pack_days=1; SELECT public.committee_reminder_run(); ${q};`,
    ),
  ).toBe("0/-/-");
  expect(
    await run(
      `${release} UPDATE public.committee_settings SET pack_days=0; SELECT public.committee_reminder_run(); ${q};`,
    ),
  ).toBe("0/-/-");
});

test("committee email: minutes and pack emails stay held; once released, deliverable non-sample members once per meeting", async () => {
  const fin = `${reset} UPDATE public.committee_meetings SET status='finalized' WHERE id='${MT}';`;
  await expect(
    run(`${fin} ${as(M)} SELECT count(*) FROM public.committee_mom_send_begin('${MT}');`),
  ).rejects.toThrow("email_held");
  expect(await run(`${reset} SELECT count(*) FROM public.committee_pack_email_claim();`)).toBe("0");
  expect(
    await run(`${reset} UPDATE public.committee_settings SET email_released=true;
      CREATE TEMP TABLE first_claim ON COMMIT DROP AS SELECT * FROM public.committee_pack_email_claim();
      SELECT (SELECT array_to_string(emails, ',') FROM first_claim)||'|'||(SELECT count(*) FROM public.committee_pack_email_claim());`),
  ).toBe("chair@example.com,one@example.com,two@example.com|0");
});
