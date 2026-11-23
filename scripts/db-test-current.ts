// Runs the database tests that target today's schema (every migration) on a throwaway local Postgres
// built from supabase/tests/schema-current.sql. The older suite (scripts/db-test.ts) keeps its own
// snapshot and replays. Refresh: bun run test:db:current:snapshot (from a database with all migrations).
// Usage: bun run test:db:current [files...]
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localTestEnvironment } from "./test-environment";
import { CURRENT_TESTS } from "./db-current-tests";

export { CURRENT_TESTS };

const root = join(import.meta.dir, "..");
const snapshot = join(root, "supabase/tests/schema-current.sql");

if (!existsSync(snapshot)) {
  console.error("Missing supabase/tests/schema-current.sql.");
  process.exit(1);
}
// No arguments: every file on its own fresh database, so no suite sees another's rows.
if (Bun.argv.length <= 2) {
  const failed: string[] = [];
  // The pre-push hook sets this when the push changes no UI files; the browser UI gate is the
  // slowest file and only checks pages, so it can wait for a push that touches them.
  const skipUi = process.env["SKIP_UI_QUALITY"] === "1";
  const run = CURRENT_TESTS.filter((f) => !(skipUi && f.includes("ui-quality-browser")));
  if (skipUi) console.log("(UI quality gate skipped: no UI files changed in this push)");
  for (const f of run) {
    console.log(`\n=== test:db:current ${f} ===`);
    const child = Bun.spawn(["bun", "scripts/db-test-current.ts", f], {
      cwd: root,
      stdout: "inherit",
      stderr: "inherit",
    });
    if ((await child.exited) !== 0) failed.push(f);
  }
  console.log(
    failed.length
      ? `\ntest:db:current failed: ${failed.join(", ")}`
      : `\ntest:db:current: all ${run.length} passed`,
  );
  process.exit(failed.length ? 1 : 0);
}
const files = Bun.argv.slice(2);
const dir = mkdtempSync(join(tmpdir(), "radar-db-current-"));
const port = String(56000 + Math.floor(Math.random() * 900));
const env = {
  ...localTestEnvironment(process.env),
  LANG: "C.utf8",
  LC_ALL: "C.utf8",
  PGHOST: dir,
  PGPORT: port,
  PGUSER: "postgres",
  PGDATABASE: "postgres",
  PGPASSWORD: "",
  PGSSLMODE: "disable",
  RADAR_DISPOSABLE_DB: dir,
};
const asServer = (cmd: string[]) =>
  process.getuid?.() === 0
    ? ["setpriv", "--reuid=1000", "--regid=1000", "--clear-groups", ...cmd]
    : cmd;
function sh(cmd: string[]) {
  const r = Bun.spawnSync(cmd, { env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0)
    throw new Error(`${cmd.join(" ")} failed:\n${r.stderr.toString()}${r.stdout.toString()}`);
  return r.stdout.toString();
}

let code = 1;
try {
  if (process.getuid?.() === 0) sh(["chown", "1000:1000", dir]);
  sh(asServer(["initdb", "-D", join(dir, "data"), "-U", "postgres", "-A", "trust", "--no-sync"]));
  sh(
    asServer([
      "pg_ctl",
      "-D",
      join(dir, "data"),
      "-o",
      `-p ${port} -k ${dir} -c listen_addresses='' -c fsync=off`,
      "-l",
      join(dir, "log"),
      "-w",
      "start",
    ]),
  );
  for (const f of [
    "auth-stub.sql",
    "schema-current.sql",
    "reference-data.sql",
    "auth-triggers.sql",
  ])
    sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", join(root, "supabase/tests", f)]);
  // Staged security candidates (R03, R04) are loaded only for their own acceptance files,
  // so they can be checked against today's schema before they become migrations.
  const psqlFile = (f: string) => sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", join(root, f)]);
  const psqlCmd = (c: string) => sh(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-c", c]);
  if (process.env["RADAR_STAGED"] !== "0") {
    if (
      files.some((f) =>
        /(?:admin-action-approval|identity-concurrency|identity-account-flow)\.db\.test\.ts$/.test(
          f,
        ),
      )
    )
      psqlFile("supabase/tests/r03-admin-approval.sql");
    if (files.some((f) => /signup-(?:confirmation|concurrency)\.db\.test\.ts$/.test(f))) {
      psqlCmd("ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS invited_at timestamptz");
      psqlCmd(
        "SET app.security_settings='on'; INSERT INTO public.radar_config(key,value) VALUES('settings','{\"allowedDomains\":[\"company.com\"]}') ON CONFLICT(key) DO UPDATE SET value=excluded.value; INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('d4000000-0000-4000-8000-000000000090','existing@r04.invalid',now()),('d4000000-0000-4000-8000-000000000091','pending@r04.invalid',NULL)",
      );
      psqlFile("supabase/tests/r04-signup-confirmation.sql");
      // R04 fixtures predate R05: as the database owner they write settings directly. Signed-in
      // and anonymous roles stay blocked by the R05 guard regardless of this setting.
      Object.assign(env, { PGOPTIONS: "-c app.security_settings=on" });
    }
  }
  const p = Bun.spawn(["bun", "--no-env-file", "scripts/test-no-skip.ts", ...files], {
    cwd: root,
    env,
    stdout: "inherit",
    stderr: "inherit",
  });
  code = await p.exited;
} catch (e) {
  console.error(String(e));
} finally {
  Bun.spawnSync(asServer(["pg_ctl", "-D", join(dir, "data"), "-m", "immediate", "stop"]), { env });
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
