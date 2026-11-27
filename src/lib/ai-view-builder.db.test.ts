import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

// Staged AI report/dashboard builder (drizzle/migrations/0156_ai_view_builder.sql) rehearsed on the
// current schema inside one rolled-back transaction. Run alone:
//   bun run test:db:current src/lib/ai-view-builder.db.test.ts
const staged = readFileSync(
  new URL("../../drizzle/migrations/0156_ai_view_builder.sql", import.meta.url),
  "utf8",
);

const A = "a7d00000-0000-4000-8000-000000000001"; // admin
const E = "a7d00000-0000-4000-8000-000000000002"; // editor
const V = "a7d00000-0000-4000-8000-000000000003"; // viewer
const as = (u: string) =>
  `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${u}","role":"authenticated","aal":"aal2"}',true);`;
const SPEC = `'{"version":1,"kind":"dashboard","title":"Rings","blocks":[{"title":"Per ring"}]}'::jsonb`;
const ins = (title: string, extra = "", spec = SPEC) =>
  `INSERT INTO public.ai_dashboard_panels(title, spec${extra ? ", " + extra.split("=")[0] : ""}) VALUES ('${title}', ${spec}${extra ? ", " + extra.split("=")[1] : ""})`;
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
  ('${A}','view-admin@example.invalid'), ('${E}','view-editor@example.invalid'),
  ('${V}','view-viewer@example.invalid')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_roles(user_id, role) VALUES ('${A}','admin'), ('${E}','editor'), ('${V}','viewer')
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
${staged}
-- Applying twice changes nothing (idempotent).
${staged}
SELECT 'registry:' || count(*) FROM public.feature_registry
  WHERE key IN ('ai_report_builder','ai_dashboard_builder') AND NOT core AND NOT default_on
    AND depends_on = ARRAY['ai'] AND depends_on_any = '{}';
SELECT 'flags-off:' || count(*) FROM public.feature_flags
  WHERE key IN ('ai_report_builder','ai_dashboard_builder') AND NOT enabled;
SELECT 'report-audience:' || audience FROM public.feature_flags WHERE key = 'ai_report_builder';
SELECT 'definer-path:' || count(*) FROM pg_proc
  WHERE proname IN ('ai_dashboard_panels_limit','ai_dashboard_panels_audit') AND prosecdef
    AND proconfig::text LIKE '%pg_temp%';
${as(E)}
${tryq("off-insert", ins("Off"))}
RESET ROLE;
${as(A)}
SELECT public.feature_flag_set('[{"key":"ai","enabled":true,"audience":"everyone"},{"key":"ai_dashboard_builder","enabled":true,"audience":"signed_in"}]'::jsonb, 'Rehearsal enable') IS NOT NULL;
${tryq("admin-shared", ins("Team rings", "shared=true"))}
RESET ROLE;
${as(E)}
${tryq("editor-own", ins("My rings"))}
${tryq("editor-share", ins("Sneaky", "shared=true"))}
${tryq("editor-for-admin", ins("Other", `owner_id='${A}'`))}
${tryq("bad-spec", ins("Bad", "", `'{"version":1,"kind":"report","title":"x","blocks":[{}]}'::jsonb`))}
${tryq("no-blocks", ins("Bad", "", `'{"version":1,"kind":"dashboard","title":"x","blocks":[]}'::jsonb`))}
${tryq("long-title", ins("x".repeat(121)))}
${count("editor-sees", "SELECT count(*) FROM public.ai_dashboard_panels")}
${tryq("editor-owner-change", `UPDATE public.ai_dashboard_panels SET owner_id='${A}', pinned=false WHERE title='My rings'`)}
${count("still-mine", `SELECT count(*) FROM public.ai_dashboard_panels WHERE title='My rings' AND owner_id='${E}' AND NOT pinned`)}
WITH u AS (UPDATE public.ai_dashboard_panels SET pinned=false WHERE title='Team rings' RETURNING 1)
  SELECT 'editor-unshare-admin:' || count(*) FROM u;
WITH d AS (DELETE FROM public.ai_dashboard_panels WHERE title='Team rings' RETURNING 1)
  SELECT 'editor-delete-admin:' || count(*) FROM d;
DO $$ BEGIN FOR i IN 1..23 LOOP
  INSERT INTO public.ai_dashboard_panels(title, spec) VALUES ('Bulk ' || i, '{"version":1,"kind":"dashboard","title":"B","blocks":[{}]}'::jsonb);
END LOOP; END $$;
${tryq("limit", ins("One too many"))}
RESET ROLE;
${as(V)}
${count("viewer-sees", "SELECT count(*) FROM public.ai_dashboard_panels")}
${count("viewer-sees-shared", "SELECT count(*) FROM public.ai_dashboard_panels WHERE shared")}
RESET ROLE;
${as(A)}
${count("admin-sees-private", `SELECT count(*) FROM public.ai_dashboard_panels WHERE owner_id='${E}'`)}
SELECT 'audit:' || count(*) FROM public.admin_activity WHERE action = 'shared_ai_panel.insert' AND target = 'Team rings';
SELECT public.feature_flag_set('[{"key":"ai_dashboard_builder","enabled":false,"audience":"signed_in"}]'::jsonb, 'Rehearsal off') IS NOT NULL;
RESET ROLE;
${as(E)}
${tryq("off-delete", "DELETE FROM public.ai_dashboard_panels WHERE title='My rings'")}
${count("kept-when-off", `SELECT count(*) FROM public.ai_dashboard_panels WHERE owner_id='${E}'`)}
RESET ROLE;
SET LOCAL ROLE anon;
${tryq("anon-read", "SELECT * FROM public.ai_dashboard_panels")}
RESET ROLE;
ROLLBACK;
`;

describe.skipIf(!isolated)("AI dashboard panels (staged)", () => {
  test("switches install off; panels are owner-only, admin-shared, limited and feature-gated", async () => {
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
    expect(get("registry")).toBe("2");
    expect(get("flags-off")).toBe("2");
    expect(get("report-audience")).toBe("admins");
    expect(get("definer-path")).toBe("2");
    expect(get("off-insert")).toContain("feature");
    expect(get("admin-shared")).toBe("ok");
    expect(get("editor-own")).toBe("ok");
    expect(get("editor-share")).toContain("row-level security");
    expect(get("editor-for-admin")).toContain("row-level security");
    expect(get("bad-spec")).toContain("ai_dashboard_panels_spec_check");
    expect(get("no-blocks")).toContain("ai_dashboard_panels_spec_check");
    expect(get("long-title")).toContain("ai_dashboard_panels_title_check");
    expect(get("editor-sees")).toBe("2"); // own + admin-shared
    expect(get("editor-owner-change")).toBe("ok");
    expect(get("still-mine")).toBe("1");
    expect(get("editor-unshare-admin")).toBe("0");
    expect(get("editor-delete-admin")).toBe("0");
    expect(get("limit")).toContain("panel_limit");
    expect(get("viewer-sees")).toBe("1");
    expect(get("viewer-sees-shared")).toBe("1");
    expect(get("admin-sees-private")).toBe("0");
    expect(get("audit")).toBe("1");
    expect(get("off-delete")).toContain("feature");
    expect(get("kept-when-off")).toBe("24");
    expect(get("anon-read")).toContain("permission denied");
  });
});
