import { describe, expect, test } from "bun:test";
import { addWorkingDays, holidaySet } from "./request-sla";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// 0140: due dates are frozen when a request enters a tracked stage; target or holiday edits later
// do not move them, a stage change re-freezes, and add_working_days matches the client helper.
const R = "e7000000-0000-4000-8000-000000000001";
const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES ('e7100000-0000-4000-8000-000000000001','freeze-owner@example.invalid') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('e7100000-0000-4000-8000-000000000001','viewer') ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
SELECT 'awd:' || to_char(public.add_working_days('2027-03-08T06:00:00Z', 1) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS');
SELECT 'awd0:' || to_char(public.add_working_days('2027-03-08T06:00:00Z', 0) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS');
INSERT INTO public.technology_requests(id, user_id, kind, status, payload, stage)
VALUES ('${R}','e7100000-0000-4000-8000-000000000001','add','pending','{"name":"Frozen"}','triage');
SELECT 'stage:' || sla_stage, 'has-due:' || (sla_due_at > now()), 'decision-later:' || (sla_decision_due_at > sla_due_at)
  FROM public.technology_requests WHERE id = '${R}';
CREATE TEMP TABLE before_due AS SELECT sla_due_at FROM public.technology_requests WHERE id = '${R}';
UPDATE public.request_tracking_settings SET sla_submitted = 30 WHERE id;
INSERT INTO public.public_holidays(day, name) SELECT d::date, 'Test' FROM generate_series(current_date, current_date + 20, interval '1 day') d ON CONFLICT DO NOTHING;
UPDATE public.technology_requests SET payload = payload || '{"note":"edit"}' WHERE id = '${R}';
SELECT 'kept:' || (t.sla_due_at = b.sla_due_at) FROM public.technology_requests t, before_due b WHERE t.id = '${R}';
UPDATE public.technology_requests SET status = 'needs_info' WHERE id = '${R}';
SELECT 'waiting:' || sla_stage || ':' || (sla_due_at IS NULL) FROM public.technology_requests WHERE id = '${R}';
UPDATE public.technology_requests SET status = 'pending' WHERE id = '${R}';
SELECT 'refrozen:' || sla_stage || ':' || (sla_due_at > (SELECT sla_due_at FROM before_due)) FROM public.technology_requests WHERE id = '${R}';
ALTER TABLE public.technology_requests DISABLE TRIGGER technology_requests_zz_sla_freeze;
UPDATE public.technology_requests SET sla_stage = NULL, sla_entered_at = NULL, sla_due_at = NULL, sla_decision_due_at = NULL WHERE id = '${R}';
ALTER TABLE public.technology_requests ENABLE TRIGGER technology_requests_zz_sla_freeze;
UPDATE public.technology_requests SET payload = payload || '{"note":"legacy edit"}' WHERE id = '${R}';
SELECT 'legacy-untouched:' || (sla_stage IS NULL AND sla_due_at IS NULL) FROM public.technology_requests WHERE id = '${R}';
SELECT 'auth-awd:' || has_function_privilege('authenticated','public.add_working_days(timestamptz,integer)','EXECUTE');
ROLLBACK;`;

describe.skipIf(!isolated)("frozen request due dates", () => {
  test("freeze on stage entry, keep through edits, re-freeze on stage change", async () => {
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
    expect(err).not.toContain("ERROR");
    expect(code).toBe(0);
    // Same answer as the client helper (no holidays in that week of the seed besides Eid).
    const eid = holidaySet([
      { day: "2027-03-09", name: "Eid" },
      { day: "2027-03-10", name: "Eid" },
      { day: "2027-03-11", name: "Eid" },
      { day: "2027-03-12", name: "Eid" },
    ]);
    const client = addWorkingDays("2027-03-08T06:00:00Z", 1, eid).toISOString().replace("Z", "");
    expect(out).toContain(`awd:${client}`);
    expect(out).toContain("awd0:2027-03-08T20:59:59.999");
    for (const line of [
      "stage:submitted",
      "has-due:true",
      "decision-later:true",
      "kept:true",
      "waiting:changes_requested:true",
      "refrozen:submitted:true",
      "legacy-untouched:true",
      "auth-awd:false",
    ])
      expect(out).toContain(line);
  });
});
