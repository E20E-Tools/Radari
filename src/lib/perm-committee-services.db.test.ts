import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged committee service enforcement (drizzle/migrations/0147_perm_committee_services.sql) on the
// current schema. Run alone: bun run test:db:current src/lib/perm-committee-services.db.test.ts
const staged = readFileSync(
  new URL("../../drizzle/migrations/0147_perm_committee_services.sql", import.meta.url),
  "utf8",
);

const A = "c2000000-0000-4000-8000-000000000001"; // admin
const C = "c2000000-0000-4000-8000-000000000002"; // editor, committee chair
const M = "c2000000-0000-4000-8000-000000000003"; // editor, committee member

const SQL = String.raw`
BEGIN;
INSERT INTO public.feature_registry(key, core, default_on, depends_on, depends_on_any)
  VALUES ('governance_committee', false, true, '{}', '{}')
  ON CONFLICT (key) DO UPDATE SET default_on = true;
INSERT INTO auth.users(id, email) VALUES
  ('${A}','pc-admin@example.invalid'), ('${C}','pc-chair@example.invalid'), ('${M}','pc-member@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${C}','editor'), ('${M}','editor')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
${staged}
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_user('${A}');
SELECT public.gov_member_save(null, '{"user_id":"${C}","name":"PC Chair","role":"chair"}');
SELECT public.gov_member_save(null, '{"user_id":"${M}","name":"PC Member","role":"member"}');

-- Baseline: no grants, nothing changes.
SELECT pg_temp.as_user('${C}');
SELECT 'base-run:' || public.gov_can_run(auth.uid());
SELECT 'base-meeting:' || pg_temp.err($q$SELECT public.gov_meeting_save(null, '{"title":"PC baseline","scheduled_at":"2026-12-01T10:00:00Z"}')$q$);
SELECT pg_temp.as_user('${M}');
SELECT 'base-read:' || public.gov_can_read(auth.uid());

-- committee.manage = none: the chair keeps member rights only.
SELECT pg_temp.as_user('${A}');
SELECT public.perm_set_service_grant('user', '${C}', 'committee.manage', 'none');
SELECT pg_temp.as_user('${C}');
SELECT 'deny-run:' || public.gov_can_run(auth.uid());
SELECT 'deny-meeting:' || pg_temp.err($q$SELECT public.gov_meeting_save(null, '{"title":"PC denied","scheduled_at":"2026-12-02T10:00:00Z"}')$q$);
SELECT 'deny-still-reads:' || public.gov_can_read(auth.uid());

-- committee.view = none: no reads through RLS and no committee RPC.
SELECT pg_temp.as_user('${A}');
SELECT public.perm_set_service_grant('user', '${M}', 'committee.view', 'none');
SELECT pg_temp.as_user('${M}');
SELECT 'view-read:' || public.gov_can_read(auth.uid());
SELECT 'view-rows:' || count(*) FROM public.gov_members;
SELECT 'view-rpc:' || pg_temp.err($q$SELECT public.gov_metrics(now() - interval '1 year', now())$q$);

-- Admins are never denied, even with an explicit grant.
SELECT pg_temp.as_user('${A}');
SELECT public.perm_set_service_grant('user', '${A}', 'committee.manage', 'none');
SELECT 'admin-run:' || public.gov_can_run(auth.uid());
SELECT 'admin-meeting:' || pg_temp.err($q$SELECT public.gov_meeting_save(null, '{"title":"PC admin","scheduled_at":"2026-12-03T10:00:00Z"}')$q$);
ROLLBACK;`;

describe.skipIf(!isolated)("committee service grants (staged)", () => {
  test("No access on committee.manage / committee.view is enforced in the database", async () => {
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
    for (const want of [
      "base-run:true",
      "base-meeting:ok",
      "base-read:true",
      "deny-run:false",
      "deny-still-reads:true",
      "view-read:false",
      "view-rows:0",
      "admin-run:true",
      "admin-meeting:ok",
    ])
      expect(lines).toContain(want);
    expect(out).toContain("deny-meeting:You do not have permission for this committee action.");
    expect(out).toContain("view-rpc:You do not have permission for this committee action.");
  });
});
