import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged drift notice (supabase/pending/0168_architecture_drift_notice.sql) rehearsed on the current
// schema, inside a rolled-back transaction. Nothing is applied anywhere else.
// Run alone: bun run test:db:current src/lib/architecture-drift-notice.db.test.ts
const staged = readFileSync(
  new URL("../../supabase/pending/0168_architecture_drift_notice.sql", import.meta.url),
  "utf8",
);

const A = "c5000000-0000-4000-8000-000000000001"; // active admin
const B = "c5000000-0000-4000-8000-000000000002"; // admin who unsubscribed from everything
const E = "c5000000-0000-4000-8000-000000000003"; // editor

const SQL = String.raw`
BEGIN;
SET LOCAL client_min_messages = warning;
DELETE FROM public.user_roles WHERE role = 'admin';
INSERT INTO auth.users(id, email) VALUES
  ('${A}','drift-a@example.invalid'), ('${B}','drift-b@example.invalid'), ('${E}','drift-e@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${B}','admin'), ('${E}','editor')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.notification_preferences(user_id, unsubscribed_all) VALUES ('${B}', true)
  ON CONFLICT (user_id) DO UPDATE SET unsubscribed_all = true;
${staged}
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLSTATE || ' ' || SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, anon, service_role;

SET LOCAL ROLE service_role;
SELECT 'first:' || public.architecture_drift_notice('0a1b2c3d', 4);
SELECT 'repeat:' || public.architecture_drift_notice('0a1b2c3d', 4);
SELECT 'changed:' || public.architecture_drift_notice('99887766', 1);
SELECT 'bad-key:' || pg_temp.err($q$SELECT public.architecture_drift_notice('not-hex!', 1)$q$);
SELECT 'bad-count:' || pg_temp.err($q$SELECT public.architecture_drift_notice('0a1b2c3d', 0)$q$);
RESET ROLE;

SELECT 'to-admin:' || count(*) FROM public.notifications WHERE user_id = '${A}' AND kind = 'architecture';
SELECT 'to-unsubscribed:' || count(*) FROM public.notifications WHERE user_id = '${B}' AND kind = 'architecture';
SELECT 'to-editor:' || count(*) FROM public.notifications WHERE user_id = '${E}' AND kind = 'architecture';
SELECT 'title:' || title_en FROM public.notifications
  WHERE user_id = '${A}' AND dedupe_key = 'architecture_drift:99887766';
SELECT 'email:' || string_agg(DISTINCT email_status, ',') FROM public.notifications WHERE kind = 'architecture';

SET LOCAL ROLE anon;
SELECT 'anon:' || pg_temp.err($q$SELECT public.architecture_drift_notice('0a1b2c3d', 1)$q$);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub','${A}','role','authenticated','aal','aal2')::text, true);
SELECT 'admin-call:' || pg_temp.err($q$SELECT public.architecture_drift_notice('0a1b2c3d', 1)$q$);
RESET ROLE;
ROLLBACK;`;

describe.skipIf(!isolated)("architecture drift notice (staged 0168)", () => {
  test("service role only; active subscribed admins once per drift set; in-app only", async () => {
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
    const lines = out.split(/\r?\n/);
    for (const want of [
      "first:1",
      "repeat:0",
      "changed:1",
      "to-admin:2",
      "to-unsubscribed:0",
      "to-editor:0",
      "title:The database diagram is out of date: 1 foreign key differs from the live database.",
      "email:not_requested",
    ])
      expect(lines).toContain(want);
    expect(out).toMatch(/bad-key:22023 /);
    expect(out).toMatch(/bad-count:22023 /);
    expect(out).toMatch(/anon:42501 permission denied for function architecture_drift_notice/);
    expect(out).toMatch(/admin-call:42501 /);
  });
});
