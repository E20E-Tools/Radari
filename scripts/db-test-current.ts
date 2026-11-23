// Runs the database tests that target today's schema (every migration) on a throwaway local Postgres
// built from supabase/tests/schema-current.sql. The older suite (scripts/db-test.ts) keeps its own
// snapshot and replays. Refresh: bun run test:db:current:snapshot (from a database with all migrations).
// Usage: bun run test:db:current [files...]
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localTestEnvironment } from "./test-environment";

const root = join(import.meta.dir, "..");
const snapshot = join(root, "supabase/tests/schema-current.sql");
/** Tests that run on the current schema. Add a file here once it targets the current model. */
export const CURRENT_TESTS = [
  "src/lib/adopt-flow.db.test.ts",
  "src/lib/adopt-request-notify.db.test.ts",
  "src/lib/backup-restore-drill.db.test.ts",
  "src/lib/adopt-security-recheck.db.test.ts",
  "src/lib/escalation-cleanup.db.test.ts",
  // UI quality gate: key pages in light, dark and phone (see docs/agents/testing.md).
  "src/lib/ui-quality-browser.db.test.ts",
  // Older suites that also hold on today's schema (checked 21 Nov 2026).
  "src/lib/admin-bootstrap.db.test.ts",
  "src/lib/ai-protection.db.test.ts",
  "src/lib/dependency-monitoring.db.test.ts",
  "src/lib/direct-radar-writes.db.test.ts",
  "src/lib/ops-monitoring.db.test.ts",
  "src/lib/public-allowlist.db.test.ts",
  "src/lib/r10-least-privilege.db.test.ts",
  "src/lib/r11-role-privacy.db.test.ts",
  "src/lib/r24-retention.db.test.ts",
  "src/lib/requests-rebuild.db.test.ts",
  "src/lib/retention-alignment.db.test.ts",
  "src/lib/roles.db.test.ts",
  "src/lib/security-audit.db.test.ts",
  "src/lib/security-settings.db.test.ts",
  "src/lib/teams-read-boundary.db.test.ts",
  "src/lib/webhook-enqueue-gate.db.test.ts",
];

if (!existsSync(snapshot)) {
  console.error("Missing supabase/tests/schema-current.sql.");
  process.exit(1);
}
// No arguments: every file on its own fresh database, so no suite sees another's rows.
if (Bun.argv.length <= 2) {
  const failed: string[] = [];
  for (const f of CURRENT_TESTS) {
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
      : `\ntest:db:current: all ${CURRENT_TESTS.length} passed`,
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
