import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged quarterly report schedule (drizzle/migrations/0153_quarterly_report_schedule.sql) rehearsed on the
// current schema, inside a rolled-back transaction. Nothing is applied anywhere else.
// Run alone: bun run test:db:current src/lib/quarterly-report-schedule.db.test.ts
const staged = readFileSync(
  new URL("../../drizzle/migrations/0153_quarterly_report_schedule.sql", import.meta.url),
  "utf8",
);

const A = "c3000000-0000-4000-8000-000000000001"; // admin
const E = "c3000000-0000-4000-8000-000000000002"; // editor

const SQL = String.raw`
BEGIN;
SET LOCAL client_min_messages = warning;
INSERT INTO auth.users(id, email) VALUES
  ('${A}','qr-admin@example.invalid'), ('${E}','qr-editor@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
${staged}
-- Applying twice is harmless (CREATE IF NOT EXISTS / CREATE OR REPLACE / ON CONFLICT).
${staged}
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, anon, service_role;

SELECT 'default:' || enabled || ':' || cardinality(recipients) FROM public.quarterly_report_schedule;

SET LOCAL ROLE service_role;
SELECT 'svc-off:' || cardinality(public.quarterly_report_schedule_recipients());
RESET ROLE;

SET LOCAL ROLE anon;
SELECT 'anon-get:' || pg_temp.err('SELECT public.quarterly_report_schedule_get()');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${E}');
SELECT 'editor-get:' || pg_temp.err('SELECT public.quarterly_report_schedule_get()');
SELECT 'editor-save:' || pg_temp.err($q$SELECT public.quarterly_report_schedule_save(true, ARRAY['x@example.com'])$q$);
SELECT 'editor-table:' || pg_temp.err('SELECT 1 FROM public.quarterly_report_schedule');
SELECT 'editor-recipients:' || pg_temp.err('SELECT public.quarterly_report_schedule_recipients()');

SELECT pg_temp.as_user('${A}');
SELECT 'admin-table:' || pg_temp.err('SELECT 1 FROM public.quarterly_report_schedule');
SELECT 'admin-recipients:' || pg_temp.err('SELECT public.quarterly_report_schedule_recipients()');
SELECT 'bad-email:' || pg_temp.err($q$SELECT public.quarterly_report_schedule_save(false, ARRAY['not-an-email'])$q$);
SELECT 'on-empty:' || pg_temp.err($q$SELECT public.quarterly_report_schedule_save(true, ARRAY['  '])$q$);
SELECT 'too-many:' || pg_temp.err(format('SELECT public.quarterly_report_schedule_save(false, %L::text[])',
  (SELECT array_agg('p' || g || '@example.com') FROM generate_series(1, 26) g)));
SELECT 'admin-get:' || (public.quarterly_report_schedule_get()->>'enabled');
SELECT 'saved:' || (public.quarterly_report_schedule_save(true,
  ARRAY[' Boss@Example.com ', 'boss@example.com', 'cfo@example.com'])->>'recipients');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT 'svc-on:' || array_to_string(public.quarterly_report_schedule_recipients(), ',');
RESET ROLE;

SELECT 'audit:' || details FROM public.admin_activity
  WHERE action = 'quarterly_report.schedule' ORDER BY created_at DESC, id LIMIT 1;
SELECT 'audit-no-address:' || count(*) FROM public.admin_activity
  WHERE action = 'quarterly_report.schedule' AND details LIKE '%@%';
SELECT 'denied-audits:' || count(*) FROM public.admin_activity
  WHERE action = 'quarterly_report.schedule' AND user_id = '${E}';

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${A}');
SELECT 'off:' || (public.quarterly_report_schedule_save(false, ARRAY['cfo@example.com'])->>'enabled');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT 'svc-off-again:' || cardinality(public.quarterly_report_schedule_recipients());
RESET ROLE;
ROLLBACK;`;

describe.skipIf(!isolated)("quarterly report schedule (staged)", () => {
  test("off by default, admin-only, validated, audited without addresses, service-only send list", async () => {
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
      "default:false:0",
      "svc-off:0",
      "editor-get:Admins only.",
      "editor-save:Admins only.",
      "admin-get:false",
      'saved:["boss@example.com", "cfo@example.com"]',
      "svc-on:boss@example.com,cfo@example.com",
      "audit:enabled=true recipients=2",
      "audit-no-address:0",
      "denied-audits:0",
      "off:false",
      "svc-off-again:0",
      "bad-email:Not a valid email address.",
      "on-empty:Add at least one recipient before switching the schedule on.",
      "too-many:At most 25 recipients.",
    ])
      expect(lines).toContain(want);
    expect(out).toMatch(/anon-get:permission denied for function quarterly_report_schedule_get/);
    expect(out).toMatch(/editor-table:permission denied for table quarterly_report_schedule/);
    expect(out).toMatch(/admin-table:permission denied for table quarterly_report_schedule/);
    expect(out).toMatch(
      /editor-recipients:permission denied for function quarterly_report_schedule_recipients/,
    );
    expect(out).toMatch(
      /admin-recipients:permission denied for function quarterly_report_schedule_recipients/,
    );
  });
});
