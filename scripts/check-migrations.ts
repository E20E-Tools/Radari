// Fails if committed migrations are edited/removed (compared with a trusted base revision),
// or if the journal is inconsistent (duplicates, ordering, file/journal mismatch).
// Base: MIGRATION_BASE, else the PR base / push "before" commit provided by CI. Read-only git.
import { readdirSync, readFileSync } from "node:fs";
import { checkAppendOnly, checkJournal, type MigrationFiles } from "./migration-check-lib";

const dir = "drizzle/migrations";
const head: MigrationFiles = new Map(
  readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => [f, readFileSync(`${dir}/${f}`, "utf8")]),
);
const journal = JSON.parse(readFileSync(`${dir}/meta/_journal.json`, "utf8"));
const errors = checkJournal(head, journal.entries);

const git = (args: string[]) => {
  const r = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  return r.exitCode === 0 ? r.stdout.toString() : null;
};
const zero = /^0+$/;
const candidates = [
  process.env["MIGRATION_BASE"],
  process.env["GITHUB_BASE_REF"] ? `origin/${process.env["GITHUB_BASE_REF"]}` : undefined,
  process.env["GITHUB_EVENT_BEFORE"],
].filter((c): c is string => !!c && !zero.test(c));
const base = candidates.find((c) => git(["rev-parse", "--verify", `${c}^{commit}`]) !== null);
if (base) {
  const listing = git(["ls-tree", "--name-only", base, `${dir}/`]) ?? "";
  const baseFiles: MigrationFiles = new Map();
  for (const path of listing.split("\n").filter((p) => p.endsWith(".sql"))) {
    const sql = git(["show", `${base}:${path}`]);
    if (sql !== null) baseFiles.set(path.slice(dir.length + 1), sql);
  }
  errors.push(...checkAppendOnly(baseFiles, head));
  console.log(`append-only check against ${base} (${baseFiles.size} committed migrations)`);
} else if (process.env["CI"] && candidates.length) {
  errors.push(`trusted base revision not available (${candidates.join(", ")}); fetch full history`);
} else {
  console.log("append-only check skipped: no base revision supplied (set MIGRATION_BASE)");
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`migrations OK (${head.size})`);
