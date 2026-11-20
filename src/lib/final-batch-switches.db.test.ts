import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw Error("final batch switch test requires isolated PostgreSQL");

function run(body: string) {
  const r = Bun.spawnSync(
    ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", `BEGIN; ${body}; ROLLBACK;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  return { ok: r.exitCode === 0, out: r.stdout.toString(), err: r.stderr.toString() };
}
const flag = (key: string, on: boolean) =>
  `INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES('${key}',${on},'everyone','test')
   ON CONFLICT(key) DO UPDATE SET enabled=${on}`;
const VIEW = `INSERT INTO public.saved_views(owner_id,name,team,filters,shared)
  VALUES(gen_random_uuid(),'t','', '{}'::jsonb, false)`;

test("saved views: writes refused when the switch is off", () => {
  const r = run(`${flag("saved_views", false)}; ${VIEW}`);
  expect(r.ok).toBe(false);
  expect(r.err).toContain("feature_disabled");
});
test("saved views: dashboard off also refuses writes", () => {
  expect(run(`${flag("saved_views", true)}; ${flag("dashboard", false)}; ${VIEW}`).ok).toBe(false);
});
test("saved views: writes allowed when on", () => {
  expect(run(`${flag("saved_views", true)}; ${flag("dashboard", true)}; ${VIEW}`).ok).toBe(true);
});
test("new switches are registered with their parents", () => {
  const r = run(`SELECT string_agg(key||'='||array_to_string(depends_on,','), ';' ORDER BY key)
    FROM public.feature_registry_defaults WHERE key IN ('ai_insights','saved_views')`);
  expect(r.out).toContain("ai_insights=ai;saved_views=dashboard");
});
test("retired switches are absent from the registry defaults", () => {
  const r = run(`SELECT count(*) FROM public.feature_registry_defaults
    WHERE key IN ('editions','whats_new','board_review','email_server')`);
  expect(r.out.trim().split("\n")).toContain("0");
});
test("no secret can be stored in AI provider or email server settings", () => {
  expect(
    run(`INSERT INTO public.ai_provider_settings(id,api_key) VALUES(1,'sk-secret')
    ON CONFLICT(id) DO UPDATE SET api_key='sk-secret'`).ok,
  ).toBe(false);
  expect(
    run(`INSERT INTO public.email_server_settings(id,password) VALUES(true,'pw')
    ON CONFLICT(id) DO UPDATE SET password='pw'`).ok,
  ).toBe(false);
});
test("retired edition functions are not executable by signed-in users", () => {
  const r = run(`SELECT count(*) FROM (VALUES
    ('public.radar_create_draft(text,date,text)'),('public.radar_discard_draft(uuid)'),
    ('public.radar_publish(uuid)'),('public.radar_set_current_edition(uuid,text)'),
    ('public.release_note_act(uuid,text,jsonb,integer,text)')) f(sig)
    WHERE has_function_privilege('authenticated', sig, 'EXECUTE')
       OR has_function_privilege('anon', sig, 'EXECUTE')`);
  expect(r.out.trim().split("\n")).toContain("0");
});
