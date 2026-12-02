// Batch E rehearsal: unmet searches + technology feedback. Disposable local Postgres only.
import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
async function sql(body: string) {
  // SQL goes in on stdin: Windows passes a command-line argument in its ANSI code page, which
  // turned the migration's em dash into byte 0x97 and psql refused it as UTF-8 (2 Dec 2026).
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-f", "-"], {
    stdin: new Blob([body]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code) throw new Error(err);
  return out.trim().split(/\r?\n/).at(-1) ?? "";
}
export async function installBatchE() {
  const pending = Bun.file("supabase/pending/batch_e_insights.sql");
  if (await pending.exists()) return void (await sql(await pending.text()));
  const name = [...new Bun.Glob("drizzle/migrations/*_batch_e_insights.sql").scanSync(".")][0];
  if (!name) throw new Error("batch E migration missing");
  await sql(await Bun.file(name).text());
}
beforeAll(installBatchE);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  V = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const seed = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@insights.invalid'),('${V}','viewer@insights.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id='${A}'; INSERT INTO public.radar_items(id,data) VALUES('fb-item','{"id":"fb-item","name":"Feedback fixture","quadrant":"tools","ring":"trial","status":"no-change","history":[]}');`;
const actor = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
const TOKEN = "browserTokenAAAAAAAAAAAAAAAA";
const TOKEN2 = "browserTokenBBBBBBBBBBBBBBBB";

test("anon has no access; new tables have no client privileges; only admin readers are granted", async () => {
  expect(
    await sql(
      `SELECT bool_and(NOT has_table_privilege(r, t, p)) FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['public.radar_search_misses','public.radar_search_miss_dismissals','public.tech_feedback','public.tech_feedback_salt','public.tech_feedback_settings','public.tech_feedback_summary_runs']) t, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p;`,
    ),
  ).toBe("t");
  expect(
    await sql(
      `SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND (has_function_privilege('authenticated',p.oid,'EXECUTE') = (p.proname IN ('unmet_searches_report','unmet_search_dismiss','unmet_search_restore','tech_feedback_report','tech_feedback_summary_preview')))) FROM pg_proc p WHERE pronamespace='public'::regnamespace AND (proname LIKE 'unmet_search%' OR proname LIKE 'tech_feedback_%' OR proname IN ('search_query_normalize','search_query_storable','insights_require_admin','ingest_radar_event'));`,
    ),
  ).toBe("t");
});

test("normalisation folds case, spacing and Arabic letter variants", async () => {
  expect(await sql(`SELECT public.search_query_normalize('  KuBer   NETES ')`)).toBe("kuber netes");
  expect(await sql(`SELECT public.search_query_normalize('إدارةُ الـبيانات')`)).toBe(
    "اداره البيانات",
  );
  expect(await sql(`SELECT public.search_query_storable('jane@corp.com')`)).toBe("f");
  expect(await sql(`SELECT public.search_query_storable('0551234567')`)).toBe("f");
});

test("zero-result searches are stored normalised; PII-like text and bad counts are not", async () => {
  expect(
    await sql(
      `BEGIN; SELECT public.ingest_radar_event('search','  Zig LANG ','1.1.1.1|ua',0); SELECT public.ingest_radar_event('search','Zig lang','2.2.2.2|ua',0); SELECT public.ingest_radar_event('search','me@corp.com','3.3.3.3|ua',0); SELECT public.ingest_radar_event('search','react','4.4.4.4|ua',3); SELECT (SELECT string_agg(query_norm||':'||(visitor ~ '^[0-9a-f]{16}$')::text,',') FROM public.radar_search_misses)||'|'||public.ingest_radar_event('view',NULL,'5.5.5.5|ua',0)||'|'||public.ingest_radar_event('view',NULL,'6.6.6.6|ua'); ROLLBACK;`,
    ),
  ).toBe("zig lang:true,zig lang:true|rejected|accepted");
});

test("report is admin-only, suppresses single-visitor queries by default and dismissal is audited", async () => {
  await expect(
    sql(`BEGIN; ${seed} ${actor(V)} SELECT public.unmet_searches_report(30); ROLLBACK;`),
  ).rejects.toThrow("not_authorized");
  const out = await sql(
    `BEGIN; ${seed} SELECT public.ingest_radar_event('search','zig','1.1.1.1|ua',0); SELECT public.ingest_radar_event('search','zig','2.2.2.2|ua',0); SELECT public.ingest_radar_event('search','solo query','3.3.3.3|ua',0);
     ${actor(A)} CREATE TEMP TABLE r1 AS SELECT public.unmet_searches_report(30) j; CREATE TEMP TABLE r2 AS SELECT public.unmet_searches_report(30,true) j;
     SELECT public.unmet_search_dismiss('ZIG','not relevant'); CREATE TEMP TABLE r3 AS SELECT public.unmet_searches_report(30) j; RESET ROLE;
     SELECT (SELECT j->'rows'->0->>'query' FROM r1)||'|'||(SELECT j->>'suppressed' FROM r1)||'|'||(SELECT jsonb_array_length(j->'rows') FROM r2)||'|'||(SELECT jsonb_array_length(j->'rows') FROM r3)||'|'||(SELECT count(*) FROM public.admin_activity WHERE action='search.dismiss' AND user_id='${A}')||'|'||((SELECT j::text FROM r2) ~ '[0-9a-f]{16}'); ROLLBACK;`,
  );
  expect(out).toBe("zig|1|2|0|1|false");
});

test("feedback: one vote per item per browser/account for 30 days; strict validation", async () => {
  const out = await sql(
    `BEGIN; ${seed} SELECT string_agg(x,',' ORDER BY n) FROM (VALUES
      (1, public.tech_feedback_submit('fb-item',false,ARRAY['outdated','unclear'],'Needs update','${TOKEN}',NULL)),
      (2, public.tech_feedback_submit('fb-item',true,'{}',NULL,'${TOKEN}',NULL)),
      (3, public.tech_feedback_submit('fb-item',true,'{}',NULL,'${TOKEN2}',NULL)),
      (4, public.tech_feedback_submit('fb-item',true,'{}',NULL,NULL,'${V}')),
      (5, public.tech_feedback_submit('fb-item',false,'{}',NULL,'${TOKEN}','${V}')),
      (6, public.tech_feedback_submit('fb-item',true,ARRAY['outdated'],NULL,'browserTokenCCCCCCCCCCCCCCCC',NULL)),
      (7, public.tech_feedback_submit('fb-item',false,'{}','<b>x</b>','browserTokenDDDDDDDDDDDDDDDD',NULL)),
      (8, public.tech_feedback_submit('nope',true,'{}',NULL,'browserTokenEEEEEEEEEEEEEEEE',NULL)),
      (9, public.tech_feedback_submit('fb-item',false,ARRAY['bogus'],NULL,'browserTokenFFFFFFFFFFFFFFFF',NULL)),
      (10, public.tech_feedback_submit('fb-item',true,'{}',NULL,'short',NULL))) v(n,x); ROLLBACK;`,
  );
  expect(out).toBe(
    "accepted,duplicate,accepted,accepted,duplicate,rejected,rejected,rejected,rejected,rejected",
  );
  // A vote older than 30 days no longer blocks a new one.
  expect(
    await sql(
      `BEGIN; ${seed} SELECT public.tech_feedback_submit('fb-item',true,'{}',NULL,'${TOKEN}',NULL); UPDATE public.tech_feedback SET created_at=now()-interval '31 days'; SELECT public.tech_feedback_submit('fb-item',true,'{}',NULL,'${TOKEN}',NULL); ROLLBACK;`,
    ),
  ).toBe("accepted");
});

test("clients cannot write feedback directly", async () => {
  await expect(
    sql(
      `BEGIN; ${seed} SET LOCAL ROLE anon; INSERT INTO public.tech_feedback(item_id,helpful,voter,voter_kind) VALUES('fb-item',true,repeat('a',64),'browser'); ROLLBACK;`,
    ),
  ).rejects.toThrow("permission denied");
  await expect(
    sql(
      `BEGIN; ${seed} SET LOCAL ROLE anon; SELECT public.tech_feedback_submit('fb-item',true,'{}',NULL,'${TOKEN}',NULL); ROLLBACK;`,
    ),
  ).rejects.toThrow("permission denied");
});

test("feedback report is admin-only and never exposes voters", async () => {
  await expect(
    sql(`BEGIN; ${seed} ${actor(V)} SELECT public.tech_feedback_report(30); ROLLBACK;`),
  ).rejects.toThrow("not_authorized");
  const out = await sql(
    `BEGIN; ${seed} SELECT public.tech_feedback_submit('fb-item',false,ARRAY['outdated'],'Old version','${TOKEN}',NULL); SELECT public.tech_feedback_submit('fb-item',true,'{}',NULL,'${TOKEN2}',NULL);
     ${actor(A)} CREATE TEMP TABLE r AS SELECT public.tech_feedback_report(30) j; RESET ROLE;
     SELECT (SELECT (j->'rows'->0->>'helpfulPct')||'|'||(j->'rows'->0->'reasons'->>'outdated')||'|'||(j->'rows'->0->'comments'->0->>'text')||'|'||(j::text ~ '[0-9a-f]{64}') FROM r); ROLLBACK;`,
  );
  expect(out).toBe("50|1|Old version|false");
});

test("monthly summary stays off and held; nothing is queued", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} CREATE TEMP TABLE before AS SELECT count(*) n FROM public.notification_outbox; CREATE TEMP TABLE a AS SELECT public.tech_feedback_summary_run()->>'skipped' s;
       UPDATE public.feature_flags SET enabled=true WHERE key='tech_feedback_summary'; CREATE TEMP TABLE b AS SELECT public.tech_feedback_summary_run()->>'skipped' s;
       SELECT (SELECT s FROM a)||'|'||(SELECT s FROM b)||'|'||((SELECT n FROM before)=(SELECT count(*) FROM public.notification_outbox)); ROLLBACK;`,
    ),
  ).toBe("feature_disabled|live_delivery_hold|true");
});

test("retention: feedback 12 months, unmet searches 90 days", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} INSERT INTO public.tech_feedback(item_id,helpful,voter,voter_kind,created_at) VALUES('fb-item',true,repeat('a',64),'browser',now()-interval '13 months'),('fb-item',true,repeat('b',64),'browser',now()-interval '11 months');
       INSERT INTO public.radar_search_misses(day,query_norm,visitor) VALUES(current_date-91,'old',repeat('a',16)),(current_date-89,'new',repeat('a',16));
       CREATE TEMP TABLE d AS SELECT public.retention_prune(true) j; SELECT public.retention_prune(false);
       SELECT (SELECT (j->>'tech_feedback')||'|'||(j->>'unmet_searches') FROM d)||'|'||(SELECT count(*) FROM public.tech_feedback)||'|'||(SELECT count(*) FROM public.radar_search_misses); ROLLBACK;`,
    ),
  ).toBe("1|1|1|1");
});
