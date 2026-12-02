import { beforeAll, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");

/** Rehearses migration 0115 (anon least privilege + editions/citation retirement) on a throwaway DB. */
async function sql(body: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", body], {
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
const TABLES = [
  "notifications",
  "request_assignments",
  "request_decisions",
  "tech_assessments",
  "tech_assessment_scores",
  "tech_assessment_events",
  "assessment_criteria",
  "integration_connectors",
  "external_references",
];
const list = TABLES.map((t) => `'public.${t}'`).join(",");
beforeAll(async () => {
  const [file] = [
    ...new Bun.Glob(
      "drizzle/migrations/*_review_1117_hardening_and_editions_retirement.sql",
    ).scanSync("."),
  ];
  await sql(await Bun.file(file!).text());
});
test("anon holds no SELECT on the nine private tables", async () => {
  expect(
    await sql(
      `SELECT count(*) FROM unnest(ARRAY[${list}]) t WHERE has_table_privilege('anon', t, 'SELECT')`,
    ),
  ).toBe("0");
});
test("signed-in grants on those tables are unchanged", async () => {
  expect(
    await sql(
      `SELECT count(*) FROM unnest(ARRAY[${list}]) t WHERE NOT has_table_privilege('authenticated', t, 'SELECT')`,
    ),
  ).toBe("0");
});
test("retired tables, functions and the decision_links feature are gone", async () => {
  expect(
    await sql(
      `SELECT to_regclass('public.release_notes') IS NULL AND to_regclass('public.release_note_events') IS NULL
        AND to_regclass('public.release_notes_internal') IS NULL AND to_regclass('public.decision_citations') IS NULL
        AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname IN ('release_note_act','decision_cite','release_immutable'))
        AND NOT EXISTS (SELECT 1 FROM public.feature_registry WHERE key='decision_links')`,
    ),
  ).toBe("t");
});
test("publication tables used by the live radar are kept", async () => {
  expect(
    await sql(
      `SELECT to_regclass('public.radar_publications') IS NOT NULL AND to_regclass('public.radar_publication_items') IS NOT NULL
        AND to_regclass('public.radar_current_publication') IS NOT NULL AND to_regclass('public.radar_publish_policy') IS NOT NULL`,
    ),
  ).toBe("t");
});
