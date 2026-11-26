import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged ticketing connector + chat bot switch (drizzle/migrations/0149_ticketing_chat_integrations.sql)
// on the current schema, inside one rolled-back transaction. Run alone:
//   bun run test:db:current src/lib/ticketing-chat.db.test.ts
const migration = readFileSync(
  new URL("../../drizzle/migrations/0149_ticketing_chat_integrations.sql", import.meta.url),
  "utf8",
);
// The current schema snapshot contains this migration. Its switches and settings rows are
// reference data the snapshot does not carry, so re-run only the migration's INSERTs to reach
// the installed-off starting state; on an older snapshot the whole migration is applied.
const installed =
  Bun.spawnSync([
    "psql",
    "-X",
    "-qAt",
    "-c",
    "SELECT to_regclass('public.ticket_connector') IS NOT NULL",
  ])
    .stdout.toString()
    .trim() === "t";
const staged = installed
  ? (migration.match(/^INSERT INTO public\.[a-z_]+[^;]*;/gm) ?? []).join("\n")
  : migration;

const A = "c3000000-0000-4000-8000-000000000001"; // admin
const E = "c3000000-0000-4000-8000-000000000002"; // editor

const decision = (item: string, outcome: string, isPublic = true) =>
  `INSERT INTO public.gov_decisions(item_id, channel, outcome, decision, is_public, conditions, condition_expires)
   VALUES ('${item}', 'circulation', '${outcome}', 'Decision text for ${outcome}', ${isPublic},
     ${outcome === "approved_with_conditions" ? "'Keep the pilot small', DATE '2027-06-30'" : "'', NULL"});`;
const holdMove = (item: string, from: string) =>
  `INSERT INTO public.radar_change_events(item_id, operation, before, after, reason)
   VALUES ('${item}', 'move', '{"name":"${item}","ring":"${from}"}', '{"name":"${item}","ring":"hold"}', 'Licence change');`;

const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES ('${A}','tc-admin@example.invalid'), ('${E}','tc-editor@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.radar_items(id, data) VALUES ('tickety', '{"id":"tickety","name":"Tickety","quadrant":"tools","ring":"trial"}');
INSERT INTO public.gov_items(id, ref, title, technology_id, proposed_ring, due_at) OVERRIDING SYSTEM VALUE VALUES
  ('d3000000-0000-4000-8000-000000000001', 9001, 'Adopt Tickety', 'tickety', 'adopt', now() + interval '7 days'),
  ('d3000000-0000-4000-8000-000000000002', 9002, 'Private item', 'tickety', 'trial', now() + interval '7 days');
${staged}
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.as_service() RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, anon, service_role;

SELECT 'defaults:' || (SELECT string_agg(key || '=' || default_on, ',' ORDER BY key) FROM public.feature_registry WHERE key IN ('ticketing','chat_bot'));
SELECT 'connector-default:' || enabled || '/' || delivery_released || '/' || test_status FROM public.ticket_connector;

-- Off by default: a decision and a Hold move queue nothing.
${decision("d3000000-0000-4000-8000-000000000001", "rejected")}
${holdMove("tickety", "trial")}
SELECT 'queued-off:' || count(*) FROM public.ticket_queue;

-- Service switch on (as an admin would in Settings).
INSERT INTO public.feature_flags(key, enabled) VALUES ('ticketing', true) ON CONFLICT (key) DO UPDATE SET enabled = true;

-- Browser roles: no direct writes, no service functions, editors and visitors read nothing.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${E}');
SELECT 'editor-save:' || pg_temp.err($q$SELECT public.ticket_connector_save('{"provider":"jira"}')$q$);
SELECT 'editor-rows:' || (SELECT count(*) FROM public.ticket_connector);
SELECT 'editor-update:' || pg_temp.err($q$UPDATE public.ticket_connector SET delivery_released = true$q$);
SELECT pg_temp.as_user('${A}');
SELECT 'admin-claim:' || pg_temp.err($q$SELECT public.ticket_claim_batch(10)$q$);
SELECT 'admin-test-result:' || pg_temp.err($q$SELECT public.ticket_connector_test_result('${A}', true, null)$q$);
SELECT 'admin-update:' || pg_temp.err($q$UPDATE public.ticket_connector SET delivery_released = true$q$);
SELECT 'bad-site:' || pg_temp.err($q$SELECT public.ticket_connector_save('{"provider":"jira","jira_site":"evil.example.com","jira_project":"RAD","jira_issue_type":"Task"}')$q$);
SELECT 'save:' || (public.ticket_connector_save('{"provider":"jira","jira_site":"acme.atlassian.net","jira_project":"rad","jira_issue_type":"Task"}')->>'jira_project');
SELECT 'enable-untested:' || pg_temp.err($q$SELECT public.ticket_connector_save('{"provider":"jira","jira_site":"acme.atlassian.net","jira_project":"RAD","jira_issue_type":"Task","enabled":true}')$q$);
SELECT 'admin-rows:' || (SELECT count(*) FROM public.ticket_connector);
RESET ROLE;
SET LOCAL ROLE anon;
SELECT 'anon-rows:' || pg_temp.err($q$SELECT count(*) FROM public.ticket_queue$q$);
RESET ROLE;

-- The server records a passing test; then the admin can enable.
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
SELECT 'test-result:' || public.ticket_connector_test_result('${A}', true, null);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${A}');
SELECT 'enable:' || (public.ticket_connector_save('{"provider":"jira","jira_site":"acme.atlassian.net","jira_project":"RAD","jira_issue_type":"Task","enabled":true}')->>'enabled');
RESET ROLE;

-- Events queue now: approve (+conditions), reject, changes requested, private decision, Hold move.
${decision("d3000000-0000-4000-8000-000000000001", "approved_with_conditions")}
${decision("d3000000-0000-4000-8000-000000000001", "changes_requested")}
${decision("d3000000-0000-4000-8000-000000000001", "deferred")}
${decision("d3000000-0000-4000-8000-000000000002", "rejected", false)}
${holdMove("tickety", "assess")}
${holdMove("tickety", "hold")}
SELECT 'queued:' || string_agg(event, ',' ORDER BY id) FROM public.ticket_queue;
SELECT 'conditions:' || (summary->>'conditions') FROM public.ticket_queue WHERE summary->>'outcome' = 'approved_with_conditions';
SELECT 'private-decision:' || coalesce(summary->>'decision', 'hidden') FROM public.ticket_queue WHERE summary->>'ref' = '9002';
SELECT 'no-people:' || count(*) FROM public.ticket_queue WHERE summary ?| ARRAY['votes_for','decided_by','decidedBy','email'];
SELECT 'hold-summary:' || (summary->>'fromRing') || '>' || (summary->>'toRing') || ':' || (summary->>'reason') FROM public.ticket_queue WHERE event = 'ring_hold';

-- Held: nothing is claimed until the owner releases delivery.
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
SELECT 'claim-held:' || count(*) FROM public.ticket_claim_batch(10);
RESET ROLE;
UPDATE public.ticket_connector SET delivery_released = true WHERE id = 1;
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
SELECT 'claim:' || count(*) || ':' || min(provider) FROM public.ticket_claim_batch(10);
SELECT 'claim-again:' || count(*) FROM public.ticket_claim_batch(10);
-- One success, one row retried to dead.
SELECT 'ok:' || public.ticket_record_result((SELECT min(id) FROM public.ticket_queue), true, null, 'RAD-1', 'https://acme.atlassian.net/browse/RAD-1', 'To Do', null);
SELECT 'ok-twice:' || public.ticket_record_result((SELECT min(id) FROM public.ticket_queue), false, 'network', null, null, null, null);
SELECT 'fail:' || string_agg(public.ticket_record_result((SELECT max(id) FROM public.ticket_queue), false, 'http_503 <secret>', null, null, null, 1), ',')
  FROM generate_series(1, 6);
SELECT 'stored:' || ticket_key || '/' || ticket_status || '/' || ticket_url FROM public.ticket_queue WHERE status = 'sent';
SELECT 'dead:' || status || '/' || attempts || '/' || last_error FROM public.ticket_queue WHERE id = (SELECT max(id) FROM public.ticket_queue);
SELECT 'status-due:' || count(*) FROM public.ticket_status_due(10);
RESET ROLE;
UPDATE public.ticket_queue SET status_checked_at = now() - interval '2 hours' WHERE status = 'sent';
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
SELECT 'status-due-later:' || count(*) FROM public.ticket_status_due(10);
SELECT public.ticket_set_status((SELECT min(id) FROM public.ticket_queue), 'In Progress');
RESET ROLE;
SELECT 'status:' || ticket_status FROM public.ticket_queue WHERE status = 'sent';
SELECT 'audit:' || count(*) FROM public.admin_activity WHERE action LIKE 'ticket.%';
SELECT 'audit-dead:' || count(*) FROM public.admin_activity WHERE action = 'ticket.dead';

-- Admin retry of the dead row, then discard.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${A}');
SELECT 'retry:' || public.ticket_retry((SELECT max(id) FROM public.ticket_queue));
SELECT 'discard:' || public.ticket_discard((SELECT max(id) FROM public.ticket_queue));
SELECT 'admin-read:' || count(*) FROM public.ticket_queue;
SELECT pg_temp.as_user('${E}');
SELECT 'editor-read:' || count(*) FROM public.ticket_queue;
SELECT 'editor-retry:' || pg_temp.err($q$SELECT public.ticket_retry(1)$q$);
RESET ROLE;

-- A failing test switches the connector off; claims stop.
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
SELECT public.ticket_connector_test_result('${A}', false, 'http_401');
SELECT 'after-fail:' || enabled || '/' || test_status FROM public.ticket_connector;
SELECT 'claim-after-fail:' || count(*) FROM public.ticket_claim_batch(10);
RESET ROLE;
-- Switching the service off stops queueing even with the connector row enabled.
UPDATE public.ticket_connector SET enabled = true, test_status = 'ok' WHERE id = 1;
UPDATE public.feature_flags SET enabled = false WHERE key = 'ticketing';
SELECT 'wants-off:' || public.ticket_wants('ring_hold');
ROLLBACK;`;

describe.skipIf(!isolated)("ticketing connector (staged)", () => {
  test("off by default, held until released, admin-only, retried and audited", async () => {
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

    expect(val("defaults")).toBe("chat_bot=false,ticketing=false");
    expect(val("connector-default")).toBe("false/false/untested");
    expect(val("queued-off")).toBe("0");

    expect(val("editor-save")).toContain("not_authorized");
    expect(val("editor-rows")).toBe("0");
    expect(val("editor-update")).toContain("permission denied");
    expect(val("admin-claim")).toContain("permission denied");
    expect(val("admin-test-result")).toContain("permission denied");
    expect(val("admin-update")).toContain("permission denied");
    expect(val("bad-site")).toContain("check constraint");
    expect(val("save")).toBe("RAD");
    expect(val("enable-untested")).toContain("test_required");
    expect(val("admin-rows")).toBe("1");
    expect(val("anon-rows")).toContain("permission denied");

    expect(val("test-result")).toBe("ok");
    expect(val("enable")).toBe("true");
    expect(val("queued")).toBe(
      "committee_approved,committee_changes_requested,committee_rejected,ring_hold",
    );
    expect(val("conditions")).toBe("Keep the pilot small");
    expect(val("private-decision")).toBe("hidden");
    expect(val("no-people")).toBe("0");
    expect(val("hold-summary")).toBe("assess>hold:Licence change");

    expect(val("claim-held")).toBe("0");
    expect(val("claim")).toBe("4:jira");
    expect(val("claim-again")).toBe("0");
    expect(val("ok")).toBe("sent");
    expect(val("ok-twice")).toBe("sent");
    expect(val("fail")).toBe("failed,failed,failed,failed,dead,dead");
    expect(val("stored")).toBe("RAD-1/To Do/https://acme.atlassian.net/browse/RAD-1");
    expect(val("dead")).toBe("dead/5/http_503secret");
    expect(val("status-due")).toBe("0");
    expect(val("status-due-later")).toBe("1");
    expect(val("status")).toBe("In Progress");
    // connector test + save x2 + test + 1 sent + 5 failed/dead results.
    expect(Number(val("audit"))).toBeGreaterThanOrEqual(9);
    expect(val("audit-dead")).toBe("1");

    expect(val("retry")).toBe("true");
    expect(val("discard")).toBe("true");
    expect(val("admin-read")).toBe("4");
    expect(val("editor-read")).toBe("0");
    expect(val("editor-retry")).toContain("not_authorized");

    expect(val("after-fail")).toBe("false/failed");
    expect(val("claim-after-fail")).toBe("0");
    expect(val("wants-off")).toBe("false");
  });
});
