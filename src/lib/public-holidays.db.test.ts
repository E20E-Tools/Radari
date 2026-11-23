import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Public holidays (0139): admin-only edits through audited functions, readers get the list with the
// targets, no direct table access, and working days skip weekends plus listed holidays.
const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES
  ('d1000000-0000-4000-8000-000000000001','hol-admin@example.invalid'),
  ('d1000000-0000-4000-8000-000000000002','hol-viewer@example.invalid') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES
  ('d1000000-0000-4000-8000-000000000001','admin'),
  ('d1000000-0000-4000-8000-000000000002','viewer') ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.feature_flags(key, enabled, audience) VALUES ('request_sla', true, 'everyone'), ('requests', true, 'everyone')
  ON CONFLICT (key) DO UPDATE SET enabled = true, audience = 'everyone';
SELECT 'seeded:' || count(*) FROM public.public_holidays WHERE day BETWEEN '2027-01-01' AND '2027-12-31';
SELECT 'eid-off:' || public.is_working_day('2027-03-10');
SELECT 'friday-off:' || public.is_working_day('2027-03-05');
SELECT 'sunday-on:' || public.is_working_day('2027-03-14');
SELECT 'anon-table:' || has_table_privilege('anon','public.public_holidays','SELECT');
SELECT 'auth-table:' || has_table_privilege('authenticated','public.public_holidays','SELECT');
SELECT 'auth-workday:' || has_function_privilege('authenticated','public.is_working_day(date)','EXECUTE');
SELECT 'anon-save:' || has_function_privilege('anon','public.public_holiday_save(date,text)','EXECUTE');
SELECT set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated"}',true) \g /dev/null
SET LOCAL ROLE authenticated;
SELECT 'viewer-list:' || jsonb_array_length(public.request_sla_get()->'holidays');
DO $$ BEGIN PERFORM public.public_holiday_save('2027-12-01','Test'); RAISE NOTICE 'viewer-save:allowed';
  EXCEPTION WHEN others THEN RAISE NOTICE 'viewer-save:%', SQLERRM; END $$;
DO $$ BEGIN PERFORM public.public_holiday_remove('2027-09-23'); RAISE NOTICE 'viewer-remove:allowed';
  EXCEPTION WHEN others THEN RAISE NOTICE 'viewer-remove:%', SQLERRM; END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}',true) \g /dev/null
SET LOCAL ROLE authenticated;
SELECT 'admin-add:' || (public.public_holiday_save('2027-12-01','  Company day  ')->'holidays' @> '[{"day":"2027-12-01","name":"Company day"}]');
SELECT 'admin-rename:' || (public.public_holiday_save('2027-12-01','Renamed')->'holidays' @> '[{"day":"2027-12-01","name":"Renamed"}]');
DO $$ BEGIN PERFORM public.public_holiday_save('2027-12-02',''); RAISE NOTICE 'blank:allowed';
  EXCEPTION WHEN others THEN RAISE NOTICE 'blank:%', SQLERRM; END $$;
SELECT 'admin-remove:' || NOT (public.public_holiday_remove('2027-12-01')->'holidays' @> '[{"day":"2027-12-01"}]');
RESET ROLE;
SELECT 'audited:' || count(*) FROM public.admin_activity WHERE action LIKE 'public_holiday.%';
ROLLBACK;`;

describe.skipIf(!isolated)("public holidays", () => {
  test("admins keep the calendar; working days skip it", async () => {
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
    for (const line of [
      "seeded:10",
      "eid-off:false",
      "friday-off:false",
      "sunday-on:true",
      "anon-table:false",
      "auth-table:false",
      "auth-workday:false",
      "anon-save:false",
      "admin-add:true",
      "admin-rename:true",
      "admin-remove:true",
      "audited:3",
    ])
      expect(out).toContain(line);
    expect(out).toMatch(/viewer-list:\d+/);
    expect(err).toContain("viewer-save:not_authorized");
    expect(err).toContain("viewer-remove:not_authorized");
    expect(err).toContain("blank:invalid_holiday");
  });
});
