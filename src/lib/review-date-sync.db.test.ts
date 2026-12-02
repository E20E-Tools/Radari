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
  return out.trim().split(/\r?\n/).at(-1);
}
beforeAll(async () => {
  for (const tag of [
    "0088_technology_policy",
    "0099_perm_foundation",
    "0100_perm_user_groups",
    "0101_perm_groups_matrix",
    "0107_evaluation_reminder",
    "0118_history_date_parsing",
  ])
    await sql(await Bun.file(`drizzle/migrations/${tag}.sql`).text());
  await sql(
    `INSERT INTO public.radar_items(id,data) VALUES('sync-backfill','{"id":"sync-backfill","name":"Sync backfill","quadrant":"tools","ring":"trial","nextReviewDate":"2020-01-01"}');`,
  );
  await sql(await Bun.file("drizzle/migrations/0120_review_date_sync.sql").text());
  await sql(`UPDATE public.technology_access_state SET created_on=NULL`);
  await sql(await Bun.file(`drizzle/migrations/${BASELINE_TAG}.sql`).text());
});
const BASELINE_TAG = "0121_review_baseline_hardening";
const seed = `INSERT INTO public.radar_items(id,data) VALUES('sync-fixture','{"id":"sync-fixture","name":"Sync fixture","quadrant":"tools","ring":"trial","history":[{"date":"2026-11-01","ring":"trial"}]}'); INSERT INTO public.technology_access_state(item_id,created_on) VALUES('sync-fixture',current_date) ON CONFLICT(item_id) DO UPDATE SET created_on=current_date;`;
test("backfill creates missing stewardship and preserves the existing item date", async () => {
  expect(
    await sql(
      "SELECT next_review='2020-01-01'::date FROM public.technology_stewardship WHERE item_id='sync-backfill'",
    ),
  ).toBe("t");
});
test("item edits mirror the date and clearing without recursion", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} UPDATE public.radar_items SET data=data||'{"nextReviewDate":"2026-12-01"}' WHERE id='sync-fixture'; SELECT next_review='2026-12-01' FROM public.technology_stewardship WHERE item_id='sync-fixture'; ROLLBACK;`,
    ),
  ).toBe("t");
  expect(
    await sql(
      `BEGIN; ${seed} UPDATE public.radar_items SET data=data||'{"nextReviewDate":"2026-12-01"}' WHERE id='sync-fixture'; UPDATE public.radar_items SET data=data-'nextReviewDate' WHERE id='sync-fixture'; SELECT next_review IS NULL FROM public.technology_stewardship WHERE item_id='sync-fixture'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("review extension mirror updates the canonical item date", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} UPDATE public.technology_stewardship SET next_review='2026-12-15' WHERE item_id='sync-fixture'; SELECT data->>'nextReviewDate'='2026-12-15' FROM public.radar_items WHERE id='sync-fixture'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("assessment save mirrors its review date into item and stewardship", async () => {
  expect(
    await sql(
      `BEGIN; ${seed} INSERT INTO public.tech_assessments(item_id,assessor_id,next_review_date) VALUES('sync-fixture','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','2026-12-20'); SELECT i.data->>'nextReviewDate'='2026-12-20' AND s.next_review='2026-12-20' FROM public.radar_items i JOIN public.technology_stewardship s ON s.item_id=i.id WHERE i.id='sync-fixture'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("new trigger helpers have no client execute grants and validation stays enabled", async () => {
  expect(
    await sql(
      `SELECT bool_and(NOT has_function_privilege('anon',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE')) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'review_date_from_%'`,
    ),
  ).toBe("t");
  expect(
    await sql(`SELECT tgenabled='O' FROM pg_trigger WHERE tgname='technology_review_limit'`),
  ).toBe("t");
});
test("non-admin viewer owner completes a review through both date guards", async () => {
  const owner = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  expect(
    await sql(`BEGIN; ${seed}
      INSERT INTO auth.users(id,email) VALUES('${owner}','owner-sync@test.invalid');
      INSERT INTO public.user_roles(user_id,role) VALUES('${owner}','viewer') ON CONFLICT DO NOTHING;
      UPDATE public.technology_access_state SET owner_id='${owner}' WHERE item_id='sync-fixture';
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claims','{"sub":"${owner}","role":"authenticated"}',true);
      SELECT public.review_complete('sync-fixture','Owner completed review');
      RESET ROLE;
      SELECT s.next_review=current_date+180 AND i.data->>'nextReviewDate'=s.next_review::text
        AND s.last_reviewed=current_date
      FROM public.radar_items i JOIN public.technology_stewardship s ON s.item_id=i.id
      WHERE i.id='sync-fixture'; ROLLBACK;`),
  ).toBe("t");
});
test("baseline backfill fills a missing creation date idempotently", async () => {
  expect(
    await sql(
      "SELECT created_on IS NOT NULL FROM public.technology_access_state WHERE item_id='sync-backfill'",
    ),
  ).toBe("t");
  await sql(
    await Bun.file(`drizzle/migrations/${BASELINE_TAG}.sql`)
      .text()
      .then(
        (t) =>
          t
            .split("CREATE FUNCTION public.technology_access_state_on_item")[0]
            .split(
              "GRANT EXECUTE ON FUNCTION public.technology_baseline_date(text) TO service_role;",
            )[1],
      ),
  );
});
test("service-role item creation records a creation baseline", async () => {
  expect(
    await sql(
      `BEGIN; INSERT INTO public.radar_items(id,data) VALUES('sync-import','{"id":"sync-import","name":"Imported","quadrant":"tools","ring":"trial","nextReviewDate":"2026-12-01"}'); SELECT created_on=current_date FROM public.technology_access_state WHERE item_id='sync-import'; ROLLBACK;`,
    ),
  ).toBe("t");
});
test("a genuinely new stewardship date is still validated on insert", async () => {
  await expect(
    sql(
      `BEGIN; ${seed} DELETE FROM public.technology_stewardship WHERE item_id='sync-fixture'; INSERT INTO public.technology_stewardship(item_id,next_review) VALUES('sync-fixture',current_date+400); ROLLBACK;`,
    ),
  ).rejects.toThrow(/review_exceeds_six_months/);
});
test("non-admin owner completes a review when created_on is NULL and only the mirror exists", async () => {
  const owner = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  expect(
    await sql(`BEGIN;
      INSERT INTO public.radar_items(id,data) VALUES('sync-legacy','{"id":"sync-legacy","name":"Legacy","quadrant":"tools","ring":"trial","nextReviewDate":"2026-12-01"}');
      DELETE FROM public.technology_stewardship WHERE item_id='sync-legacy';
      INSERT INTO auth.users(id,email) VALUES('${owner}','owner-legacy@test.invalid');
      INSERT INTO public.user_roles(user_id,role) VALUES('${owner}','viewer') ON CONFLICT DO NOTHING;
      UPDATE public.technology_access_state SET owner_id='${owner}',created_on=NULL WHERE item_id='sync-legacy';
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claims','{"sub":"${owner}","role":"authenticated"}',true);
      SELECT public.review_complete('sync-legacy','Owner completed review');
      RESET ROLE;
      SELECT s.last_reviewed=current_date AND s.next_review>current_date
        AND i.data->>'nextReviewDate'=s.next_review::text
      FROM public.radar_items i JOIN public.technology_stewardship s ON s.item_id=i.id
      WHERE i.id='sync-legacy'; ROLLBACK;`),
  ).toBe("t");
});
