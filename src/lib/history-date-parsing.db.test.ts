import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";
if (!isIsolatedDb()) throw new Error("disposable_database_required");

/** Rehearses improvement batch 2 item 5: month-only, full and garbage history dates in the planner. */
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
const migration = async () => {
  const [file] = [...new Bun.Glob("drizzle/migrations/*_history_date_parsing.sql").scanSync(".")];
  return Bun.file(file ?? "supabase/pending/history_date_parsing.sql").text();
};
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const item = (id: string, dates: string[]) =>
  `('${id}','${JSON.stringify({ id, name: id, quadrant: "tools", ring: "trial", status: "no-change", history: dates.map((date) => ({ date, ring: "trial" })) })}')`;
// Replica mode lifts the append-only guard to drop fixture change events, so history is the only dated activity.
const seed = `INSERT INTO auth.users(id,email) VALUES('${A}','admin@history.invalid');
  UPDATE public.user_roles SET role='admin' WHERE user_id='${A}';
  INSERT INTO public.radar_items(id,data) VALUES ${item("month-old", ["2020-10"])}, ${item("month-recent", ["2026-11"])},
    ${item("full-old", ["2020-01-15"])}, ${item("full-recent", ["2026-11-10T08:00:00Z"])},
    ${item("garbage", ["soon", "2026-13", "2026-02-31", ""])};
  INSERT INTO public.technology_access_state(item_id) SELECT id FROM public.radar_items
    WHERE id IN ('month-old','month-recent','full-old','full-recent','garbage') ON CONFLICT DO NOTHING;
  SET session_replication_role = replica;
  DELETE FROM public.radar_change_events WHERE item_id IN ('month-old','month-recent','full-old','full-recent','garbage');
  SET session_replication_role = origin;`;
const plannedIds = `SELECT string_agg(x->>'id', ',' ORDER BY x->>'id') FROM jsonb_array_elements(public.evaluation_reminder_plan('2026-12-01',180)) g, jsonb_array_elements(g->'items') x`;

beforeAll(async () => {
  // Same install as evaluation-reminder.db.test.ts (inlined: importing it would also run its tests).
  for (const name of [
    "0088_technology_policy",
    "0099_perm_foundation",
    "0100_perm_user_groups",
    "0101_perm_groups_matrix",
    "0107_evaluation_reminder",
  ])
    await sql(await Bun.file(`drizzle/migrations/${name}.sql`).text());
  await sql(seed);
});
test("before the fix a month-only date crashes the planner", async () => {
  await expect(sql(plannedIds)).rejects.toThrow(/invalid input syntax for type date/);
});
test("history_date: month-only is the first of the month, full dates kept, garbage ignored", async () => {
  await sql(await migration());
  expect(
    await sql(`SELECT concat_ws('|', public.history_date('2026-10'), public.history_date('2026-10-17'),
      public.history_date('2026-10-17T23:00:00Z'), coalesce(public.history_date('soon')::text,'null'),
      coalesce(public.history_date('2026-13')::text,'null'), coalesce(public.history_date('2026-02-31')::text,'null'),
      coalesce(public.history_date(NULL)::text,'null'))`),
  ).toBe("2026-10-01|2026-10-17|2026-10-17|null|null|null|null");
});
test("planner runs: old month/full dates are stale, recent ones are not, garbage has no date", async () => {
  expect(await sql(plannedIds)).toBe("full-old,month-old");
});
test("planner and helper stay private", async () => {
  expect(
    await sql(`SELECT bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))
      FROM pg_proc p WHERE pronamespace='public'::regnamespace AND proname IN ('history_date','evaluation_reminder_plan')`),
  ).toBe("t");
});
