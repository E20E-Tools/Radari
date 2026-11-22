import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Migration 0137: a request for Adopt notifies Cybersecurity approvers (in-app, once, not the requester).
const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES
  ('d1000000-0000-4000-8000-000000000001','n-cyber@example.invalid'),
  ('d1000000-0000-4000-8000-000000000002','n-cyber-requester@example.invalid'),
  ('d1000000-0000-4000-8000-000000000003','n-viewer@example.invalid') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES
  ('d1000000-0000-4000-8000-000000000001','editor'),
  ('d1000000-0000-4000-8000-000000000002','editor'),
  ('d1000000-0000-4000-8000-000000000003','viewer') ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.perm_group_members(group_id, user_id)
  SELECT g.id, u FROM public.perm_groups g,
    unnest(ARRAY['d1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000002']::uuid[]) u
  WHERE g.grants_cyber_approval;
INSERT INTO public.radar_config(key, value)
  VALUES ('categories', '[{"id":"tools","name":"Tools","color":"#3b82f6"}]') ON CONFLICT (key) DO NOTHING;
INSERT INTO public.radar_items(id, data) VALUES
  ('n-tech', '{"id":"n-tech","name":"Notify Tech","quadrant":"tools","ring":"trial"}');
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
SET LOCAL ROLE authenticated;
-- A viewer asks to move to Adopt; an approver who is also a requester asks for Assess (no notice).
SELECT pg_temp.as_user('d1000000-0000-4000-8000-000000000003');
SELECT 'req:' || (public.submit_technology_request('move', 'n-tech', jsonb_build_object(
  'requesterName','N','department','IT','description','d','opportunities','o','name','Notify Tech','ring','adopt',
  'reason', E'Why move it now:\nThree teams run it in production with no incidents.\n\nEvidence:\nSix months of uptime reports and two security reviews passed.\n\nWhat changes:\nNew projects should pick it by default instead of the old tool.')) IS NOT NULL);
SELECT pg_temp.as_user('d1000000-0000-4000-8000-000000000002');
SELECT 'req2:' || (public.submit_technology_request('move', 'n-tech', jsonb_build_object(
  'requesterName','N','department','IT','description','d','opportunities','o','name','Notify Tech','ring','assess',
  'reason', E'Why move it now:\nUsage dropped and support is ending next year.\n\nEvidence:\nVendor notice and two incident reports this quarter.\n\nWhat changes:\nNo new projects; existing ones plan a move.')) IS NOT NULL);
RESET ROLE;
SELECT 'approver1:' || count(*) FROM public.notifications
  WHERE user_id = 'd1000000-0000-4000-8000-000000000001' AND dedupe_key LIKE 'adopt-request:%' AND request_id IS NOT NULL;
SELECT 'approver2:' || count(*) FROM public.notifications
  WHERE user_id = 'd1000000-0000-4000-8000-000000000002' AND dedupe_key LIKE 'adopt-request:%';
SELECT 'viewer:' || count(*) FROM public.notifications
  WHERE user_id = 'd1000000-0000-4000-8000-000000000003' AND dedupe_key LIKE 'adopt-request:%';
-- Editing the same Adopt request again does not notify twice.
UPDATE public.technology_requests SET payload = payload || '{"description":"edited"}'
  WHERE item_id = 'n-tech' AND payload->>'ring' = 'adopt';
SELECT 'approver1-after-edit:' || count(*) FROM public.notifications
  WHERE user_id = 'd1000000-0000-4000-8000-000000000001' AND dedupe_key LIKE 'adopt-request:%';
SELECT 'ids-not-public:' || NOT has_function_privilege('authenticated', 'public.cyber_approver_ids()', 'EXECUTE');
ROLLBACK;`;

describe.skipIf(!isolated)("Adopt request notifies Cybersecurity approvers", () => {
  test("once, in-app, to approvers other than the requester", async () => {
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
      "req:true",
      "req2:true",
      "approver1:1",
      "approver2:1",
      "viewer:0",
      "approver1-after-edit:1",
      "ids-not-public:true",
    ])
      expect(out).toContain(line);
  });
});
