import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged tracked exit plans (drizzle/migrations/0150_exit_plan_tracking.sql) rehearsed on the current
// schema. Run alone: bun run test:db:current src/lib/exit-plan-tracking.db.test.ts
const migration = readFileSync(
  new URL("../../drizzle/migrations/0150_exit_plan_tracking.sql", import.meta.url),
  "utf8",
);
// The current schema snapshot contains this migration. Its switches and settings rows are
// reference data the snapshot does not carry, so re-run only the migration's INSERTs to reach
// the installed-off starting state; on an older snapshot the whole migration is applied.
const installed =
  Bun.spawnSync(["psql", "-X", "-qAt", "-c", "SELECT to_regclass('public.exit_plans') IS NOT NULL"])
    .stdout.toString()
    .trim() === "t";
const staged = installed
  ? (migration.match(/^INSERT INTO public\.[a-z_]+[^;]*;/gm) ?? []).join("\n")
  : migration;

const A = "e7000000-0000-4000-8000-000000000001"; // admin
const E = "e7000000-0000-4000-8000-000000000002"; // editor for the quadrant
const O = "e7000000-0000-4000-8000-000000000003"; // viewer who owns the technology
const V = "e7000000-0000-4000-8000-000000000004"; // viewer, later made plan owner only

const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES
  ('${A}','ep-admin@example.invalid'), ('${E}','ep-editor@example.invalid'),
  ('${O}','ep-owner@example.invalid'), ('${V}','ep-viewer@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor'), ('${O}','viewer'), ('${V}','viewer')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.editor_quadrants(user_id, quadrant) VALUES ('${E}','tools') ON CONFLICT DO NOTHING;
INSERT INTO public.radar_config(key, value)
  VALUES ('categories', '[{"id":"tools","name":"Tools","color":"#3b82f6"}]') ON CONFLICT (key) DO NOTHING;
INSERT INTO public.radar_items(id, data) VALUES
  ('ep-early', '{"id":"ep-early","name":"EP Early","quadrant":"tools","ring":"trial"}'),
  ('ep-old', '{"id":"ep-old","name":"EP Old","quadrant":"tools","ring":"trial"}'),
  ('ep-new', '{"id":"ep-new","name":"EP New","quadrant":"tools","ring":"adopt"}');
${staged}
-- Installed off: the staged switches exist and are disabled.
SELECT 'flags-off:' || count(*) FROM public.feature_flags
  WHERE key IN ('health_score','exit_plan_tracking','radar_comparison') AND NOT enabled;
-- Moving to Hold while the service is off opens nothing.
UPDATE public.radar_items SET data = data || '{"ring":"hold"}' WHERE id = 'ep-early';
SELECT 'off-no-plan:' || count(*) FROM public.exit_plans WHERE item_id = 'ep-early';

UPDATE public.feature_flags SET enabled = true WHERE key IN ('exit_plan_tracking','reviews');
INSERT INTO public.technology_access_state(item_id, owner_id) VALUES ('ep-old', '${O}')
  ON CONFLICT (item_id) DO UPDATE SET owner_id = excluded.owner_id;
INSERT INTO public.technology_stewardship(item_id, owner_user_id, replacement_id, sunset_date)
  VALUES ('ep-old', '${O}', 'ep-new', '2027-06-30')
  ON CONFLICT (item_id) DO UPDATE SET owner_user_id = excluded.owner_user_id,
    replacement_id = excluded.replacement_id, sunset_date = excluded.sunset_date;
UPDATE public.radar_items SET data = data || '{"ring":"hold"}' WHERE id = 'ep-old';
SELECT 'plan:' || (owner_user_id = '${O}') || ':' || replacement_id || ':' || target_date || ':' || revision
  FROM public.exit_plans WHERE item_id = 'ep-old';
SELECT 'created-event:' || count(*) FROM public.exit_plan_events WHERE item_id = 'ep-old' AND kind = 'created';
-- A second ring write while already on Hold does not open a second plan.
UPDATE public.radar_items SET data = data || '{"note":"x"}' WHERE id = 'ep-old';
SELECT 'one-plan:' || count(*) FROM public.exit_plans WHERE item_id = 'ep-old';

CREATE TEMP TABLE ep(k text PRIMARY KEY, v text);
INSERT INTO ep SELECT 'plan', id::text FROM public.exit_plans WHERE item_id = 'ep-old';
GRANT ALL ON ep TO authenticated, service_role;
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub',_u,'role','authenticated','aal','aal2')::text, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN 'ok'; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.pid() RETURNS uuid LANGUAGE sql AS $$ SELECT v::uuid FROM ep WHERE k = 'plan' $$;
CREATE FUNCTION pg_temp.rev() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$
  SELECT revision FROM public.exit_plans WHERE id = (SELECT v::uuid FROM ep WHERE k = 'plan') $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, service_role;
SET LOCAL ROLE authenticated;

-- A viewer with no rights on the technology can read but not change the plan.
SELECT pg_temp.as_user('${V}');
SELECT 'viewer-reads:' || count(*) FROM public.exit_plans;
SELECT 'viewer-step:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, null, '{"title":"Nope"}', %s)$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'direct-write:' || pg_temp.err($q$UPDATE public.exit_plans SET status = 'completed'$q$);

-- The technology owner adds steps and ticks one off; stale revisions are refused.
SELECT pg_temp.as_user('${O}');
SELECT 'owner-step1:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, null, '{"title":"Move pipelines","due_date":"2026-01-15"}', %s)$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'owner-step2:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, null, '{"title":"Switch off servers","due_date":"2099-01-01"}', %s)$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'stale:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, null, '{"title":"Late"}', 1)$q$, pg_temp.pid()));
SELECT 'empty-title:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, null, '{"title":"  "}', %s)$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'owner-done:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, %L, '{"done":true}', %s)$q$,
  pg_temp.pid(), (SELECT id FROM public.exit_plan_steps WHERE title = 'Switch off servers'), pg_temp.rev()));
SELECT 'owner-target:' || pg_temp.err(format($q$SELECT public.exit_plan_save(%L, '{"target_date":"2027-03-31"}', %s, 'Earlier date')$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'owner-handover:' || pg_temp.err(format($q$SELECT public.exit_plan_save(%L, '{"owner_user_id":"${V}"}', %s, 'Hand over')$q$, pg_temp.pid(), pg_temp.rev()));

-- A plan owner without technology rights may work the steps but not reassign or cancel.
SELECT pg_temp.as_user('${V}');
SELECT 'plan-owner-step:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, null, '{"title":"Tell users"}', %s)$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'plan-owner-reassign:' || pg_temp.err(format($q$SELECT public.exit_plan_save(%L, '{"owner_user_id":"${O}"}', %s, 'Give back')$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'plan-owner-cancel:' || pg_temp.err(format($q$SELECT public.exit_plan_save(%L, '{"status":"cancelled"}', %s, 'Not needed')$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'bad-replacement:' || pg_temp.err(format($q$SELECT public.exit_plan_save(%L, '{"replacement_id":"ep-old"}', %s, 'Self')$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'get:' || jsonb_array_length(public.exit_plan_get('ep-old')->'steps') || ':' || (public.exit_plan_get('ep-old')->>'can_edit') || ':' || (public.exit_plan_get('ep-old')->>'can_manage');

-- The quadrant editor may hand the plan to someone else; an editor can open a plan for a
-- technology that moved to Hold before the service was on.
SELECT pg_temp.as_user('${E}');
SELECT 'editor-reassign:' || pg_temp.err(format($q$SELECT public.exit_plan_save(%L, '{"owner_user_id":"${A}"}', %s, 'Admin takes over')$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'editor-open:' || pg_temp.err($q$SELECT public.exit_plan_open('ep-early', 'Backfill')$q$);
SELECT 'open-not-hold:' || pg_temp.err($q$SELECT public.exit_plan_open('ep-new', 'Backfill')$q$);

-- The log is append-only and records every change.
RESET ROLE;
SELECT 'events:' || string_agg(kind, ',' ORDER BY id) FROM public.exit_plan_events WHERE item_id = 'ep-old';
SELECT 'append-only:' || pg_temp.err($q$UPDATE public.exit_plan_events SET reason = 'x'$q$);
SELECT 'no-delete:' || pg_temp.err($q$DELETE FROM public.exit_plan_events$q$);

-- Reminders: preview is admin-only; the run is held until delivery is released, then weekly.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${E}');
SELECT 'preview-editor:' || pg_temp.err($q$SELECT public.exit_plan_reminder_preview()$q$);
SELECT pg_temp.as_user('${A}');
SELECT 'preview-admin:' || jsonb_array_length(public.exit_plan_reminder_preview()->'reminders');
SELECT 'run-client:' || pg_temp.err($q$SELECT public.exit_plan_reminder_run()$q$);
RESET ROLE;
UPDATE public.evaluation_reminder_settings SET delivery_released = false WHERE id;
SET LOCAL ROLE service_role;
SELECT 'run-held:' || (public.exit_plan_reminder_run()->>'skipped');
RESET ROLE;
SELECT 'held-no-notice:' || count(*) FROM public.notifications WHERE dedupe_key LIKE 'exit-plan:%';
UPDATE public.evaluation_reminder_settings SET delivery_released = true WHERE id;
SET LOCAL ROLE service_role;
SELECT 'run-sent:' || (public.exit_plan_reminder_run()->>'reminders');
SELECT 'run-again:' || (public.exit_plan_reminder_run()->>'skipped');
RESET ROLE;
SELECT 'notice:' || count(*) || ':' || bool_and(user_id = '${A}') FROM public.notifications WHERE dedupe_key LIKE 'exit-plan:%';

-- Switched off: writes are refused again.
UPDATE public.feature_flags SET enabled = false WHERE key = 'exit_plan_tracking';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('${A}');
SELECT 'off-write:' || pg_temp.err(format($q$SELECT public.exit_plan_step_save(%L, null, '{"title":"Off"}', %s)$q$, pg_temp.pid(), pg_temp.rev()));
SELECT 'off-read:' || count(*) FROM public.exit_plans;
ROLLBACK;`;

describe.skipIf(!isolated)("tracked exit plans (staged)", () => {
  test("Hold opens a plan; writes are permission-checked, revisioned and logged; reminders respect the hold", async () => {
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
      "flags-off:3",
      "off-no-plan:0",
      "plan:true:ep-new:2027-06-30:1",
      "created-event:1",
      "one-plan:1",
      "viewer-reads:1",
      "viewer-step:not_authorized",
      "owner-step1:ok",
      "owner-step2:ok",
      "stale:revision conflict",
      "empty-title:step title must be 1 to 200 characters",
      "owner-done:ok",
      "owner-target:ok",
      "owner-handover:ok",
      "plan-owner-step:ok",
      "plan-owner-reassign:not_authorized",
      "plan-owner-cancel:not_authorized",
      "bad-replacement:invalid replacement",
      "get:3:true:false",
      "editor-reassign:ok",
      "editor-open:ok",
      "open-not-hold:not_on_hold",
      "events:created,step_added,step_added,step_done,updated,updated,step_added,updated",
      "append-only:review_events is append-only",
      "no-delete:review_events is append-only",
      "preview-editor:not_authorized",
      "preview-admin:1",
      "run-held:live_delivery_hold",
      "held-no-notice:0",
      "run-sent:1",
      "run-again:already_run",
      "notice:1:true",
      "off-write:feature_disabled",
      "off-read:0",
    ])
      expect(lines).toContain(want);
    expect(out).toContain("direct-write:permission denied");
  }, 60_000);
});
