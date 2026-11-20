// Batch F rehearsal: request SLA targets, per-stage requester notices, held opt-in email and Teams
// channels on the webhook queue. Disposable local Postgres only; every case rolls back.
import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";
import { installBatchF, psql } from "../../scripts/batch-f-install";
if (!isIsolatedDb()) throw new Error("disposable_database_required");

const sql = (body: string) => psql(body);

beforeAll(installBatchF);

const A = "f0f00000-0000-4000-8000-000000000001"; // admin
const O = "f0f00000-0000-4000-8000-000000000002"; // requester
const R = "f0f00000-0000-4000-8000-0000000000a1";
const seed = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@batchf.invalid'),('${O}','owner@batchf.invalid');
 UPDATE public.user_roles SET role='admin' WHERE user_id='${A}';
 INSERT INTO public.governance_policy(id) VALUES(true) ON CONFLICT DO NOTHING;
 INSERT INTO public.radar_config(key,value) VALUES('categories','[{"id":"tools","name":"Tools"}]') ON CONFLICT(key) DO UPDATE SET value=excluded.value;`;
const newRequest = `INSERT INTO public.technology_requests(id,user_id,kind,payload) VALUES('${R}','${O}','add',
 '{"name":"Zig","ring":"assess","quadrant":"tools","requesterName":"Owner","department":"IT","reason":"Fast","description":"Lang","opportunities":"Tools","item":{"license":"Opensource"}}');`;
const as = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
const rev = `(SELECT revision FROM public.technology_requests WHERE id='${R}')`;
const stages = `RESET ROLE; SELECT string_agg(split_part(dedupe_key,':',4) || CASE WHEN title_ar ~ '[\u0600-\u06FF]' AND request_id='${R}' THEN '+' ELSE '-' END, ',' ORDER BY id) FROM public.notifications WHERE user_id='${O}'`;

test("anon cannot run any new function; new tables have no client privileges", async () => {
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE')
      AND (p.proname IN ('request_sla_get','request_sla_save','request_review_started') OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE')))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('request_sla_get','request_sla_save','request_review_started',
      'request_track_stage','request_update_email_enqueue','request_update_email_claim','notify_request_owner','request_track_announce',
      'request_track_notify','request_review_mark','webhook_wants','webhook_request_enqueue','webhook_committee_enqueue','webhook_evaluation_enqueue');`),
  ).toBe("t");
  expect(
    await sql(`SELECT count(*) FROM unnest(ARRAY['request_tracking_settings','request_review_marks','request_update_email_sends']) t,
      unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p
      WHERE has_table_privilege(r,'public.'||t,p)`),
  ).toBe("0");
});

test("SLA targets: everyone signed in reads, only admins save (audited), bounds enforced", async () => {
  expect(
    await sql(`BEGIN; ${seed} ${as(O)} SELECT public.request_sla_get()::text; ROLLBACK;`),
  ).toBe('{"dueSoon": 2, "inReview": 10, "committee": 10, "submitted": 5}');
  await expect(
    sql(`BEGIN; ${seed} ${as(O)} SELECT public.request_sla_save(3,8,9,1); ROLLBACK;`),
  ).rejects.toThrow("not_authorized");
  await expect(
    sql(`BEGIN; ${seed} ${as(A)} SELECT public.request_sla_save(0,8,9,1); ROLLBACK;`),
  ).rejects.toThrow("invalid_targets");
  expect(
    await sql(`BEGIN; ${seed} ${as(A)} SELECT public.request_sla_save(3,8,9,1); RESET ROLE;
      SELECT (SELECT sla_submitted||'/'||sla_in_review||'/'||sla_committee||'/'||due_soon_days FROM public.request_tracking_settings)
       ||' '||(SELECT count(*) FROM public.admin_activity WHERE action='request_sla.save' AND user_id='${A}'); ROLLBACK;`),
  ).toBe("3/8/9/1 1");
});

test("every stage change gives the requester one bilingual notice linked to the request", async () => {
  const out = await sql(`BEGIN; ${seed} ${newRequest}
    ${as(A)} SELECT public.request_act('${R}','comment','Looking at it',NULL);
    SELECT public.request_act('${R}','comment','Second look',NULL);
    SELECT public.request_act('${R}','needs_info','Licence?',${rev});
    ${as(O)} SELECT public.reply_technology_request('${R}','MIT');
    ${as(A)} SELECT public.request_act('${R}','approve','Fits',${rev});
    SELECT public.request_act('${R}','publish','Live',${rev});
    ${stages}; ROLLBACK;`);
  expect(out).toBe("submitted+,in_review+,changes_requested+,approved+,applied+");
});

test("the retired stage notifier sends nothing; repeats are deduped", async () => {
  expect(
    await sql(`BEGIN; ${seed} ${newRequest}
      UPDATE public.technology_requests SET stage='decided' WHERE id='${R}';
      UPDATE public.technology_requests SET updated_at=now() WHERE id='${R}';
      SELECT (SELECT count(*) FROM public.notifications WHERE dedupe_key LIKE 'request-stage:%')||' '||
             (SELECT count(*) FROM public.notifications WHERE user_id='${O}'); ROLLBACK;`),
  ).toBe("0 1");
});

test("committee hand-off notifies; committee outcomes keep their single committee notice", async () => {
  expect(
    await sql(`BEGIN; ${seed} ${newRequest}
      UPDATE public.technology_requests SET committee_outcome='pending' WHERE id='${R}';
      UPDATE public.technology_requests SET status='approved', stage='decided', committee_outcome='approved',
        conversation=conversation||'[{"author":"admin","action":"approved","source":"committee","message":"Committee decision: Approved","date":"2026-11-14"}]'::jsonb WHERE id='${R}';
      ${stages}; ROLLBACK;`),
  ).toBe("submitted+,committee+");
});

test("a finalized committee outcome gives one bilingual notice linked to the request", async () => {
  const M = "f0f00000-0000-4000-8000-0000000000c1";
  const G = "f0f00000-0000-4000-8000-0000000000c2";
  expect(
    await sql(`BEGIN; ${seed} ${newRequest}
      INSERT INTO public.committee_meetings(id,title,meets_at,status) VALUES('${M}','Outcomes',now(),'held');
      INSERT INTO public.committee_agenda_items(id,meeting_id,sort,source_kind,source_ref,title,proposal,proposal_quadrant,proposal_ring)
        VALUES('${G}','${M}',1,'request','${R}','Zig','add','tools','assess');
      UPDATE public.committee_agenda_items SET outcome='approved', rationale='Fits' WHERE id='${G}';
      UPDATE public.committee_meetings SET status='finalized' WHERE id='${M}';
      RESET ROLE; SELECT (SELECT status FROM public.technology_requests WHERE id='${R}')||' '||
        (SELECT count(*) FROM public.notifications WHERE user_id='${O}' AND dedupe_key LIKE 'request-track:%:approved:%')||' '||
        (SELECT count(*)||':'||bool_and(title_ar LIKE 'قرار اللجنة%' AND request_id='${R}') FROM public.notifications WHERE dedupe_key='request-committee:${G}'); ROLLBACK;`),
  ).toBe("approved 0 1:true");
});

test("request email: nothing queued while held; once released and opted in, one row per stage", async () => {
  expect(
    await sql(`BEGIN; ${seed} INSERT INTO public.notification_preferences(user_id,request_email) VALUES('${O}',true);
      UPDATE public.feature_flags SET enabled=true WHERE key='request_update_email'; ${newRequest}
      SELECT count(*) FROM public.request_update_email_sends; ROLLBACK;`),
  ).toBe("0");
  expect(
    await sql(`BEGIN; ${seed} INSERT INTO public.notification_preferences(user_id,request_email) VALUES('${O}',true);
      UPDATE public.feature_flags SET enabled=true WHERE key='request_update_email';
      UPDATE public.request_tracking_settings SET email_delivery_released=true; ${newRequest}
      UPDATE public.technology_requests SET status='rejected', stage='decided' WHERE id='${R}';
      UPDATE public.technology_requests SET updated_at=now() WHERE id='${R}';
      SELECT string_agg(split_part(stage_key,':',1), ',' ORDER BY created_at, stage_key)||' '||jsonb_array_length(public.request_update_email_claim(10))
        ||' '||jsonb_array_length(public.request_update_email_claim(10)) FROM public.request_update_email_sends; ROLLBACK;`),
  ).toBe("rejected,submitted 2 0");
});

test("Teams: URL only by secret name; nothing queued until the switch is on and the channel tested ok", async () => {
  await expect(
    sql(
      `BEGIN; INSERT INTO public.webhook_channels(name,kind,url,events) VALUES('T','teams','https://x.webhook.office.com/a','{request_submitted}'); ROLLBACK;`,
    ),
  ).rejects.toThrow("webhook_channels_teams_secret_check");
  await expect(
    sql(
      `BEGIN; INSERT INTO public.webhook_channels(name,kind,url,url_secret,events) VALUES('T','teams','','RESEND_API_KEY','{request_submitted}'); ROLLBACK;`,
    ),
  ).rejects.toThrow("webhook_channels_url_secret_check");
  const base = `${seed} UPDATE public.feature_flags SET enabled=true WHERE key='webhooks';
    INSERT INTO public.webhook_channels(name,kind,url,url_secret,events) VALUES('Arch','teams','','TEAMS_WEBHOOK_URL','{request_submitted,request_decided}');`;
  expect(
    await sql(
      `BEGIN; ${base} ${newRequest} SELECT count(*) FROM public.team_webhook_queue; ROLLBACK;`,
    ),
  ).toBe("0");
  expect(
    await sql(`BEGIN; ${base} UPDATE public.webhook_channels SET test_status='ok'; ${newRequest}
      SELECT count(*) FROM public.team_webhook_queue; ROLLBACK;`),
  ).toBe("0");
  expect(
    await sql(`BEGIN; ${base} UPDATE public.webhook_channels SET test_status='ok';
      UPDATE public.feature_flags SET enabled=true WHERE key='teams_notifications'; ${newRequest}
      UPDATE public.technology_requests SET status='rejected', stage='decided' WHERE id='${R}';
      SELECT string_agg(event||'='||summary::text, ' | ' ORDER BY id) FROM public.team_webhook_queue; ROLLBACK;`),
  ).toBe(
    'request_submitted={"kind": "add", "name": "Zig", "quadrant": "tools"} | request_decided={"kind": "add", "name": "Zig", "outcome": "rejected", "quadrant": "tools", "decidedBy": "admin"}',
  );
});

test("queued Teams summaries never carry emails, comments or the requester", async () => {
  expect(
    await sql(`BEGIN; ${seed} UPDATE public.feature_flags SET enabled=true WHERE key IN ('webhooks','teams_notifications');
      INSERT INTO public.webhook_channels(name,kind,url,url_secret,events,test_status) VALUES('Arch','teams','','TEAMS_WEBHOOK_URL','{request_submitted}','ok');
      ${newRequest} SELECT bool_and(summary::text !~* '(@|owner|requester|reason|fast)') FROM public.team_webhook_queue; ROLLBACK;`),
  ).toBe("t");
});

test("review start dates are readable only for requests the caller can read", async () => {
  const X = "f0f00000-0000-4000-8000-000000000003";
  expect(
    await sql(`BEGIN; ${seed} INSERT INTO auth.users(id,email) VALUES('${X}','other@batchf.invalid'); ${newRequest}
      ${as(A)} SELECT public.request_act('${R}','comment','Looking',NULL);
      ${as(O)} CREATE TEMP TABLE seen_o AS SELECT count(*) n FROM public.request_review_started(ARRAY['${R}'::uuid]);
      ${as(X)} SELECT (SELECT n FROM seen_o)||' '||(SELECT count(*) FROM public.request_review_started(ARRAY['${R}'::uuid])); ROLLBACK;`),
  ).toBe("1 0");
});

test("monthly evaluation summary is queued for subscribed Teams channels only", async () => {
  const run = (
    events: string,
  ) => `BEGIN; ${seed} UPDATE public.feature_flags SET enabled=true WHERE key IN ('webhooks','teams_notifications');
    INSERT INTO public.webhook_channels(name,kind,url,url_secret,events,test_status) VALUES('Arch','teams','','TEAMS_WEBHOOK_URL','{${events}}','ok');
    INSERT INTO public.notification_outbox(event_key,kind,payload) VALUES('evaluation:2026-11:${A}','request_stage','{"evaluation_items":[{"id":"a"},{"id":"b"}]}');
    INSERT INTO public.evaluation_reminder_runs(month,result) VALUES('2026-11','{"recipients":1}');
    SELECT coalesce(string_agg(event||'='||summary::text, '|'),'none') FROM public.team_webhook_queue; ROLLBACK;`;
  expect(await sql(run("evaluation_summary"))).toBe(
    'evaluation_summary={"items": 2, "month": "2026-11"}',
  );
  expect(await sql(run("request_submitted"))).toBe("none");
});
