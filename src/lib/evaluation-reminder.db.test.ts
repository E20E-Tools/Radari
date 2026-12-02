import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
async function sql(body: string) {
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", body], {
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
export async function installEvaluationRehearsal() {
  for (const name of [
    "0088_technology_policy",
    "0099_perm_foundation",
    "0100_perm_user_groups",
    "0101_perm_groups_matrix",
  ])
    await sql(await Bun.file(`drizzle/migrations/${name}.sql`).text());
  const pending = Bun.file("supabase/pending/evaluation_reminder.sql");
  await sql(
    await (
      (await pending.exists())
        ? pending
        : Bun.file("drizzle/migrations/0107_evaluation_reminder.sql")
    ).text(),
  );
}
beforeAll(installEvaluationRehearsal);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  V = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const seed = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@reminder.invalid'),('${E}','editor@reminder.invalid'),('${V}','viewer@reminder.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id='${A}'; UPDATE public.user_roles SET role='editor' WHERE user_id='${E}'; INSERT INTO public.radar_items(id,data) VALUES('reminder-fixture','{"id":"reminder-fixture","name":"Reminder fixture","quadrant":"tools","ring":"trial","status":"no-change","history":[{"date":"2020-01-01","ring":"trial"}]}'); INSERT INTO public.technology_access_state(item_id,created_on) VALUES('reminder-fixture','2020-01-01'); INSERT INTO public.technology_stewardship(item_id,next_review) VALUES('reminder-fixture','2020-01-01');`;
const actor = (id: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal2"}',true);`;
test("anonymous cannot execute any reminder function; internal planner/run service-only", async () => {
  expect(
    await sql(
      `SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND (p.proname NOT IN ('evaluation_reminder_plan','evaluation_reminder_run','evaluation_reminder_require_admin') OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))) FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname LIKE 'evaluation_reminder_%';`,
    ),
  ).toBe("t");
});
test("viewer admin RPC denied", async () => {
  await expect(
    sql(`BEGIN; ${seed} ${actor(V)} SELECT public.evaluation_reminder_config(); ROLLBACK;`),
  ).rejects.toThrow("not_authorized");
});
test("admin preview resolves scoped editor and sends nothing", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} CREATE TEMP TABLE evidence AS SELECT count(*) n FROM public.notification_outbox; ${actor(A)} CREATE TEMP TABLE planned AS SELECT public.evaluation_reminder_preview(180)::text LIKE '%${E}%' AS recipient; RESET ROLE; SELECT (SELECT recipient FROM planned) AND (SELECT n FROM evidence)=(SELECT count(*) FROM public.notification_outbox); ROLLBACK;`,
    ),
  ).toBe("t");
});
test("suspended owner never notified", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} UPDATE auth.users SET banned_until=now()+interval '1 year' WHERE id='${V}'; UPDATE public.technology_access_state SET owner_id='${V}' WHERE item_id='reminder-fixture'; SELECT public.evaluation_reminder_plan(current_date,180)='[]'::jsonb; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("30–730 bounds are enforced", async () => {
  await expect(
    sql(
      `BEGIN; ${seed} ${actor(A)} SELECT public.evaluation_reminder_save(731,'test reason'); ROLLBACK;`,
    ),
  ).rejects.toThrow("invalid_stale_days");
});
test("owner identity takes precedence over editors", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} UPDATE public.technology_access_state SET owner_id='${V}' WHERE item_id='reminder-fixture'; SELECT public.evaluation_reminder_plan(current_date,180)::text LIKE '%${V}%' AND public.evaluation_reminder_plan(current_date,180)::text NOT LIKE '%${E}%'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("admins are fallback when no scoped editor", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} UPDATE public.user_roles SET role='viewer' WHERE user_id='${E}'; SELECT public.evaluation_reminder_plan(current_date,180)::text LIKE '%${A}%'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("email claim requires opt-in, no suspension, and is once per month", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} UPDATE public.feature_flags SET enabled=true WHERE key='evaluation_reminder'; UPDATE public.evaluation_reminder_settings SET delivery_released=true; INSERT INTO public.notification_preferences(user_id,email_requested) VALUES('${E}',true); SELECT public.notify_users(ARRAY['${E}'::uuid],'evaluation:'||to_char(now() AT TIME ZONE 'Asia/Riyadh','YYYY-MM')||':${E}','request_stage',NULL,'test',''); SELECT public.evaluation_reminder_email_claim(); SELECT public.evaluation_reminder_email_claim()='[]'::jsonb AND (SELECT count(*)=1 FROM public.evaluation_reminder_email_sends); ROLLBACK;`,
    ),
  ).toBe("t");
});
test("new public tables never grant unsafe client privileges", async () => {
  expect(
    await sql(
      `SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'evaluation_reminder_%' AND (has_table_privilege('anon',oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES') OR has_table_privilege('authenticated',oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES'));`,
    ),
  ).toBe("0");
});
test("live hold leaves runs and outbox empty", async () => {
  expect(
    await sql(
      `BEGIN; UPDATE public.feature_flags SET enabled=true WHERE key='evaluation_reminder'; SELECT public.evaluation_reminder_run()->>'skipped'; ROLLBACK;`,
    ),
  ).toBe("live_delivery_hold");
});
test("second invocation same month does not send", async () => {
  // Patch clock ONLY on disposable DB to exercise November's first working day.
  const definition = await sql(
    `SELECT pg_get_functiondef('public.evaluation_reminder_run()'::regprocedure)`,
  );
  // Read full definition separately (sql helper intentionally returns only last row).
  const p = Bun.spawn(
    [
      "psql",
      "-X",
      "-qAt",
      "-c",
      "SELECT pg_get_functiondef('public.evaluation_reminder_run()'::regprocedure)",
    ],
    { stdout: "pipe" },
  );
  const text = await new Response(p.stdout).text();
  if (await p.exited) throw new Error(definition);
  const fake = text.replace("(now() AT TIME ZONE 'Asia/Riyadh')::date", "DATE '2026-11-01'");
  expect(
    await sql(
      `BEGIN; ${seed} ${fake}; UPDATE public.feature_flags SET enabled=true WHERE key='evaluation_reminder'; UPDATE public.evaluation_reminder_settings SET delivery_released=true; SELECT public.evaluation_reminder_run(); SELECT public.evaluation_reminder_run()->>'skipped'; ROLLBACK;`,
    ),
  ).toBe("already_run");
});
