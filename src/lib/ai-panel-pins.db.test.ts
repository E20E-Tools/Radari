import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Per-person pins for shared AI panels (drizzle/migrations/0160_ai_dashboard_panel_pins.sql, review
// 2026-11-27 L5) on top of the panels table (0156), inside one rolled-back transaction. Run alone:
//   bun run test:db:current src/lib/ai-panel-pins.db.test.ts
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const panels = read("../../drizzle/migrations/0156_ai_view_builder.sql");
const staged = read("../../drizzle/migrations/0160_ai_dashboard_panel_pins.sql");

const A = "a8d00000-0000-4000-8000-000000000001"; // admin, shares a panel
const E = "a8d00000-0000-4000-8000-000000000002"; // editor
const V = "a8d00000-0000-4000-8000-000000000003"; // viewer
const as = (u: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${u}","role":"authenticated","aal":"aal2"}',true);`;
const SPEC = `'{"version":1,"kind":"dashboard","title":"Rings","blocks":[{"title":"Per ring"}]}'::jsonb`;
const panel = (title: string) =>
  `(SELECT id FROM public.ai_dashboard_panels WHERE title='${title}')`;
const pin = (title: string, pinned: boolean) =>
  `INSERT INTO public.ai_dashboard_panel_pins(panel_id, pinned) VALUES (${panel(title)}, ${pinned})
   ON CONFLICT (panel_id, user_id) DO UPDATE SET pinned = excluded.pinned`;
const tryq = (label: string, sql: string) => `SELECT '${label}:' || pg_temp.try($q$${sql}$q$);`;
const count = (label: string, sql: string) => `SELECT '${label}:' || (${sql});`;

const SQL = String.raw`
BEGIN;
SET LOCAL client_min_messages = warning;
CREATE FUNCTION pg_temp.try(_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN EXECUTE _sql; RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN 'error ' || SQLSTATE || ' ' || SQLERRM; END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.try(text) TO authenticated, anon;
INSERT INTO auth.users(id, email) VALUES
  ('${A}','pin-admin@example.invalid'), ('${E}','pin-editor@example.invalid'), ('${V}','pin-viewer@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor'), ('${V}','viewer')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
${panels}
${staged}
-- Applying twice changes nothing (idempotent).
${staged}
SELECT 'rls:' || relrowsecurity FROM pg_class WHERE oid = 'public.ai_dashboard_panel_pins'::regclass;
SELECT 'anon-grant:' || has_table_privilege('anon','public.ai_dashboard_panel_pins','SELECT');
${as(A)}
SELECT public.feature_flag_set('[{"key":"ai","enabled":true,"audience":"everyone"},{"key":"ai_dashboard_builder","enabled":true,"audience":"signed_in"}]'::jsonb, 'Rehearsal enable') IS NOT NULL;
INSERT INTO public.ai_dashboard_panels(title, spec, shared) VALUES ('Team rings', ${SPEC}, true);
INSERT INTO public.ai_dashboard_panels(title, spec) VALUES ('Admin private', ${SPEC});
RESET ROLE;
${as(E)}
INSERT INTO public.ai_dashboard_panels(title, spec) VALUES ('Editor private', ${SPEC});
${tryq("editor-unpins-shared", pin("Team rings", false))}
${tryq("editor-pins-own-private", pin("Editor private", true))}
${tryq("editor-pins-admin-private", pin("Admin private", true))}
${tryq("editor-pin-for-viewer", `INSERT INTO public.ai_dashboard_panel_pins(panel_id, user_id, pinned) VALUES (${panel("Team rings")}, '${V}', false)`)}
${count("editor-sees-pins", "SELECT count(*) FROM public.ai_dashboard_panel_pins")}
${tryq("editor-moves-pin", `UPDATE public.ai_dashboard_panel_pins SET user_id='${V}', pinned=true`)}
${count("editor-pin-still-own", `SELECT count(*) FROM public.ai_dashboard_panel_pins WHERE user_id='${E}' AND pinned`)}
RESET ROLE;
${as(V)}
${count("viewer-sees-editor-pins", "SELECT count(*) FROM public.ai_dashboard_panel_pins")}
${tryq("viewer-keeps-shared", pin("Team rings", true))}
WITH d AS (DELETE FROM public.ai_dashboard_panel_pins WHERE user_id='${E}' RETURNING 1)
  SELECT 'viewer-deletes-editor-pin:' || count(*) FROM d;
RESET ROLE;
${as(A)}
${tryq("admin-unpins-own-shared", pin("Team rings", false))}
${count("shared-row-still-pinned", "SELECT count(*) FROM public.ai_dashboard_panels WHERE title='Team rings' AND pinned")}
SELECT public.feature_flag_set('[{"key":"ai_dashboard_builder","enabled":false,"audience":"signed_in"}]'::jsonb, 'Rehearsal off') IS NOT NULL;
RESET ROLE;
${as(V)}
${tryq("off-write", pin("Team rings", false))}
RESET ROLE;
${as(A)}
SELECT public.feature_flag_set('[{"key":"ai_dashboard_builder","enabled":true,"audience":"signed_in"}]'::jsonb, 'Rehearsal on') IS NOT NULL;
DELETE FROM public.ai_dashboard_panels WHERE title='Team rings';
RESET ROLE;
${count("cascade-left", `SELECT count(*) FROM public.ai_dashboard_panel_pins`)}
SET LOCAL ROLE anon;
${tryq("anon-read", "SELECT * FROM public.ai_dashboard_panel_pins")}
RESET ROLE;
ROLLBACK;
`;

describe.skipIf(!isolated)("per-person pins for shared AI panels (0160, L5)", () => {
  test("each person pins shared panels for themself only", async () => {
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
    const lines = out.split(/\r?\n/).filter((l) => /^[a-z-]+:/.test(l)); // psql on Windows: \r\n
    const get = (k: string) => lines.find((l) => l.startsWith(`${k}:`))?.slice(k.length + 1);
    expect(get("rls")).toBe("true");
    expect(get("anon-grant")).toBe("false");
    expect(get("editor-unpins-shared")).toBe("ok");
    expect(get("editor-pins-own-private")).toContain("row-level security"); // private: use the row
    expect(get("editor-pins-admin-private")).toContain("row-level security"); // cannot see it
    expect(get("editor-pin-for-viewer")).toContain("row-level security");
    expect(get("editor-sees-pins")).toBe("1");
    expect(get("editor-moves-pin")).toBe("ok"); // trigger keeps the person and panel
    expect(get("editor-pin-still-own")).toBe("1");
    expect(get("viewer-sees-editor-pins")).toBe("0");
    expect(get("viewer-keeps-shared")).toBe("ok");
    expect(get("viewer-deletes-editor-pin")).toBe("0");
    expect(get("admin-unpins-own-shared")).toBe("ok");
    expect(get("shared-row-still-pinned")).toBe("1"); // the default for everyone else is unchanged
    expect(get("off-write")).toContain("feature");
    expect(get("cascade-left")).toBe("0");
    expect(get("anon-read")).toContain("permission denied");
  });
});
