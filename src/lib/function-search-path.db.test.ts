import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw Error("search_path test requires isolated PostgreSQL");

function query(sql: string) {
  const result = Bun.spawnSync(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) throw Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

test("every non-extension public function has a fixed search_path ending in pg_temp", () => {
  const offenders = query(`
    SELECT p.oid::regprocedure::text
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d
                      WHERE d.objid = p.oid AND d.classid = 'pg_proc'::regclass AND d.deptype = 'e')
      AND NOT coalesce((
        SELECT trim(both '"' from trim(split_part(c, '=', 2)::text))
               ~ '(^|,\\s*)pg_temp$'
        FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'), false)
    ORDER BY 1`);
  expect(offenders).toBe("");
});
