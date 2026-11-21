import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Overdue escalation notifies once per request and deadline; cleanup is admin-only and its preview deletes nothing.
const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES
  ('e1000000-0000-4000-8000-000000000001','esc-admin@example.invalid'),
  ('e1000000-0000-4000-8000-000000000003','esc-viewer@example.invalid') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES
  ('e1000000-0000-4000-8000-000000000001','admin'),
  ('e1000000-0000-4000-8000-000000000003','viewer') ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.technology_requests(id, user_id, kind, status, payload, stage)
VALUES ('e2000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000003','add','pending','{"name":"Late One"}','triage');
UPDATE public.technology_requests SET stage_due_at = now() - interval '2 days' WHERE id = 'e2000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claims','{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}',true) \g /dev/null
SET LOCAL ROLE authenticated;
SELECT 'first:' || (public.request_escalate_overdue() >= 1);
SELECT 'second:' || public.request_escalate_overdue();
SELECT 'preview:' || (public.data_cleanup(true)->>'dry_run');
RESET ROLE;
SELECT 'notified:' || (count(*) > 0) FROM public.notifications
  WHERE dedupe_key LIKE 'request-overdue:e2000000-0000-4000-8000-000000000001:%'
    AND request_id = 'e2000000-0000-4000-8000-000000000001'
    AND user_id = 'e1000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claims','{"sub":"e1000000-0000-4000-8000-000000000003","role":"authenticated"}',true) \g /dev/null
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.data_cleanup(true); RAISE NOTICE 'viewer-cleanup:allowed';
  EXCEPTION WHEN others THEN RAISE NOTICE 'viewer-cleanup:%', SQLERRM; END $$;
DO $$ BEGIN PERFORM public.request_escalate_overdue(); RAISE NOTICE 'viewer-escalate:allowed';
  EXCEPTION WHEN others THEN RAISE NOTICE 'viewer-escalate:%', SQLERRM; END $$;
ROLLBACK;`;

describe.skipIf(!isolated)("overdue escalation and data cleanup", () => {
  test("escalates once, notifies admins, and keeps cleanup for admins", async () => {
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
    expect(code).toBe(0);
    expect(out).toContain("first:true");
    expect(out).toContain("second:0");
    expect(out).toContain("preview:true");
    expect(out).toContain("notified:true");
    expect(err).toContain("viewer-cleanup:not_authorized");
    expect(err).toContain("viewer-escalate:not_authorized");
  });
});
