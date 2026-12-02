import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

/**
 * End-to-end flow (21 Nov 2026), through the same database functions the screens call:
 * requester submits a move with the three-part reason → admin approves → publishing to Adopt
 * is blocked → a member of the "Cybersecurity approvers" group clears it → admin publishes.
 * Also: nobody clears their own move, and the cyber group cannot be deleted. Rolls back.
 */
const FLOW = String.raw`BEGIN;
INSERT INTO auth.users(id, email) VALUES
  ('f1000000-0000-4000-8000-000000000001','flow-admin@example.invalid'),
  ('f1000000-0000-4000-8000-000000000002','flow-cyber@example.invalid'),
  ('f1000000-0000-4000-8000-000000000003','flow-requester@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES
  ('f1000000-0000-4000-8000-000000000001','admin'),
  ('f1000000-0000-4000-8000-000000000002','editor'),
  ('f1000000-0000-4000-8000-000000000003','viewer')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.radar_config(key, value)
  VALUES ('categories', '[{"id":"tools","name":"Tools","color":"#3b82f6"}]') ON CONFLICT (key) DO NOTHING;
INSERT INTO public.radar_items(id, data) VALUES
  ('flow-tech', '{"id":"flow-tech","name":"Flow Tech","quadrant":"tools","ring":"trial"}'),
  ('flow-tech-2', '{"id":"flow-tech-2","name":"Flow Two","quadrant":"tools","ring":"trial"}');
CREATE TEMP TABLE flow_out(n serial, step text, ok boolean);
CREATE TEMP TABLE flow_ids(k text PRIMARY KEY, id uuid);
GRANT ALL ON flow_out, flow_ids TO authenticated;
GRANT USAGE ON SEQUENCE flow_out_n_seq TO authenticated;
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.fails_with(_sql text, _code text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN others THEN RETURN SQLERRM = _code; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
SET LOCAL ROLE authenticated;

-- 1) Requester: a one-line reason is refused; the three-part reason is accepted.
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000003');
INSERT INTO flow_out(step, ok) SELECT 'short reason refused', pg_temp.fails_with(
  $q$SELECT public.submit_technology_request('move','flow-tech','{"requesterName":"Flow Requester","department":"IT","description":"A tool for flows.","opportunities":"Faster delivery.","name":"Flow Tech","ring":"adopt","reason":"Works well."}')$q$,
  'move_reason_too_short');
INSERT INTO flow_ids SELECT 'req', public.submit_technology_request('move','flow-tech', jsonb_build_object(
  'requesterName','Flow Requester','department','IT','description','A tool for flows.','opportunities','Faster delivery.',
  'name','Flow Tech','ring','adopt','reason',
  E'Why move it now:\nThree teams run it in production with no incidents.\n\nEvidence:\nSix months of uptime reports and two security reviews passed.\n\nWhat changes:\nNew projects should pick it by default instead of the old tool.'));
INSERT INTO flow_out(step, ok) SELECT 'three-part reason accepted', id IS NOT NULL FROM flow_ids WHERE k='req';

-- 2) Admin approves; publishing (the actual move) is blocked until cybersecurity clears it.
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
SELECT public.request_act(f.id, 'approve', 'Looks good', r.revision, NULL, NULL) FROM flow_ids f JOIN public.technology_requests r ON r.id = f.id WHERE f.k='req';
INSERT INTO flow_out(step, ok) SELECT 'publish blocked without clearance', pg_temp.fails_with(
  format($q$SELECT public.request_act(%L, 'publish', 'Publish', %s, NULL, NULL)$q$, f.id, r.revision), 'adopt_clearance_required')
  FROM flow_ids f JOIN public.technology_requests r ON r.id = f.id WHERE f.k='req';

-- 3) Editor outside the group cannot clear; after joining "Cybersecurity approvers" they can.
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000002');
INSERT INTO flow_out(step, ok) SELECT 'non-member cannot clear', pg_temp.fails_with(
  format($q$SELECT public.adopt_clearance_grant(NULL, %L, 'Reviewed')$q$, id), 'cyber_approver_only') FROM flow_ids WHERE k='req';
RESET ROLE;
INSERT INTO public.perm_group_members(group_id, user_id)
  SELECT id, 'f1000000-0000-4000-8000-000000000002' FROM public.perm_groups WHERE grants_cyber_approval;
SET LOCAL ROLE authenticated;
INSERT INTO flow_out(step, ok) SELECT 'group member is a cyber approver', public.is_cyber_approver(auth.uid());
INSERT INTO flow_out(step, ok) SELECT 'group member clears the request',
  public.adopt_clearance_grant(NULL, id, 'Pen test and data review passed.') IS NOT NULL FROM flow_ids WHERE k='req';

-- 4) Admin publishes: the technology is in Adopt, security marked approved, clearance used once.
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
INSERT INTO flow_out(step, ok) SELECT 'publish after clearance', pg_temp.err(
  format($q$SELECT public.request_act(%L, 'publish', 'Publish', %s, NULL, NULL)$q$, f.id, r.revision)) = 'ok'
  FROM flow_ids f JOIN public.technology_requests r ON r.id = f.id WHERE f.k='req';
RESET ROLE;
INSERT INTO flow_out(step, ok) SELECT 'technology now in Adopt and security approved',
  data->>'ring' = 'adopt' AND data->>'securityStatus' = 'Approved' FROM public.radar_items WHERE id = 'flow-tech';
INSERT INTO flow_out(step, ok) SELECT 'clearance used by the publisher',
  c.used_at IS NOT NULL AND c.used_by = 'f1000000-0000-4000-8000-000000000001'
  FROM public.adopt_clearances c JOIN flow_ids f ON f.id = c.request_id;
SET LOCAL ROLE authenticated;

RESET ROLE;
-- 5) An admin who is also a cyber approver cannot clear and then make their own move to Adopt.
INSERT INTO public.perm_group_members(group_id, user_id)
  SELECT id, 'f1000000-0000-4000-8000-000000000001' FROM public.perm_groups WHERE grants_cyber_approval;
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT public.adopt_clearance_grant('flow-tech-2', NULL, 'Self check');
INSERT INTO flow_out(step, ok) SELECT 'approver cannot clear own move', pg_temp.fails_with(
  format($q$SELECT public.technology_patch('flow-tech-2', '{"ring":"adopt"}', %s, 'Move to Adopt')$q$, (SELECT revision FROM public.radar_items WHERE id = 'flow-tech-2')), 'adopt_clearance_required');
-- 5b) The direct edit path also works once a different cyber approver clears the technology.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000002');
SELECT public.adopt_clearance_grant('flow-tech-2', NULL, 'Independent review passed.');
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
INSERT INTO flow_out(step, ok) SELECT 'direct edit to Adopt with independent clearance', pg_temp.err(
  format($q$SELECT public.technology_patch('flow-tech-2', '{"ring":"adopt"}', %s, 'Move to Adopt')$q$,
         (SELECT revision FROM public.radar_items WHERE id = 'flow-tech-2'))) = 'ok';
RESET ROLE;

-- 6) The cyber group cannot be deleted, even by an admin.
SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO flow_out(step, ok) SELECT 'cyber group protected', pg_temp.fails_with(
  format('SELECT public.perm_group_delete(%L)', (SELECT id FROM public.perm_groups WHERE grants_cyber_approval)), 'cyber_group_protected');
RESET ROLE;
SELECT 'STEP ' || step || ' = ' || ok FROM flow_out ORDER BY n;
ROLLBACK;
`;

describe.skipIf(!isolated)("move request → cyber clearance → Adopt", () => {
  test("every step of the flow behaves as the screens expect", async () => {
    const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    p.stdin.write(FLOW);
    p.stdin.end();
    const [out, error, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    expect(error).toBe("");
    expect(code).toBe(0);
    const steps = out.split(/\r?\n/).filter((l) => l.startsWith("STEP "));
    expect(steps.length).toBe(12);
    expect(steps.filter((l) => !l.endsWith("= true"))).toEqual([]);
  });
});
