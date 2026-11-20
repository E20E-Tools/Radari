// Dependency inventory + advisory report built from package.json and Bun's text lockfile (v3).
// Pure functions only: no network, no installs. The CLI (scripts/dependency-scan.ts) feeds it
// `bun audit --json` output and optional registry metadata.

export type Exposure = "production" | "development" | "unreachable";
export type Severity = "low" | "moderate" | "high" | "critical" | "unknown";
export const SEVERITY_RANK: Record<Severity, number> = {
  unknown: 0,
  low: 1,
  moderate: 2,
  high: 3,
  critical: 4,
};
export type SourceKind = "registry" | "url-tarball" | "git" | "local" | "unknown";

export interface InstalledPackage {
  key: string; // lockfile path key, e.g. "eslint/minimatch"
  name: string;
  version: string;
  source: SourceKind;
  direct: "dependency" | "devDependency" | "optionalDependency" | "peerDependency" | null;
  exposure: Exposure;
  productionPath: string[] | null; // shortest path from the app, name@version entries
  developmentPath: string[] | null;
  parents: number;
}

export interface Inventory {
  lockfileVersion: number;
  packages: InstalledPackage[];
  unresolved: string[]; // "parent -> dep" edges the lockfile could not resolve
}

const MAX_PACKAGES = 20_000;

/** Bun's bun.lock is JSON with trailing commas. Parse without eval. */
export function parseBunLock(text: string): Record<string, unknown> {
  if (text.length > 20 * 1024 * 1024) throw new Error("lockfile_too_large");
  let out = "";
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inStr) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      continue;
    }
    if (c === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j]!)) j++;
      if (text[j] === "}" || text[j] === "]") continue;
    }
    out += c;
  }
  const parsed = JSON.parse(out) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("lockfile_shape");
  return parsed as Record<string, unknown>;
}

function splitKey(key: string): string[] {
  const parts = key.split("/");
  const names: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i]!.startsWith("@") && i + 1 < parts.length) names.push(`${parts[i]}/${parts[++i]}`);
    else names.push(parts[i]!);
  }
  return names;
}

function parseIdent(ident: string): { name: string; spec: string } {
  const at = ident.indexOf("@", 1);
  return at < 0
    ? { name: ident, spec: "" }
    : { name: ident.slice(0, at), spec: ident.slice(at + 1) };
}

function sourceOf(spec: string, resolved: unknown): SourceKind {
  if (/^https?:\/\//.test(spec)) return "url-tarball";
  if (/^(github:|git\+|git:|ssh:)/.test(spec)) return "git";
  if (/^(file:|link:|workspace:)/.test(spec)) return "local";
  if (typeof resolved === "string") return "registry";
  return "unknown";
}

type DepMap = Record<string, string>;
const asMap = (v: unknown): DepMap =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as DepMap) : {};

export function buildInventory(lock: Record<string, unknown>): Inventory {
  const lockfileVersion = Number(lock["lockfileVersion"]);
  const pkgs = asMap(lock["packages"]) as unknown as Record<string, unknown[]>;
  const root = asMap(asMap(lock["workspaces"])[""] as unknown) as unknown as Record<
    string,
    unknown
  >;
  const keys = Object.keys(pkgs);
  if (keys.length > MAX_PACKAGES) throw new Error("too_many_packages");

  const info = new Map<
    string,
    { name: string; version: string; source: SourceKind; deps: string[] }
  >();
  for (const key of keys) {
    const entry = pkgs[key];
    if (!Array.isArray(entry) || typeof entry[0] !== "string") continue;
    const { name, spec } = parseIdent(entry[0]);
    const meta = (entry.find((x, i) => i > 0 && x && typeof x === "object") ?? {}) as Record<
      string,
      unknown
    >;
    const deps = [
      ...Object.keys(asMap(meta["dependencies"])),
      ...Object.keys(asMap(meta["optionalDependencies"])),
      ...Object.keys(asMap(meta["peerDependencies"])),
    ];
    const version = /^https?:/.test(spec)
      ? (spec.match(/(\d+\.\d+\.\d+[^/]*?)\.tgz$/)?.[1] ?? spec)
      : spec;
    info.set(key, { name, version, source: sourceOf(spec, entry[1]), deps });
  }

  const unresolved: string[] = [];
  const resolve = (fromKey: string | null, dep: string): string | null => {
    const chain = fromKey ? splitKey(fromKey) : [];
    for (let i = chain.length; i >= 0; i--) {
      const k = [...chain.slice(0, i), dep].join("/");
      if (info.has(k)) return k;
    }
    return null;
  };

  const direct = new Map<string, InstalledPackage["direct"]>();
  const rootSets = {
    production: [
      ...Object.keys(asMap(root["dependencies"])).map((d) => [d, "dependency"] as const),
      ...Object.keys(asMap(root["optionalDependencies"])).map(
        (d) => [d, "optionalDependency"] as const,
      ),
      ...Object.keys(asMap(root["peerDependencies"])).map((d) => [d, "peerDependency"] as const),
    ],
    development: Object.keys(asMap(root["devDependencies"])).map(
      (d) => [d, "devDependency"] as const,
    ),
  };

  const paths: Record<"production" | "development", Map<string, string[]>> = {
    production: new Map(),
    development: new Map(),
  };
  const parents = new Map<string, Set<string>>();
  for (const cls of ["production", "development"] as const) {
    const queue: string[] = [];
    for (const [dep, kind] of rootSets[cls]) {
      const k = resolve(null, dep);
      if (!k) {
        unresolved.push(`(root) -> ${dep}`);
        continue;
      }
      if (!direct.has(k)) direct.set(k, kind);
      if (!paths[cls].has(k)) {
        const i = info.get(k)!;
        paths[cls].set(k, [`${i.name}@${i.version}`]);
        queue.push(k);
      }
    }
    while (queue.length) {
      const k = queue.shift()!;
      const here = paths[cls].get(k)!;
      for (const dep of info.get(k)!.deps) {
        const child = resolve(k, dep);
        if (!child) {
          // Unmatched optional/peer deps are normal (platform binaries, unused peers).
          continue;
        }
        let set = parents.get(child);
        if (!set) parents.set(child, (set = new Set()));
        set.add(k);
        if (!paths[cls].has(child) && here.length < 64) {
          const c = info.get(child)!;
          paths[cls].set(child, [...here, `${c.name}@${c.version}`]);
          queue.push(child);
        }
      }
    }
  }

  const packages: InstalledPackage[] = [];
  for (const [key, i] of info) {
    const prod = paths.production.get(key) ?? null;
    const dev = paths.development.get(key) ?? null;
    packages.push({
      key,
      name: i.name,
      version: i.version,
      source: i.source,
      direct: direct.get(key) ?? null,
      // A package reachable from both graphs is shared and counts as production.
      exposure: prod ? "production" : dev ? "development" : "unreachable",
      productionPath: prod,
      developmentPath: dev,
      parents: parents.get(key)?.size ?? 0,
    });
  }
  packages.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  return { lockfileVersion, packages, unresolved };
}

// ---------------- advisories ----------------

export interface RawAdvisory {
  id?: unknown;
  url?: unknown;
  title?: unknown;
  severity?: unknown;
  vulnerable_versions?: unknown;
  cwe?: unknown;
  cves?: unknown;
}

export type AuditParse =
  { ok: true; advisories: Map<string, RawAdvisory[]> } | { ok: false; reason: string };

/** Accepts `bun audit --json` (package -> advisories[]) output. Anything else is incomplete. */
export function parseAuditJson(text: string): AuditParse {
  if (text.length > 10 * 1024 * 1024) return { ok: false, reason: "audit_output_too_large" };
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, reason: "audit_output_empty" };
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return { ok: false, reason: "audit_output_not_json" };
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { ok: false, reason: "audit_output_shape" };
  const map = new Map<string, RawAdvisory[]>();
  for (const [name, list] of Object.entries(data as Record<string, unknown>)) {
    if (!Array.isArray(list)) return { ok: false, reason: "audit_output_shape" };
    map.set(name, list.filter((x) => x && typeof x === "object") as RawAdvisory[]);
  }
  return { ok: true, advisories: map };
}

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : null);

export function normSeverity(v: unknown): Severity {
  return v === "low" || v === "moderate" || v === "high" || v === "critical" ? v : "unknown";
}

/** First patched version for simple "<x" / ">=a <x" ranges; null when it can't be derived. */
export function patchedFrom(range: string | null): string | null {
  if (!range || range.includes("||")) return null;
  const m = range.match(/<\s*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*$/);
  return m ? m[1]! : null;
}

export function advisoryId(a: RawAdvisory): string | null {
  const url = str(a.url, 500) ?? "";
  const ghsa = url.match(/GHSA(-[23456789cfghjmpqrvwx]{4}){3}/)?.[0];
  if (ghsa) return ghsa;
  if (typeof a.id === "number" || (typeof a.id === "string" && /^\d{1,10}$/.test(a.id)))
    return `NPM-${a.id}`;
  return null;
}

export interface Finding {
  package: string;
  version: string;
  key: string;
  advisoryId: string;
  cves: string[]; // empty = unknown (source did not supply CVE identifiers)
  title: string | null;
  severity: Severity;
  vulnerableRange: string | null;
  patched: string | null; // null = unknown
  exposure: Exposure;
  productionPath: string[] | null;
  developmentPath: string[] | null;
  source: SourceKind;
  remediation: string;
  url: string | null;
}

export type Satisfies = (version: string, range: string) => boolean;

export interface Report {
  schema: 1;
  generatedAt: string;
  scanStatus: "complete" | "incomplete";
  incompleteReasons: string[];
  lockfileVersion: number;
  totals: { packages: number; production: number; development: number; unreachable: number };
  counts: Record<Severity, number>;
  productionCounts: Record<Severity, number>;
  findings: Finding[];
  unmatchedAdvisories: { package: string; advisoryId: string | null; range: string | null }[];
  coverageCaveats: string[];
  osv: OsvCrossCheck | null;
  truncated: boolean;
}

export interface OsvEntry {
  package: string;
  version: string;
  ids: string[];
  status: "also_in_bun_audit" | "osv_only" | "unverifiable_version";
}
export interface OsvCrossCheck {
  scanner: string;
  entries: OsvEntry[];
}

/** OSV-Scanner `--format json` output. Versions that are not plain semver (URL tarballs) cannot be
 * range-checked by OSV and are marked unverifiable — neither clean nor confirmed. */
export function parseOsvJson(
  text: string,
): { ok: true; entries: Omit<OsvEntry, "status">[] } | { ok: false; reason: string } {
  if (text.length > 20 * 1024 * 1024) return { ok: false, reason: "osv_output_too_large" };
  try {
    const d = JSON.parse(text) as {
      results?: {
        packages?: {
          package?: { name?: unknown; version?: unknown };
          groups?: { ids?: unknown }[];
        }[];
      }[];
    };
    if (!d || !Array.isArray(d.results)) return { ok: false, reason: "osv_output_shape" };
    const entries: Omit<OsvEntry, "status">[] = [];
    for (const r of d.results)
      for (const p of r.packages ?? []) {
        const name = typeof p.package?.name === "string" ? p.package.name.slice(0, 214) : null;
        const version =
          typeof p.package?.version === "string" ? p.package.version.slice(0, 200) : null;
        if (!name || !version) continue;
        const ids = (p.groups ?? [])
          .flatMap((g) => (Array.isArray(g.ids) ? g.ids : []))
          .filter((x): x is string => typeof x === "string")
          .map((x) => x.slice(0, 60));
        entries.push({ package: name, version, ids });
      }
    return { ok: true, entries: entries.slice(0, 2000) };
  } catch {
    return { ok: false, reason: "osv_output_not_json" };
  }
}

export function crossCheckOsv(
  report: Report,
  parsed: ReturnType<typeof parseOsvJson>,
  scanner: string,
): Report {
  if (!parsed.ok)
    return {
      ...report,
      scanStatus: "incomplete",
      incompleteReasons: [...report.incompleteReasons, parsed.reason],
      osv: null,
    };
  const known = new Set(report.findings.map((f) => `${f.package}@${f.version}:${f.advisoryId}`));
  const entries: OsvEntry[] = parsed.entries.map((e) => ({
    ...e,
    status: !/^\d+\.\d+\.\d+/.test(e.version)
      ? "unverifiable_version"
      : e.ids.every((id) => known.has(`${e.package}@${e.version}:${id}`))
        ? "also_in_bun_audit"
        : "osv_only",
  }));
  return { ...report, osv: { scanner: scanner.slice(0, 60), entries } };
}

const MAX_FINDINGS = 2000;
const emptyCounts = (): Record<Severity, number> => ({
  unknown: 0,
  low: 0,
  moderate: 0,
  high: 0,
  critical: 0,
});

function remediationFor(
  f: Pick<Finding, "package" | "patched" | "productionPath" | "developmentPath">,
): string {
  const where = f.productionPath ?? f.developmentPath;
  const parent = where && where.length > 1 ? where[0] : null;
  if (!f.patched)
    return "No patched version derivable from the advisory; review the advisory manually.";
  return parent
    ? `Patched in ${f.patched}. Update the parent ${parent} to a release that allows ${f.package}@>=${f.patched}, or use a parent-scoped override after compatibility checks.`
    : `Patched in ${f.patched}. Update the direct dependency after compatibility checks.`;
}

export function buildReport(
  inv: Inventory,
  audit: AuditParse,
  satisfies: Satisfies,
  extraIncomplete: string[] = [],
  now = new Date(),
): Report {
  const reasons = [...extraIncomplete];
  if (inv.lockfileVersion !== 3)
    reasons.push(`unsupported_lockfile_version_${inv.lockfileVersion}`);
  if (!audit.ok) reasons.push(audit.reason);
  const byName = new Map<string, InstalledPackage[]>();
  for (const p of inv.packages) {
    const l = byName.get(p.name) ?? [];
    l.push(p);
    byName.set(p.name, l);
  }
  const findings: Finding[] = [];
  const unmatched: Report["unmatchedAdvisories"] = [];
  if (audit.ok) {
    for (const [name, list] of audit.advisories) {
      for (const a of list) {
        const range = str(a.vulnerable_versions, 200);
        const id = advisoryId(a);
        const hits = (byName.get(name) ?? []).filter((p) => {
          if (!range) return true; // unknown range: keep, never drop
          try {
            return satisfies(p.version, range);
          } catch {
            return true;
          }
        });
        if (!hits.length || !id) {
          unmatched.push({ package: name, advisoryId: id, range });
          continue;
        }
        for (const p of hits) {
          const base = {
            package: name,
            version: p.version,
            key: p.key,
            advisoryId: id,
            cves: Array.isArray(a.cves)
              ? a.cves.filter(
                  (c): c is string => typeof c === "string" && /^CVE-\d{4}-\d{4,7}$/.test(c),
                )
              : [],
            title: str(a.title),
            severity: normSeverity(a.severity),
            vulnerableRange: range,
            patched: patchedFrom(range),
            exposure: p.exposure,
            productionPath: p.productionPath,
            developmentPath: p.developmentPath,
            source: p.source,
            url: (() => {
              const u = str(a.url, 500);
              return u &&
                /^https:\/\/(github\.com\/advisories|www\.npmjs\.com\/advisories)\//.test(u)
                ? u
                : null;
            })(),
          };
          findings.push({ ...base, remediation: remediationFor(base) });
        }
      }
    }
  }
  findings.sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      (a.exposure === b.exposure ? 0 : a.exposure === "production" ? -1 : 1) ||
      a.package.localeCompare(b.package),
  );
  const counts = emptyCounts();
  const productionCounts = emptyCounts();
  for (const f of findings) {
    counts[f.severity]++;
    if (f.exposure === "production") productionCounts[f.severity]++;
  }
  const caveats: string[] = [];
  for (const p of inv.packages) {
    if (p.source === "url-tarball")
      caveats.push(
        `${p.name}@${p.version} is installed from a URL tarball (${p.exposure}); the npm advisory database does not cover it — track the vendor's advisories manually.`,
      );
    else if (p.source === "git" || p.source === "local" || p.source === "unknown")
      caveats.push(
        `${p.name}@${p.version} has a ${p.source} source and is not covered by registry advisories.`,
      );
  }
  if (inv.unresolved.length)
    caveats.push(`${inv.unresolved.length} direct dependencies did not resolve in the lockfile.`);
  return {
    schema: 1,
    generatedAt: now.toISOString(),
    scanStatus: reasons.length ? "incomplete" : "complete",
    incompleteReasons: reasons,
    lockfileVersion: inv.lockfileVersion,
    totals: {
      packages: inv.packages.length,
      production: inv.packages.filter((p) => p.exposure === "production").length,
      development: inv.packages.filter((p) => p.exposure === "development").length,
      unreachable: inv.packages.filter((p) => p.exposure === "unreachable").length,
    },
    counts,
    productionCounts,
    findings: findings.slice(0, MAX_FINDINGS),
    unmatchedAdvisories: unmatched.slice(0, 500),
    coverageCaveats: caveats.slice(0, 100),
    osv: null,
    truncated: findings.length > MAX_FINDINGS,
  };
}

// ---------------- policy ----------------

export type GateLevel = Exclude<Severity, "unknown"> | "off";
export interface GateResult {
  name: string;
  passed: boolean;
  reason: string;
}

/** Fails when the scan is incomplete (never treated as clean) or any finding in scope >= level. */
export function evaluateGate(
  report: Report,
  name: string,
  scope: "all" | "production",
  level: GateLevel,
): GateResult {
  if (level === "off") return { name, passed: true, reason: "gate disabled" };
  if (report.scanStatus !== "complete")
    return {
      name,
      passed: false,
      reason: `scan incomplete: ${report.incompleteReasons.join(", ")}`,
    };
  const bad = report.findings.filter(
    (f) =>
      (scope === "all" || f.exposure === "production") &&
      (SEVERITY_RANK[f.severity] >= SEVERITY_RANK[level] || f.severity === "unknown"),
  );
  return bad.length
    ? {
        name,
        passed: false,
        reason: `${bad.length} ${scope} finding(s) at or above ${level} (or unknown severity)`,
      }
    : { name, passed: true, reason: `no ${scope} findings at or above ${level}` };
}

export function parseGateLevel(v: string | undefined, fallback: GateLevel): GateLevel {
  return v === "low" || v === "moderate" || v === "high" || v === "critical" || v === "off"
    ? v
    : fallback;
}

// ---------------- registry metadata (separate from advisories) ----------------

export interface PackageMetadata {
  name: string;
  installed: string;
  status: "ok" | "unavailable" | "not_applicable";
  deprecated: string | null; // registry deprecation message for the installed version
  latest: string | null;
  updateAvailable: boolean | null; // null = unknown
  note?: string;
}

export function metadataFromRegistry(
  name: string,
  installed: string,
  doc: unknown,
  gt: (a: string, b: string) => boolean,
): PackageMetadata {
  const d = doc as {
    "dist-tags"?: { latest?: unknown };
    versions?: Record<string, { deprecated?: unknown }>;
  };
  if (!d || typeof d !== "object" || !d.versions || typeof d.versions !== "object")
    return {
      name,
      installed,
      status: "unavailable",
      deprecated: null,
      latest: null,
      updateAvailable: null,
    };
  const latest = typeof d["dist-tags"]?.latest === "string" ? d["dist-tags"].latest : null;
  const dep = d.versions[installed]?.deprecated;
  return {
    name,
    installed,
    status: "ok",
    deprecated: typeof dep === "string" && dep ? dep.slice(0, 300) : null,
    latest,
    updateAvailable: latest ? gt(latest, installed) : null,
  };
}

// ---------------- rendering ----------------

const esc = (s: string) =>
  s.replace(
    /[|<>&\r\n]/g,
    (c) => ({ "|": "\\|", "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c] ?? " ",
  );

export function renderMarkdown(
  r: Report,
  gates: GateResult[],
  meta: PackageMetadata[] | null,
): string {
  const L: string[] = [];
  L.push(`# Dependency scan report`, "");
  L.push(`- Generated: ${r.generatedAt}`);
  L.push(
    `- Status: **${r.scanStatus.toUpperCase()}**${r.incompleteReasons.length ? ` (${r.incompleteReasons.map(esc).join(", ")})` : ""}`,
  );
  if (r.scanStatus !== "complete") L.push(`- An incomplete scan is **not** a clean result.`);
  L.push(
    `- Packages: ${r.totals.packages} (production ${r.totals.production}, development-only ${r.totals.development}, unreachable ${r.totals.unreachable})`,
  );
  L.push(
    `- Findings (all): critical ${r.counts.critical}, high ${r.counts.high}, moderate ${r.counts.moderate}, low ${r.counts.low}, unknown ${r.counts.unknown}`,
  );
  L.push(
    `- Findings (production): critical ${r.productionCounts.critical}, high ${r.productionCounts.high}, moderate ${r.productionCounts.moderate}, low ${r.productionCounts.low}, unknown ${r.productionCounts.unknown}`,
  );
  for (const g of gates)
    L.push(`- Gate ${esc(g.name)}: ${g.passed ? "PASS" : "FAIL"} — ${esc(g.reason)}`);
  L.push("", "## Findings", "");
  if (!r.findings.length)
    L.push(r.scanStatus === "complete" ? "None." : "Unknown — scan incomplete.");
  for (const f of r.findings) {
    L.push(`### ${esc(f.package)}@${esc(f.version)} — ${f.advisoryId} (${f.severity})`);
    if (f.title) L.push(`- ${esc(f.title)}`);
    L.push(`- CVE: ${f.cves.length ? f.cves.join(", ") : "unknown (not supplied by source)"}`);
    L.push(
      `- Vulnerable: ${esc(f.vulnerableRange ?? "unknown")}; patched: ${esc(f.patched ?? "unknown")}`,
    );
    L.push(`- Exposure: ${f.exposure}`);
    if (f.productionPath) L.push(`- Production path: ${f.productionPath.map(esc).join(" > ")}`);
    if (f.developmentPath) L.push(`- Development path: ${f.developmentPath.map(esc).join(" > ")}`);
    L.push(`- Remediation: ${esc(f.remediation)}`);
    if (f.url) L.push(`- Advisory: ${f.url}`);
    L.push("");
  }
  if (r.truncated) L.push(`_Findings truncated; see the JSON report._`, "");
  if (r.unmatchedAdvisories.length) {
    L.push("## Advisories not matched to an installed version", "");
    for (const u of r.unmatchedAdvisories)
      L.push(
        `- ${esc(u.package)} ${esc(u.advisoryId ?? "unknown id")} range ${esc(u.range ?? "unknown")}`,
      );
    L.push("");
  }
  L.push("## Coverage caveats", "");
  for (const c of r.coverageCaveats) L.push(`- ${esc(c)}`);
  L.push(
    "- Advisory data comes from the npm advisory database via `bun audit`; CVE identifiers are often not supplied and are reported as unknown.",
  );
  L.push("", "## OSV-Scanner cross-check", "");
  if (!r.osv) L.push("Not run or failed (see status).");
  else if (!r.osv.entries.length) L.push(`${esc(r.osv.scanner)}: no entries.`);
  else
    for (const e of r.osv.entries)
      L.push(
        `- ${esc(e.package)}@${esc(e.version)}: ${e.ids.map(esc).join(", ")} — ${e.status === "unverifiable_version" ? "version not range-checkable by OSV; manual review required (neither clean nor confirmed)" : e.status === "osv_only" ? "reported by OSV only; review" : "also reported by bun audit"}`,
      );
  if (meta) {
    L.push("", "## Registry metadata (direct dependencies, separate from advisories)", "");
    L.push("Age alone is not treated as abandonment.", "");
    for (const m of meta)
      L.push(
        `- ${esc(m.name)}@${esc(m.installed)}: ${m.status === "ok" ? `latest ${esc(m.latest ?? "unknown")}${m.updateAvailable ? " (update available)" : ""}${m.deprecated ? `; DEPRECATED: ${esc(m.deprecated)}` : ""}` : m.status === "not_applicable" ? `not applicable (${esc(m.note ?? "")})` : "metadata unavailable"}`,
      );
  }
  return L.join("\n") + "\n";
}

// ---------------- ingestion summary (bounded, sent to the app) ----------------

export interface IngestSummary {
  schema: 1;
  scan_status: "complete" | "incomplete";
  incomplete_reasons: string[];
  findings: {
    package: string;
    version: string;
    advisory_id: string;
    severity: Severity;
    exposure: string;
    patched: string | null;
  }[];
}

export function toIngestSummary(r: Report): IngestSummary {
  return {
    schema: 1,
    scan_status: r.scanStatus,
    incomplete_reasons: r.incompleteReasons.slice(0, 20).map((s) => s.slice(0, 120)),
    findings: r.findings.slice(0, 500).map((f) => ({
      package: f.package,
      version: f.version.slice(0, 100),
      advisory_id: f.advisoryId,
      severity: f.severity,
      exposure: f.exposure === "unreachable" ? "unknown" : f.exposure,
      patched: f.patched,
    })),
  };
}
