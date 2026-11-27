import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Least-privilege follow-up to 0148 (drizzle/migrations/0161_revoke_extra_table_privileges.sql), in a
// rolled-back transaction on the current schema. Run alone:
//   bun run test:db:current src/lib/revoke-extra-table-privileges.db.test.ts
// The throwaway snapshot need not carry the hosted ACLs, so the transaction first recreates them:
// the hosted default privileges for the migration role, a table created under them, and anon grants
// on an admin_* table.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const staged = readFileSync(
  new URL("../../drizzle/migrations/0161_revoke_extra_table_privileges.sql", import.meta.url),
  "utf8",
);

const ADMIN_TABLES = [
  "admin_account_action_requests",
  "admin_identity_executions",
  "admin_identity_reconciliations",
  "admin_identity_rollout",
];
const scope = `n.nspname = 'public' AND c.relkind IN ('r','p','m')`;
const roles = `CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)`;
const extra = (tag: string) => String.raw`
SELECT '${tag}-extra:' || count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace ${roles}
  CROSS JOIN (VALUES ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS p(priv)
 WHERE ${scope} AND has_table_privilege(r.rolname, c.oid, p.priv);`;
/** SELECT/INSERT/UPDATE/DELETE grants, leaving out anon on the four admin_* tables (revoked on purpose). */
const dml = (tag: string) => String.raw`
SELECT '${tag}-dml:' || md5(coalesce(string_agg(c.relname || '/' || r.rolname || '/' || p.priv, ',' ORDER BY c.relname, r.rolname, p.priv), ''))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace ${roles}
  CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS p(priv)
 WHERE ${scope} AND has_table_privilege(r.rolname, c.oid, p.priv)
   AND NOT (r.rolname = 'anon' AND c.relname IN ('${ADMIN_TABLES.join("','")}'));
SELECT '${tag}-policies:' || md5(string_agg(tablename || '/' || policyname || '/' || coalesce(qual,'') || '/' || coalesce(with_check,''), ',' ORDER BY tablename, policyname))
  FROM pg_policies WHERE schemaname = 'public';`;

const SQL = String.raw`
BEGIN;
SET LOCAL client_min_messages = warning;
-- Recreate the hosted state (2026-11-27) that the snapshot may not carry.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES TO anon, authenticated;
SET LOCAL ROLE postgres;
CREATE TABLE public.zz_extra_before (id int);
RESET ROLE;
SELECT 'admin-table:' || (to_regclass('public.admin_identity_rollout') IS NOT NULL);
DO $$ BEGIN
  IF to_regclass('public.admin_identity_rollout') IS NOT NULL THEN
    GRANT ALL ON TABLE public.admin_identity_rollout TO anon, authenticated;
  END IF;
END $$;
SELECT 'probe-before:' || has_table_privilege('authenticated', 'public.zz_extra_before', 'TRUNCATE');
${extra("before")}
${dml("before")}
SELECT 'auth-admin-select-before:' || has_table_privilege('authenticated', 'public.admin_identity_rollout', 'SELECT');
${staged}
-- Applying twice changes nothing (idempotent).
${staged}
${extra("after")}
${dml("after")}
SELECT 'anon-admin:' || count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS p(priv)
 WHERE n.nspname = 'public' AND c.relname IN ('${ADMIN_TABLES.join("','")}') AND has_table_privilege('anon', c.oid, p.priv);
SELECT 'auth-admin-select-after:' || has_table_privilege('authenticated', 'public.admin_identity_rollout', 'SELECT');
SELECT 'probe-dml-after:' || has_table_privilege('authenticated', 'public.zz_extra_before', 'SELECT');
-- A table created afterwards by the migration role gets no TRUNCATE/REFERENCES/TRIGGER, but keeps the
-- other default grants.
SET LOCAL ROLE postgres;
CREATE TABLE public.zz_extra_after (id int);
RESET ROLE;
SELECT 'new-truncate:' || has_table_privilege('authenticated', 'public.zz_extra_after', 'TRUNCATE');
SELECT 'new-trigger:' || has_table_privilege('anon', 'public.zz_extra_after', 'TRIGGER');
SELECT 'new-references:' || has_table_privilege('authenticated', 'public.zz_extra_after', 'REFERENCES');
SELECT 'new-select:' || has_table_privilege('authenticated', 'public.zz_extra_after', 'SELECT');
-- Owners and the service role are untouched.
SELECT 'service-truncate:' || has_table_privilege('service_role', 'public.admin_identity_rollout', 'TRUNCATE');
ROLLBACK;`;

describe.skipIf(!isolated)("revoke TRUNCATE/REFERENCES/TRIGGER from browser roles (0161)", () => {
  test("only the extra privileges (and anon on admin tables) go; other grants and policies stay", async () => {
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
    expect(val("admin-table")).toBe("true");
    expect(val("probe-before")).toBe("true");
    console.log(`extra grants before=${val("before-extra")} after=${val("after-extra")}`);
    expect(Number(val("before-extra"))).toBeGreaterThan(0);
    expect(val("after-extra")).toBe("0");
    expect(val("after-dml")).toBe(val("before-dml"));
    expect(val("after-policies")).toBe(val("before-policies"));
    expect(val("anon-admin")).toBe("0");
    expect(val("auth-admin-select-before")).toBe("true");
    expect(val("auth-admin-select-after")).toBe("true");
    expect(val("probe-dml-after")).toBe("true");
    expect(val("new-truncate")).toBe("false");
    expect(val("new-trigger")).toBe("false");
    expect(val("new-references")).toBe("false");
    expect(val("new-select")).toBe("true");
    expect(val("service-truncate")).toBe("true");
  });
});
