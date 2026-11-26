import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged least-privilege change (drizzle/migrations/0148_revoke_maintain_grants.sql) on the current
// schema. Needs PostgreSQL 17 (MAINTAIN). Run alone:
//   bun run test:db src/lib/revoke-maintain-grants.db.test.ts
// (test:db:current uses a PostgreSQL 16 snapshot that has no MAINTAIN grants.)
const staged = readFileSync(
  new URL("../../drizzle/migrations/0148_revoke_maintain_grants.sql", import.meta.url),
  "utf8",
);

const PRIVS = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];
const grantSummary = (tag: string) => String.raw`
SELECT '${tag}-other:' || md5(string_agg(c.relname || '/' || r.rolname || '/' || p.priv, ',' ORDER BY c.relname, r.rolname, p.priv))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
  CROSS JOIN unnest(ARRAY['${PRIVS.join("','")}']) AS p(priv)
 WHERE n.nspname = 'public' AND c.relkind IN ('r','p','m')
   AND has_table_privilege(r.rolname, c.oid, p.priv);
SELECT '${tag}-maintain:' || count(*)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
 WHERE n.nspname = 'public' AND c.relkind IN ('r','p','m')
   AND has_table_privilege(r.rolname, c.oid, 'MAINTAIN');
SELECT '${tag}-policies:' || md5(string_agg(tablename || '/' || policyname || '/' || coalesce(qual,'') || '/' || coalesce(with_check,''), ',' ORDER BY tablename, policyname))
  FROM pg_policies WHERE schemaname = 'public';`;

const SQL = String.raw`
BEGIN;
SELECT 'version:' || current_setting('server_version_num')::int / 10000;
${grantSummary("before")}
${staged}
${grantSummary("after")}
-- A table created afterwards by the migration role gets no MAINTAIN for browser roles.
SET LOCAL ROLE postgres;
CREATE TABLE public.zz_maintain_probe (id int);
GRANT SELECT ON public.zz_maintain_probe TO anon, authenticated;
RESET ROLE;
SELECT 'new-maintain:' || has_table_privilege('authenticated', 'public.zz_maintain_probe', 'MAINTAIN');
SELECT 'new-select:' || has_table_privilege('authenticated', 'public.zz_maintain_probe', 'SELECT');
ROLLBACK;`;

describe.skipIf(!isolated)("revoke MAINTAIN from browser roles (staged)", () => {
  test("only MAINTAIN is removed; other grants and policies are unchanged", async () => {
    const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    p.stdin.write(SQL);
    p.stdin.end();
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    expect(err).toBe("");
    expect(code).toBe(0);
    const lines = out.split(/\r?\n/); // psql on Windows ends lines with \r\n
    const val = (k: string) => lines.find((l) => l.startsWith(`${k}:`))?.slice(k.length + 1);
    expect(Number(val("version"))).toBeGreaterThanOrEqual(17);
    console.log(`MAINTAIN grants before=${val("before-maintain")} after=${val("after-maintain")}`);
    expect(Number(val("before-maintain"))).toBeGreaterThan(0);
    expect(val("after-maintain")).toBe("0");
    expect(val("after-other")).toBe(val("before-other"));
    expect(val("after-policies")).toBe(val("before-policies"));
    expect(val("new-maintain")).toBe("false");
    expect(val("new-select")).toBe("true");
  });
});
