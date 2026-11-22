import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

/**
 * Restore drill (22 Nov 2026): back up → damage the radar → restore → the radar matches the backup
 * exactly, including a technology returning to Adopt (an exact restore needs no new clearance).
 * A failed restore changes nothing. Uses the same functions as Settings → Import & backup.
 */
const SQL = String.raw`
BEGIN;
INSERT INTO auth.users(id, email) VALUES ('b1000000-0000-4000-8000-000000000001','drill-admin@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('b1000000-0000-4000-8000-000000000001','admin')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
INSERT INTO public.radar_config(key, value) VALUES
  ('categories', '[{"id":"tools","name":"Tools"},{"id":"platforms","name":"Platforms"}]')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO public.radar_items(id, data, sort) SELECT 'd' || g, jsonb_build_object(
  'id', 'd' || g, 'name', 'Drill ' || g, 'quadrant', CASE WHEN g % 2 = 0 THEN 'tools' ELSE 'platforms' END,
  'ring', (ARRAY['adopt','trial','assess','hold'])[1 + g % 4], 'status', 'no-change', 'tags', '[]'::jsonb,
  'history', '[]'::jsonb, 'description', 'Drill item ' || g,
  'securityStatus', CASE WHEN g % 4 = 0 THEN 'Approved' ELSE '' END), g
FROM generate_series(1, 8) g;
CREATE TEMP TABLE before_items AS SELECT id, data FROM public.radar_items;
CREATE TEMP TABLE snap AS SELECT public.radar_scheduled_backup() AS id;
SELECT 'snapshot-count:' || (s.item_count = 8) FROM public.radar_snapshots s JOIN snap ON snap.id = s.id;

-- Damage: delete two, move the Adopt one out, add a stranger, rename a section.
DELETE FROM public.radar_items WHERE id IN ('d1', 'd2');
UPDATE public.radar_items SET data = data || '{"ring":"hold"}' WHERE id = 'd4';
INSERT INTO public.radar_items(id, data) VALUES ('stranger', '{"id":"stranger","name":"Stranger","quadrant":"tools","ring":"trial","tags":[],"history":[]}');
UPDATE public.radar_config SET value = '[{"id":"tools","name":"Renamed"}]' WHERE key = 'categories';
SELECT 'damaged:' || (SELECT count(*) FROM public.radar_items);

GRANT SELECT ON snap TO authenticated;
SELECT set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}',true) \g /dev/null
SET LOCAL ROLE authenticated;
-- A restore that fails half-way leaves the damaged radar exactly as it was.
DO $$ BEGIN
  PERFORM public.radar_restore_snapshot((SELECT id FROM snap), 'drill-fail', true);
  RAISE NOTICE 'failure-not-raised';
EXCEPTION WHEN others THEN NULL; END $$;
SELECT 'after-failed-restore:' || (SELECT count(*) FROM public.radar_items);
SELECT 'restore:' || (public.radar_restore_snapshot((SELECT id FROM snap), 'drill-ok') IS NOT NULL);
RESET ROLE;

SELECT 'same-ids:' || (SELECT count(*) = 0 FROM (
  (SELECT id FROM before_items EXCEPT SELECT id FROM public.radar_items)
  UNION ALL (SELECT id FROM public.radar_items EXCEPT SELECT id FROM before_items)) x);
SELECT 'same-content:' || (SELECT count(*) = 0 FROM before_items b JOIN public.radar_items i USING (id)
  WHERE (b.data - 'history' - 'status') IS DISTINCT FROM (i.data - 'history' - 'status'));
SELECT 'adopt-back:' || (data->>'ring') FROM public.radar_items WHERE id = 'd4';
SELECT 'sections-back:' || (value->0->>'name') FROM public.radar_config WHERE key = 'categories';
ROLLBACK;`;

describe.skipIf(!isolated)("backup restore drill", () => {
  test("restore brings back exactly what was backed up; a failed restore changes nothing", async () => {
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
    expect(err).not.toContain("failure-not-raised");
    for (const line of [
      "snapshot-count:true",
      "damaged:7",
      "after-failed-restore:7",
      "restore:true",
      "same-ids:true",
      "same-content:true",
      "adopt-back:adopt",
      "sections-back:Tools",
    ])
      expect(out).toContain(line);
  });
});
