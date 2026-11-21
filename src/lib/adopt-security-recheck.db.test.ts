import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Yearly security re-check for Adopt (migration 0136) and the cyber approvers' work list.
const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES
  ('c1000000-0000-4000-8000-000000000001','rc-admin@example.invalid'),
  ('c1000000-0000-4000-8000-000000000002','rc-cyber@example.invalid'),
  ('c1000000-0000-4000-8000-000000000003','rc-editor@example.invalid') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES
  ('c1000000-0000-4000-8000-000000000001','admin'),
  ('c1000000-0000-4000-8000-000000000002','editor'),
  ('c1000000-0000-4000-8000-000000000003','editor') ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.perm_group_members(group_id, user_id)
  SELECT id, 'c1000000-0000-4000-8000-000000000002' FROM public.perm_groups WHERE grants_cyber_approval;
INSERT INTO public.radar_items(id, data) VALUES
  ('rc-adopt', '{"id":"rc-adopt","name":"RC Adopt","quadrant":"tools","ring":"adopt","securityStatus":"Approved"}'),
  ('rc-trial', '{"id":"rc-trial","name":"RC Trial","quadrant":"tools","ring":"trial"}');
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_user('c1000000-0000-4000-8000-000000000002');
SELECT 'due-before:' || due FROM public.adopt_security_due(365) WHERE item_id = 'rc-adopt';
SELECT 'listed-due:' || EXISTS (SELECT 1 FROM jsonb_array_elements(public.cyber_worklist()->'due') e WHERE e->>'item_id' = 'rc-adopt');
SELECT 'listed-unset:' || EXISTS (SELECT 1 FROM jsonb_array_elements(public.cyber_worklist()->'unset') e WHERE e->>'item_id' = 'rc-trial');
SELECT 'short-note:' || pg_temp.err($q$SELECT public.adopt_security_review_add('rc-adopt','still_approved','ok')$q$);
SELECT 'not-adopt:' || pg_temp.err($q$SELECT public.adopt_security_review_add('rc-trial','still_approved','Checked the vendor report.')$q$);
SELECT 'recheck:' || pg_temp.err($q$SELECT public.adopt_security_review_add('rc-adopt','still_approved','Vendor report and pen test still valid.')$q$);
SELECT 'due-after:' || due FROM public.adopt_security_due(365) WHERE item_id = 'rc-adopt';
SELECT 'concern:' || pg_temp.err($q$SELECT public.adopt_security_review_add('rc-adopt','concern','New CVE affects the version we run.')$q$);

SELECT pg_temp.as_user('c1000000-0000-4000-8000-000000000003');
SELECT 'editor-recheck:' || pg_temp.err($q$SELECT public.adopt_security_review_add('rc-adopt','still_approved','Looks fine to me today.')$q$);
SELECT 'editor-worklist:' || pg_temp.err($q$SELECT public.cyber_worklist()$q$);
SELECT 'editor-reads:' || (count(*) = 2) FROM public.adopt_security_reviews WHERE item_id = 'rc-adopt';
SELECT 'editor-insert:' || pg_temp.err($q$INSERT INTO public.adopt_security_reviews(item_id, reviewed_by, outcome, note) VALUES ('rc-adopt', auth.uid(), 'still_approved', 'Direct insert attempt')$q$);
RESET ROLE;
SELECT 'admin-notified:' || EXISTS (SELECT 1 FROM public.notifications
  WHERE user_id = 'c1000000-0000-4000-8000-000000000001' AND dedupe_key LIKE 'adopt-concern:%');
ROLLBACK;`;

describe.skipIf(!isolated)("Adopt yearly security re-check", () => {
  test("approvers record re-checks; others read only; concerns reach admins", async () => {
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
    for (const line of [
      "due-before:true",
      "listed-due:true",
      "listed-unset:true",
      "short-note:note_too_short",
      "not-adopt:not_in_adopt",
      "recheck:ok",
      "due-after:false",
      "concern:ok",
      "editor-recheck:cyber_approver_only",
      "editor-worklist:not_authorized",
      "editor-reads:true",
      "editor-insert:permission denied for table adopt_security_reviews",
      "admin-notified:true",
    ])
      expect(out).toContain(line);
  });
});
