// Least privilege for service-only tables (migration 0079). Runs only in the disposable runner.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function q(sql: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return (out + err).trim();
}
const TABLES = [
  "ai_model_prices",
  "ai_price_versions",
  "ai_trends_requests",
  "ai_trends_state",
  "dependency_advisories",
  "dependency_ingest_nonces",
  "dependency_monitor_settings",
  "dependency_scan_reports",
];
const list = TABLES.map((t) => `'${t}'`).join(",");
const existing = `select t from unnest(array[${list}]) t where to_regclass('public.'||t) is not null`;

describe.skipIf(!isolated)("service-only tables keep least privilege", () => {
  test("visitors and signed-in users never regain write or TRUNCATE grants", async () => {
    const r = await q(`select string_agg(g||':'||t||':'||c, ',') from (${existing}) x(t),
      unnest(array['anon','authenticated']) g, unnest(array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) c
      where has_table_privilege(g, 'public.'||t, c)`);
    expect(r).toBe("");
  });
  test("visitors cannot read any of them", async () => {
    const r = await q(`select string_agg(t, ',') from (${existing}) x(t)
      where has_table_privilege('anon', 'public.'||t, 'SELECT')`);
    expect(r).toBe("");
  });
  test("signed-in read remains only on the two admin-policy price tables", async () => {
    const r = await q(`select string_agg(t, ',' order by t) from (${existing}) x(t)
      where has_table_privilege('authenticated', 'public.'||t, 'SELECT')`);
    expect(r).toBe("ai_model_prices,ai_price_versions");
  });
});
