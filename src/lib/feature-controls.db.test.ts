import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isDisposableDatabase } from "../../scripts/disposable-db";
import { FEATURES as ALL_FEATURES } from "./features";
if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");
// Switches staged in supabase/pending/, or applied in migrations newer than the schema snapshot,
// are not in the snapshot yet. Their registry rows are added inside each rolled-back transaction,
// so those keys are checked against FEATURES too. Raise SNAPSHOT_MIGRATION when the current
// snapshot (supabase/tests/schema-current.sql) is refreshed.
const SNAPSHOT_MIGRATION = 155;
const pendingDir = new URL("../../supabase/pending/", import.meta.url);
const migrationsDir = new URL("../../drizzle/migrations/", import.meta.url);
const sources = [
  ...(existsSync(pendingDir) ? readdirSync(pendingDir) : [])
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => new URL(f, pendingDir)),
  ...readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql") && Number(f.slice(0, 4)) > SNAPSHOT_MIGRATION)
    .sort()
    .map((f) => new URL(f, migrationsDir)),
];
const stagedRegistry = sources
  .flatMap(
    (u) => readFileSync(u, "utf8").match(/INSERT INTO public\.feature_registry\b[^;]*;/g) ?? [],
  )
  .join("\n");
const user = "a1560000-0000-4000-8000-000000000001";
const suggestion = "a1560000-0000-4000-8000-000000000002";
const setup = `INSERT INTO auth.users(id,email) VALUES('${user}','feature-controls@local.invalid'); UPDATE public.user_roles SET role='admin' WHERE user_id='${user}';`;
const auth = `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"sub":"${user}","role":"authenticated","aal":"aal2"}',true);`;
async function run(body: string) {
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", `BEGIN; ${stagedRegistry} ${body}; ROLLBACK;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0) throw new Error(err);
  return out.trim().split(/\r?\n/).at(-1);
}
/**
 * Keys registered only by SQL the snapshot does not contain yet (staged files and newer
 * migrations). Registered in code, they stay pending until their rows exist
 * (docs/agents/features.md), so these checks skip them while the database has no row.
 */
function stagedFeatureKeys(): Set<string> {
  const keys = new Set<string>();
  for (const u of sources) {
    const sql = readFileSync(u, "utf8");
    for (const stmt of sql.matchAll(/INSERT INTO public\.feature_registry\s*\([^;]*;/gi))
      for (const m of stmt[0].matchAll(/\(\s*'([a-z0-9_]+)'\s*,\s*(?:true|false)\s*,/gi))
        keys.add(m[1]!);
  }
  return keys;
}
const installed = new Set(
  (
    await run("SELECT coalesce(string_agg(key, ','), '') FROM public.feature_registry_defaults")
  )?.split(",") ?? [],
);
const staged = stagedFeatureKeys();
const FEATURES = ALL_FEATURES.filter((f) => installed.has(f.key) || !staged.has(f.key));
test("staged features are pending only while their SQL is not applied", () => {
  const pending = ALL_FEATURES.filter((f) => !installed.has(f.key)).map((f) => f.key);
  // Every key missing from the database must come from a staged file, never be forgotten.
  expect(pending.filter((k) => !staged.has(k))).toEqual([]);
  // Staged switches start off, so a missing row never hides a service that should be on.
  expect(ALL_FEATURES.filter((f) => pending.includes(f.key) && f.defaultOn)).toEqual([]);
});
test("every current feature matches database defaults, core and dependencies", async () => {
  const expected = FEATURES.map((f) => ({
    key: f.key,
    core: !!f.core,
    default_on: f.defaultOn,
    depends_on: f.dependsOn ?? [],
    depends_on_any: f.dependsOnAny ?? [],
  })).sort((a, b) => a.key.localeCompare(b.key));
  expect(
    JSON.parse(
      (await run(
        "SELECT jsonb_agg(to_jsonb(r) ORDER BY key) FROM public.feature_registry_defaults r",
      )) ?? "null",
    ),
  ).toEqual(expected);
});
test("every non-core switch disables and restores while data and unrelated services remain", async () => {
  const keys = FEATURES.filter((f) => !f.core)
    .map((f) => `'${f.key}'`)
    .join(",");
  expect(
    await run(`${setup}
    INSERT INTO public.demo_snapshots(note,item_count,data) VALUES('retained',0,'{}');
    CREATE TEMP TABLE prior AS SELECT to_jsonb(d) row FROM public.demo_snapshots d;
    ${auth}
    DO $$ DECLARE k text; BEGIN
      FOREACH k IN ARRAY ARRAY[${keys}] LOOP
        PERFORM public.feature_flag_set(jsonb_build_array(jsonb_build_object('key',k,'enabled',false,'audience','everyone')),'Isolated disable');
        IF public.feature_allowed(k,'${user}') THEN RAISE EXCEPTION 'feature_still_enabled:%',k; END IF;
        IF NOT public.feature_allowed('radar_home','${user}') OR NOT public.feature_allowed('settings_access','${user}') THEN RAISE EXCEPTION 'core_disrupted'; END IF;
        IF k<>'compare' AND NOT public.feature_allowed('compare','${user}') THEN RAISE EXCEPTION 'unrelated_compare_disrupted:%',k; END IF;
        PERFORM public.feature_flag_set(jsonb_build_array(jsonb_build_object('key',k,'enabled',true,'audience','everyone')),'Isolated restore');
        IF NOT public.feature_allowed(k,'${user}') THEN RAISE EXCEPTION 'feature_not_restored:%',k; END IF;
      END LOOP;
    END $$;
    RESET ROLE; SELECT (SELECT row FROM prior)=(SELECT to_jsonb(d) FROM public.demo_snapshots d)`),
  ).toBe("t");
});
const draft = `INSERT INTO public.ai_suggestions(id,kind,content,model,provider_host,prompt_version,created_by) VALUES('${suggestion}','monthly_candidates','{}','local/model','local.invalid','local','${user}');`;
test("monthly generation off still allows active admin to review retained suggestions", async () => {
  expect(
    await run(`${setup} ${draft}
    INSERT INTO public.feature_flags(key,enabled) VALUES('ai_monthly_review',false);
    ${auth} SELECT public.ai_suggestion_review_item('${suggestion}','c:tool','dismissed');
    RESET ROLE; SELECT item_status='{"c:tool":"dismissed"}'::jsonb FROM public.ai_suggestions WHERE id='${suggestion}'`),
  ).toBe("t");
});
test("AI Suggest off denies direct decisions with no draft change", async () => {
  expect(
    await run(`${setup} ${draft}
    INSERT INTO public.feature_flags(key,enabled) VALUES('ai_analyst',false);
    ${auth} DO $$ BEGIN PERFORM public.ai_suggestion_review_item('${suggestion}','c:tool','dismissed'); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'feature_disabled' THEN RAISE; END IF; END $$;
    RESET ROLE; SELECT item_status='{}'::jsonb FROM public.ai_suggestions WHERE id='${suggestion}'`),
  ).toBe("t");
});
test("Demo switch off blocks capture and reads but retains snapshots", async () => {
  expect(
    await run(`${setup}
    INSERT INTO public.demo_snapshots(note,item_count,data) VALUES('retained',0,'{}');
    INSERT INTO public.feature_flags(key,enabled) VALUES('demo_data',false);
    ${auth} DO $$ BEGIN PERFORM public.demo_snapshot_capture('denied'); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'feature_disabled' THEN RAISE; END IF; END $$;
    CREATE TEMP TABLE visible AS SELECT count(*) n FROM public.demo_snapshots;
    RESET ROLE; SELECT (SELECT n=0 FROM visible) AND (SELECT count(*)=1 FROM public.demo_snapshots)`),
  ).toBe("t");
});
test("editors still cannot decide under the separated review gate", async () => {
  expect(
    await run(`${setup.replace("role='admin'", "role='editor'")} ${auth}
    DO $$ BEGIN PERFORM public.ai_suggestion_review_item('${suggestion}','c:tool','dismissed'); RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'forbidden' THEN RAISE; END IF; END $$;
    RESET ROLE; SELECT count(*)=0 FROM public.ai_suggestions`),
  ).toBe("t");
});
