// Runs the database permission tests against a throwaway local Postgres built from the committed schema snapshot.
// Usage: bun run test:db   (refresh snapshot first with: bun run test:db:snapshot)
import { stopStrayDevServers } from "./stray-dev-servers";
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { portableSnapshot } from "./portable-snapshot";
import { CURRENT_TESTS } from "./db-current-tests";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localTestEnvironment } from "./test-environment";

const root = join(import.meta.dir, "..");
const snapshot = join(root, "supabase/tests/schema.sql");
const stub = join(root, "supabase/tests/auth-stub.sql");
const triggers = join(root, "supabase/tests/auth-triggers.sql");
if (!existsSync(snapshot)) {
  console.error("Missing supabase/tests/schema.sql — run `bun run test:db:snapshot` first.");
  process.exit(1);
}

// Rehearsals that only run when named explicitly, each on its own throwaway database.
const SEPARATE_REHEARSALS =
  /(?:perm-tables-least-privilege|review-batch1-browser|review-batch2-browser|feature-controls|feature-controls-browser|loading-performance|ai-suggest-permissions|ai-trends|technology-policy(?:-browser)?|admin-action-approval|identity-concurrency|identity-account-flow|signup-confirmation|signup-concurrency|security-settings|security-settings-browser|r16-arabic-cleanup|r18-member-stats|r21-item-discussion|r21-discussion-browser|r22-team-usage|r22-browser|r11-role-privacy|r10-least-privilege|teams-read-boundary|r24-retention|retention-alignment|e2e-security|demo-import|requests-flow|committee-flow-browser|committee-flow|request-committee-outcome|perm-foundation|perm-server-enforcement|perm-roles-browser|perm-admin-ui-browser|settings-browser|settings-shell-audit-browser|customer-ux-browser|customer-ux-review-browser|request-workspace|request-apply-lockdown|radar-relations-public|adopt-flow|adopt-flow-browser|adopt-request-notify|backup-restore-drill|adopt-security-recheck|escalation-cleanup|ticketing-chat)\.db\.test\.ts$/;
// Default-suite members that need their own throwaway database: they load a migration the
// shared baseline must not carry (0091) or drive a stateful browser fixture. The default run
// gives each one a fresh database so suites never share state or setup.
const OWN_DATABASE =
  /(?:review-date-sync|evaluation-reminder|batch-e-insights|insights-browser|batch-f-requests-teams|batch-f-browser|batch-g-committee|batch-g-part2|batch-g-part3|batch-g3-browser|batch-g-browser|batch-g2-browser|adoption-browser|design-theme-public|design-theme-save-browser|login-style-public|arabic-enabled-public|review-batch3-browser|home-layout(?:-browser|-visual-font)?|about-app|editor-acceptance|review-1117-hardening|improvement-batch1|history-date-parsing|english-only-browser|version-notice-browser|review-followup-browser)\.db\.test\.ts$/;

if (Bun.argv.length <= 2) {
  // Forward slashes on every platform: on Windows the glob gives "src\lib\x", which matched no
  // CURRENT_TESTS entry, so all 47 current-schema files ran on the older snapshot (2 Dec 2026).
  const all = [...new Bun.Glob("src/lib/*.db.test.ts").scanSync(root)]
    .map((f) => f.replaceAll("\\", "/"))
    .sort();
  // Files that target today's schema belong to test:db:current, not this older snapshot.
  const current = new Set(CURRENT_TESTS);
  const shared = all.filter(
    (f) => !SEPARATE_REHEARSALS.test(f) && !OWN_DATABASE.test(f) && !current.has(f),
  );
  const allRuns = [shared, ...all.filter((f) => OWN_DATABASE.test(f)).map((f) => [f])];
  // CI splits the default run across jobs with RADAR_DB_SHARD=<index>/<count> (1-based). Runs are
  // placed longest first on the least-loaded shard, using rough CI minutes (unlisted runs count 1),
  // so every run lands in exactly one shard and the slow browser runs never share one. Unset means
  // every run, as before.
  const shardSpec = process.env["RADAR_DB_SHARD"];
  const shardMatch = shardSpec ? /^(\d+)\/(\d+)$/.exec(shardSpec) : null;
  if (shardSpec && (!shardMatch || +shardMatch[1] < 1 || +shardMatch[1] > +shardMatch[2])) {
    console.error(`RADAR_DB_SHARD must look like 1/3, got "${shardSpec}"`);
    process.exit(1);
  }
  const ciMinutes: Record<string, number> = {
    "src/lib/home-layout-visual-font.db.test.ts": 20,
    "src/lib/design-theme-save-browser.db.test.ts": 9,
    "src/lib/editor-acceptance.db.test.ts": 7,
    "src/lib/home-layout-browser.db.test.ts": 5,
    "src/lib/review-followup-browser.db.test.ts": 3,
    "src/lib/review-batch3-browser.db.test.ts": 3,
    "src/lib/insights-browser.db.test.ts": 2,
    "src/lib/version-notice-browser.db.test.ts": 2,
    "src/lib/adoption-browser.db.test.ts": 2,
    "src/lib/batch-f-browser.db.test.ts": 2,
  };
  const weight = (run: string[]) =>
    run.length === 1 ? (ciMinutes[run[0].replaceAll("\\", "/")] ?? 1) : 2;
  let runs = allRuns;
  if (shardMatch) {
    const load = Array.from({ length: +shardMatch[2] }, () => 0);
    const order = allRuns
      .map((run, i) => ({ run, i }))
      .sort((a, b) => weight(b.run) - weight(a.run));
    const mine = new Set<number>();
    for (const { run, i } of order) {
      const target = load.indexOf(Math.min(...load));
      load[target] += weight(run);
      if (target === +shardMatch[1] - 1) mine.add(i);
    }
    runs = allRuns.filter((_, i) => mine.has(i));
  }
  if (shardMatch) console.log(`(shard ${shardSpec}: ${runs.length} of ${allRuns.length} runs)`);
  // Local re-runs: RADAR_DB_ONLY=shared,home-layout runs only the runs whose name contains one of
  // these words ("shared" is the shared-baseline run; others match the file path).
  const only = (process.env["RADAR_DB_ONLY"] ?? "").split(",").filter(Boolean);
  if (only.length) {
    const name = (run: string[]) => (run.length === 1 ? run[0] : "shared baseline");
    runs = runs.filter((run) => only.some((w) => name(run).includes(w)));
    console.log(`(RADAR_DB_ONLY=${only.join(",")}: ${runs.map(name).join(", ") || "nothing"})`);
    if (!runs.length) process.exit(1);
  }
  const failed: string[] = [];
  for (const run of runs) {
    console.log(
      `\n=== test:db run (${run.length === 1 ? run[0] : `shared baseline, ${run.length} files`}) ===`,
    );
    const child = Bun.spawn(["bun", "scripts/db-test.ts", ...run], {
      cwd: root,
      stdout: "inherit",
      stderr: "inherit",
    });
    if ((await child.exited) !== 0) failed.push(run.length === 1 ? run[0] : "shared baseline");
  }
  console.log(
    failed.length
      ? `\ntest:db failed: ${failed.join(", ")}`
      : `\ntest:db: all ${runs.length} runs passed`,
  );
  process.exit(failed.length ? 1 : 0);
}

const dir = mkdtempSync(join(tmpdir(), "radar-db-"));
const port = String(55000 + Math.floor(Math.random() * 900));
const env = {
  ...localTestEnvironment(process.env),
  // Pin the locale the throwaway cluster is built with: initdb refuses to start when the
  // host's LANG names locale data that is not actually installed (e.g. en_US.UTF-8 in a
  // container without that locale archive). C.utf8 is built into glibc on every runner.
  LANG: "C.utf8",
  LC_ALL: "C.utf8",
  PGHOST: dir,
  PGPORT: port,
  PGUSER: "postgres",
  PGDATABASE: "postgres",
  PGPASSWORD: "",
  PGSSLMODE: "disable",
  PGCLIENTENCODING: "UTF8",
  RADAR_DISPOSABLE_DB: dir,
};

// Postgres refuses to run as root (e.g. in containers); run the server as uid 1000 then.
const asServer = (cmd: string[]) =>
  process.getuid?.() === 0
    ? ["setpriv", "--reuid=1000", "--regid=1000", "--clear-groups", ...cmd]
    : cmd;

function sh(cmd: string[], extraEnv = env) {
  const r = Bun.spawnSync(cmd, { env: extraEnv, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) {
    throw new Error(`${cmd.join(" ")} failed:\n${r.stderr.toString()}${r.stdout.toString()}`);
  }
  return r.stdout.toString();
}

// The server started by pg_ctl inherits pg_ctl's stdout/stderr. With pipes, Windows never reports
// end-of-file while the server runs, so start it with output ignored and show the server log on failure.
function startServer(cmd: string[]) {
  const r = Bun.spawnSync(asServer(cmd), { env, stdout: "ignore", stderr: "ignore" });
  if (r.exitCode !== 0) {
    const log = join(dir, "log");
    throw new Error(
      `${cmd.join(" ")} failed:
${existsSync(log) ? readFileSync(log, "utf8").slice(-2000) : ""}`,
    );
  }
}

let code = 1;
try {
  if (process.getuid?.() === 0) sh(["chown", "1000:1000", dir]);
  // Windows has no "C.utf8" locale, so initdb would pick the WIN1252 code page; ask for UTF-8 there.
  const utf8 = process.platform === "win32" ? ["-E", "UTF8", "--locale=C"] : [];
  sh(
    asServer([
      "initdb",
      "-D",
      join(dir, "data"),
      "-U",
      "postgres",
      "-A",
      "trust",
      "--no-sync",
      ...utf8,
    ]),
  );
  startServer([
    "pg_ctl",
    "-D",
    join(dir, "data"),
    "-o",
    `-p ${port} -k ${dir} -c listen_addresses= -c fsync=off`,
    "-l",
    join(dir, "log"),
    "-w",
    "start",
  ]);
  // The snapshot was dumped by PostgreSQL 17. Two lines are 17-only and change nothing the tests
  // check: the `transaction_timeout` session setting and the MAINTAIN table privilege. Strip them so
  // the suite runs on the PostgreSQL 16 tools local machines and CI images have.
  const portable = join(dir, "schema-portable.sql");
  writeFileSync(portable, portableSnapshot(readFileSync(snapshot, "utf8")));
  for (const f of [stub, portable, triggers]) {
    sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", f]);
  }
  // The snapshot also predates demo snapshots; keep the expected RPCs in the fixture
  // by applying their original migration only to this throwaway database.
  // The old snapshot carries blanket table defaults. New fixture tables must use
  // the original migration's explicit grants, not inherit those obsolete grants.
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-c",
    "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated",
  ]);
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-f",
    join(root, "drizzle/migrations/0033_demo_data_snapshots.sql"),
  ]);
  // The committed snapshot predates R01. Apply the exact grant-only migration;
  // do not rewrite the restored snapshot or re-run earlier migrations.
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-f",
    join(root, "drizzle/migrations/0038_r01_internal_function_execute_permissions.sql"),
  ]);
  // Registry values are schema-defined; the structure-only snapshot does not carry their backfill.
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-f",
    join(root, "drizzle/migrations/0039_r02_no_direct_radar_writes.sql"),
  ]);
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-c",
    "INSERT INTO public.feature_registry SELECT * FROM public.feature_registry_defaults ON CONFLICT(key) DO NOTHING",
  ]);
  // The snapshot predates the branding logo rules (0082). Apply that exact migration on a
  // minimal storage.objects stand-in so its policies load; the auth stub has no storage schema.
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-c",
    "CREATE SCHEMA IF NOT EXISTS storage; CREATE TABLE IF NOT EXISTS storage.objects (bucket_id text, name text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY",
  ]);
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-f",
    join(root, "drizzle/migrations/0082_branding_logo_storage.sql"),
  ]);
  // Browser flow rehearsals drive the real submit/apply functions, which need 0085 (owner
  // eligibility) that the committed snapshot predates. Load it before 0096/0097,
  // which redefine some of its functions (e.g. submit_technology_request).
  if (
    Bun.argv
      .slice(2)
      .some((f) =>
        /(?:requests-flow|committee-flow-browser|committee-flow|request-committee-outcome|batch-f-requests-teams|batch-f-browser|batch-g-committee|batch-g-part2|batch-g-part3|batch-g3-browser|batch-g-browser|batch-g2-browser|perm-foundation|perm-server-enforcement|perm-roles-browser|perm-admin-ui-browser|settings-browser)\.db\.test\.ts$/.test(
          f,
        ),
      )
  ) {
    const has = sh([
      "psql",
      "-At",
      "-c",
      "select to_regprocedure('public.request_owner_eligible(uuid)') is not null",
    ]).trim();
    // 0085 calls r11_may_inspect; load only that self-contained helper from 0045 (the first
    // statement block), never 0045's other redefinitions that later migrations superseded.
    const r11 = readFileSync(join(root, "drizzle/migrations/0045_r11_role_privacy.sql"), "utf8");
    const helper = r11.slice(0, r11.indexOf("TO service_role;") + "TO service_role;".length);
    if (has !== "t") sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-c", helper]);
    if (has !== "t")
      sh([
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-f",
        join(root, "drizzle/migrations/0085_request_apply_lockdown.sql"),
      ]);
  }
  // Committee rebuild (0096): the snapshot predates it, so apply that exact migration once.
  {
    const file = join(root, "drizzle/migrations/0096_committee_rebuild.sql");
    const has = sh([
      "psql",
      "-At",
      "-c",
      "select to_regclass('public.committee_votes') is not null",
    ]).trim();
    if (has !== "t") sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", file]);
  }
  // Requests rebuild (0097): edit/remove types, owner withdraw/edit; apply once after 0096.
  {
    const has = sh([
      "psql",
      "-At",
      "-c",
      "select to_regprocedure('public.request_withdraw(uuid,text,integer)') is not null",
    ]).trim();
    if (has !== "t")
      sh([
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-f",
        join(root, "drizzle/migrations/0097_requests_rebuild.sql"),
      ]);
  }
  const args = Bun.argv.slice(2);
  // Dispatch every rehearsal on the resolved target list, so the default run (no args)
  // loads the same setup as an explicit run of the same files.
  const files = args.length
    ? args
    : [...new Bun.Glob("src/lib/*.db.test.ts").scanSync(root)]
        // R03 changes a still-unapproved security model; its compatibility
        // rehearsal runs separately against its own throwaway database.
        .filter((f) => !SEPARATE_REHEARSALS.test(f) && !OWN_DATABASE.test(f))
        .map((f) => join(root, f));
  // R03 is a compatibility rehearsal, not a live migration. Load only when
  // its specific acceptance file is requested; existing callers stay unchanged.
  if (
    files.some((f) =>
      /(?:admin-action-approval|identity-concurrency|identity-account-flow)\.db\.test\.ts$/.test(f),
    )
  ) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r03-admin-approval.sql"),
    ]);
  }
  // Replays own their database; never let one suite's committed policy/projection
  // become another suite's migration baseline. The snapshot itself predates 0091.
  if (files.some((f) => OWN_DATABASE.test(f)) && files.length !== 1)
    throw new Error(
      "Stateful migration/browser suites must run alone on their own disposable database.",
    );
  // The shared security baseline includes 0091 once, so its exact exposed signatures
  // and private-row gates are tested too. Projection replays load it themselves.
  const replaysHome = files.some((f) =>
    /(?:design-theme-public|design-theme-save-browser|login-style-public|arabic-enabled-public|review-batch3-browser)\.db\.test\.ts$/.test(
      f,
    ),
  );
  if (!replaysHome && files.some((f) => /rls\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "drizzle/migrations/0091_home_builder_and_about.sql"),
    ]);
  }
  // Load the installed home migration on its dedicated disposable rehearsal.
  if (
    files.some((f) => /(?:home-layout(?:-browser|-visual-font)?|about-app)\.db\.test\.ts$/.test(f))
  ) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "drizzle/migrations/0091_home_builder_and_about.sql"),
    ]);
  }
  // R04 changes signup semantics only in its explicitly selected rehearsal.
  if (
    files.some((f) => /(?:home-layout(?:-browser|-visual-font)?|about-app)\.db\.test\.ts$/.test(f))
  ) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "drizzle/migrations/0119_home_layout_default_timeline_hidden.sql"),
    ]);
  }
  if (files.some((f) => /signup-(?:confirmation|concurrency)\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-c",
      "ALTER TABLE auth.users ADD COLUMN invited_at timestamptz",
    ]);
    // Existing confirmed/unconfirmed accounts exercise installation compatibility.
    // These are disposable fixture accounts only, created before the rehearsal.
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-c",
      "INSERT INTO public.radar_config(key,value) VALUES('settings','{\"allowedDomains\":[\"company.com\"]}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('d4000000-0000-4000-8000-000000000090','existing@r04.invalid',now()),('d4000000-0000-4000-8000-000000000091','pending@r04.invalid',NULL)",
    ]);
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r04-signup-confirmation.sql"),
    ]);
  }
  // R05 protects security settings only in its explicitly selected rehearsal.
  if (files.some((f) => /security-settings(?:-browser)?\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r05-security-settings.sql"),
    ]);
  }
  // R16 drops Arabic leftovers only in its explicitly selected rehearsal.
  if (files.some((f) => /r16-arabic-cleanup\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r16-arabic-cleanup.sql"),
    ]);
  }
  // R18 member stats aggregation only in its explicitly selected rehearsal.
  if (files.some((f) => /r18-member-stats\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r18-member-stats.sql"),
    ]);
  }
  // Shared notify_users for R21/R22: loaded once, before either file.
  if (
    files.some((f) =>
      /(?:r2[12]-(?:item-discussion|discussion-browser|team-usage|browser)|r11-role-privacy)\.db\.test\.ts$/.test(
        f,
      ),
    )
  ) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r21-r22-notify.sql"),
    ]);
  }
  // R21 item discussion only in its explicitly selected rehearsal.
  if (files.some((f) => /r21-(?:item-discussion|discussion-browser)\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r21-item-discussion.sql"),
    ]);
  }
  // R22 team usage only in its explicitly selected rehearsal.
  if (files.some((f) => /(?:r22-(?:team-usage|browser)|r11-role-privacy)\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r22-team-usage.sql"),
    ]);
  }
  // R11 role privacy: loaded for its own test, or over the whole suite with R11_REHEARSAL=1.
  if (
    process.env.R11_REHEARSAL === "1" ||
    files.some((f) => /r11-role-privacy\.db\.test\.ts$/.test(f))
  ) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r11-role-privacy.sql"),
    ]);
    // Undo rehearsal: proves the reverse script restores the previous behaviour.
    if (process.env.R11_UNDO === "1") {
      sh([
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-f",
        join(root, "supabase/tests/r11-role-privacy-undo.sql"),
      ]);
    }
  }
  // R10 least privilege: rehearsed over the whole suite with R10_REHEARSAL=1 (applied last).
  if (
    process.env.R10_REHEARSAL === "1" ||
    files.some((f) => /(?:r10-least-privilege|rls)\.db\.test\.ts$/.test(f))
  ) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r10-least-privilege.sql"),
    ]);
  }
  // The RLS snapshot has stale platform ACLs. Normalize only this disposable fixture
  // with the existing policy-derived R10 hardening, never blanket grants/revokes.
  // Its global privilege tests then reject any unsafe privilege introduced afterward.
  // R24 retention: only in its explicitly selected rehearsal (it deletes fixture rows).
  if (files.some((f) => /r24-retention\.db\.test\.ts$/.test(f))) {
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/r24-retention.sql"),
    ]);
  }
  // Teams read boundary: needs the team tables, the R11 column grants and the R10 privilege
  // sweep in the order they ran live, then the boundary migration last. Rehearsals already
  // loaded by their own test file are skipped, so a combined run applies each one once.
  if (files.some((f) => /teams-read-boundary\.db\.test\.ts$/.test(f))) {
    const needed: Array<[RegExp, string]> = [
      [
        /(?:r2[12]-(?:item-discussion|discussion-browser|team-usage|browser)|r11-role-privacy)\.db\.test\.ts$/,
        join(root, "supabase/tests/r21-r22-notify.sql"),
      ],
      [
        /(?:r22-(?:team-usage|browser)|r11-role-privacy)\.db\.test\.ts$/,
        join(root, "supabase/tests/r22-team-usage.sql"),
      ],
      [/r11-role-privacy\.db\.test\.ts$/, join(root, "supabase/tests/r11-role-privacy.sql")],
      [/r10-least-privilege\.db\.test\.ts$/, join(root, "supabase/tests/r10-least-privilege.sql")],
    ];
    for (const [alreadyLoaded, file] of needed) {
      if (!files.some((f) => alreadyLoaded.test(f))) {
        sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", file]);
      }
    }
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "drizzle/migrations/0048_r11_teams_read_boundary.sql"),
    ]);
  }
  // AI usage token estimates: apply the exact forward-only migration to the restored snapshot.
  sh([
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-f",
    join(root, "drizzle/migrations/0061_ai_usage_token_estimates.sql"),
  ]);
  // AI cost holds (step 4): the exact forward-only migration, located by name.
  // Step 5 (unpriced-model policy, per-call model pricing) and step 9 (the scheduled job
  // naming the model it calls) follow it.
  for (const name of [
    "ai_cost_holds_apply",
    "ai_unpriced_model_policy",
    "ai_scheduled_model_pin",
    "radar_write_field_validation",
    "security_audit_dashboard_schema",
    "security_audit_window_fix",
    "ai_cost_analytics",
    "ai_cost_access_boundary",
    "ops_monitoring",
    "ops_monitoring_integration_failures",
    "dependency_monitoring",
    "revoke_stale_table_grants",
  ])
    for (const f of new Bun.Glob(`drizzle/migrations/*_${name}.sql`).scanSync(root))
      sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", join(root, f)]);
  // Request/AI-suggestion lockdown (0085/0086, applied): they target the live R11 definitions, so the
  // dedicated test loads the R11 rehearsal first and must run alone on its own throwaway database.
  if (files.some((f) => /request-apply-lockdown\.db\.test\.ts$/.test(f))) {
    if (files.length !== 1) throw new Error("Request apply lockdown test must run alone.");
    if (!files.some((f) => /r11-role-privacy/.test(f)))
      sh([
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-f",
        join(root, "supabase/tests/r11-role-privacy.sql"),
      ]);
    for (const name of ["request_apply_lockdown", "ai_suggestion_atomic_accept"])
      for (const f of new Bun.Glob(`drizzle/migrations/*_${name}.sql`).scanSync(root))
        sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", join(root, f)]);
  }
  const targets = files;
  if (targets.some((f) => /feature-controls(?:-browser)?\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1) throw new Error("Feature controls rehearsal must run alone.");
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "drizzle/migrations/0077_feature_controls_gates.sql"),
    ]);
  }
  if (targets.some((f) => /technology-policy(?:-browser)?\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1)
      throw new Error(
        "Technology policy rehearsal must run alone against its own disposable database.",
      );
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/technology-policy-rehearsal.sql"),
    ]);
    // Reproduce the live platform-default grants (ALL to anon/authenticated incl. TRUNCATE),
    // then re-apply migration 0092 (least-privilege hardening) to prove it removes them.
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-c",
      "GRANT ALL ON public.technology_access_state, public.technology_cybersecurity_grants, public.technology_review_receipts TO anon, authenticated; GRANT ALL ON SEQUENCE public.technology_review_receipts_id_seq TO anon, authenticated",
    ]);
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "drizzle/migrations/0092_technology_tables_least_privilege.sql"),
    ]);
  }
  if (targets.some((f) => /ai-trends\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1)
      throw new Error("AI trends rehearsal must run alone against its own disposable database.");
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/ai-trends-rehearsal.sql"),
    ]);
  }
  if (targets.some((f) => /ai-suggest-permissions\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1)
      throw new Error("AI Suggest permission rehearsal must run alone on a disposable database.");
    if (process.env.AI_SUGGEST_BASELINE !== "1")
      sh([
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-f",
        join(root, "drizzle/migrations/0076_ai_suggest_admin_only.sql"),
      ]);
  }
  if (targets.some((f) => /retention-alignment\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1)
      throw new Error("Retention alignment rehearsal must run alone on a disposable database.");
    // Live baseline first (0047 retention_prune), then the candidate replaces it as it would ship.
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "drizzle/migrations/0047_r24_retention.sql"),
    ]);
    if (process.env.RETENTION_BASELINE !== "1")
      sh([
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-f",
        join(root, "drizzle/migrations/0093_retention_alignment.sql"),
      ]);
  }
  if (targets.some((f) => /demo-import\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1)
      throw new Error(
        "Demo import browser acceptance must run alone against its own disposable database.",
      );
  }
  if (targets.some((f) => /loading-performance\.db\.test\.ts$/.test(f)) && targets.length !== 1)
    throw new Error(
      "Loading performance acceptance must run alone on its own disposable database.",
    );
  if (targets.some((f) => /requests-flow\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1)
      throw new Error(
        "Requests flow browser acceptance must run alone against its own disposable database.",
      );
  }
  if (targets.some((f) => /request-workspace\.db\.test\.ts$/.test(f))) {
    if (targets.length !== 1)
      throw new Error(
        "Request workspace rehearsal must run alone against its own disposable database.",
      );
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, "supabase/tests/request-workspace-rehearsal.sql"),
    ]);
  }
  // Live policies use (select auth.uid()) since improvement batch 1; mirror that in every
  // fixture except the rehearsal that proves the rewrite itself.
  if (!targets.some((f) => /improvement-batch1\.db\.test\.ts$/.test(f))) {
    const [applied] = [
      ...new Bun.Glob("drizzle/migrations/*_rls_select_uid_and_fk_indexes.sql").scanSync(root),
    ];
    sh([
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-f",
      join(root, applied ?? "supabase/pending/rls_select_uid_and_fk_indexes.sql"),
    ]);
  }
  const p = Bun.spawn(["bun", "--no-env-file", "scripts/test-no-skip.ts", ...targets], {
    cwd: root,
    env,
    stdout: "inherit",
    stderr: "inherit",
  });
  code = await p.exited;
  stopStrayDevServers(root);
} catch (e) {
  console.error(String(e));
} finally {
  Bun.spawnSync(asServer(["pg_ctl", "-D", join(dir, "data"), "-m", "immediate", "stop"]), { env });
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
