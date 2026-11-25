// Dependency scan CLI. Never installs or upgrades anything; reads package.json + bun.lock,
// runs `bun audit --json` (or reads --audit-json), writes JSON + Markdown reports, then applies gates.
//
//   bun scripts/dependency-scan.ts --out dep-scan [--audit-json file] [--metadata]
//       [--gate-all high|off] [--gate-production high|off]
//
// Reports are always written before any gate decides the exit code (exit 2 = gate failed).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { makeProvenance } from "./deps/provenance";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildInventory,
  buildReport,
  crossCheckOsv,
  parseOsvJson,
  evaluateGate,
  metadataFromRegistry,
  parseAuditJson,
  parseBunLock,
  parseGateLevel,
  renderMarkdown,
  toIngestSummary,
  type PackageMetadata,
} from "./deps/scan-lib";

const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (n: string) => args.includes(`--${n}`);
const root = fileURLToPath(new URL("../", import.meta.url));
const out = opt("out") ?? "dep-scan";
const lockPath = opt("lock") ?? join(root, "bun.lock");

async function runAudit(): Promise<{ text: string; reason?: string }> {
  const p = Bun.spawn(["bun", "audit", "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill(), 180_000);
  try {
    const [text, , code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    // bun audit exits non-zero when advisories exist; only unparseable output is a failure.
    return {
      text,
      reason: p.signalCode ? "audit_timeout" : code > 1 ? `audit_exit_${code}` : undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMetadata(names: [string, string, string][]): Promise<PackageMetadata[]> {
  const deadline = Date.now() + 90_000;
  const results: PackageMetadata[] = [];
  const queue = [...names];
  const worker = async () => {
    for (let n = queue.shift(); n; n = queue.shift()) {
      const [name, installed, source] = n;
      if (source !== "registry") {
        results.push({
          name,
          installed,
          status: "not_applicable",
          deprecated: null,
          latest: null,
          updateAvailable: null,
          note: `${source} source`,
        });
        continue;
      }
      const left = deadline - Date.now();
      if (left <= 0) {
        results.push({
          name,
          installed,
          status: "unavailable",
          deprecated: null,
          latest: null,
          updateAvailable: null,
        });
        continue;
      }
      try {
        const res = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}`, {
          headers: { accept: "application/vnd.npm.install-v1+json" },
          redirect: "error",
          signal: AbortSignal.timeout(Math.min(10_000, left)),
        });
        const len = Number(res.headers.get("content-length") ?? 0);
        if (!res.ok || len > 20 * 1024 * 1024) throw new Error("bad");
        const doc = (await res.json()) as unknown;
        results.push(
          metadataFromRegistry(name, installed, doc, (a, b) => Bun.semver.order(a, b) > 0),
        );
      } catch {
        results.push({
          name,
          installed,
          status: "unavailable",
          deprecated: null,
          latest: null,
          updateAvailable: null,
        });
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

const incomplete: string[] = [];
const inv = buildInventory(parseBunLock(readFileSync(lockPath, "utf8")));
const auditFile = opt("audit-json");
let auditText = "";
if (auditFile) auditText = readFileSync(auditFile, "utf8");
else {
  const r = await runAudit();
  auditText = r.text;
  if (r.reason) incomplete.push(r.reason);
}
const satisfies = (v: string, r: string) => Bun.semver.satisfies(v, r);
let report = buildReport(inv, parseAuditJson(auditText), satisfies, incomplete);
// OSV-Scanner (verified to parse Bun lockfile v3 with v2.3.3) is optional; when requested, a missing
// or unreadable result makes the scan incomplete rather than clean.
const osvFile = opt("osv-json");
if (osvFile) {
  let text = "";
  try {
    text = readFileSync(osvFile, "utf8");
  } catch {
    text = "";
  }
  report = crossCheckOsv(report, parseOsvJson(text), opt("osv-version") ?? "osv-scanner");
}
const gates = [
  evaluateGate(
    report,
    "all-dependencies",
    "all",
    parseGateLevel(opt("gate-all") ?? process.env["DEP_GATE_ALL"], "off"),
  ),
  evaluateGate(
    report,
    "production-release",
    "production",
    parseGateLevel(opt("gate-production") ?? process.env["DEP_GATE_PRODUCTION"], "off"),
  ),
];
const meta = flag("metadata")
  ? await fetchMetadata(
      inv.packages.filter((p) => p.direct).map((p) => [p.name, p.version, p.source]),
    )
  : null;

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "inventory.json"), JSON.stringify(inv, null, 2));
writeFileSync(
  join(out, "report.json"),
  JSON.stringify({ ...report, gates, metadata: meta }, null, 2),
);
writeFileSync(join(out, "report.md"), renderMarkdown(report, gates, meta));
writeFileSync(join(out, "ingest-summary.json"), JSON.stringify(toIngestSummary(report)));
writeFileSync(join(out, "audit-raw.txt"), auditText.slice(0, 10 * 1024 * 1024));
// Written last: binds every report above to this run, commit and scanned lockfile.
writeFileSync(
  join(out, "provenance.json"),
  JSON.stringify(makeProvenance(process.env, readFileSync("bun.lock", "utf8"))),
);
console.log(
  `scan ${report.scanStatus}; findings all=${report.findings.length} production=${report.findings.filter((f) => f.exposure === "production").length}`,
);
for (const g of gates) console.log(`gate ${g.name}: ${g.passed ? "PASS" : "FAIL"} — ${g.reason}`);
process.exit(gates.every((g) => g.passed) ? 0 : 2);
