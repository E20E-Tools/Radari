/**
 * Technology lifecycle data (staged; switch `lifecycle_data`, off by default): end of support from
 * endoflife.date, known advisories from OSV.dev and the package licence from deps.dev. Pure rules
 * only: matching, response parsing, licence classes and display states. Fetching lives in
 * `lifecycle-fetch.ts`, the scheduled run in `lifecycle-job.server.ts`.
 *
 * Wording rule: an advisory count is "known advisories recorded for this package", never a
 * statement that a technology is safe. Zero means "none recorded", not "secure".
 */

/** Package ecosystems accepted by OSV.dev and deps.dev (same list as the database CHECK). */
export const ECOSYSTEMS = ["npm", "PyPI", "Maven", "Go", "crates.io", "NuGet", "RubyGems"] as const;
export type Ecosystem = (typeof ECOSYSTEMS)[number];
/** deps.dev system names for each OSV ecosystem. */
export const DEPS_SYSTEM: Record<Ecosystem, string> = {
  npm: "npm",
  PyPI: "pypi",
  Maven: "maven",
  Go: "go",
  "crates.io": "cargo",
  NuGet: "nuget",
  RubyGems: "rubygems",
};

export const EOL_PRODUCT_RE = /^[a-z0-9][a-z0-9._+-]{0,79}$/;
export const EOL_CYCLE_RE = /^[A-Za-z0-9][A-Za-z0-9._+ -]{0,39}$/;
export const PACKAGE_RE = /^[A-Za-z0-9@][A-Za-z0-9@/._:+~-]{0,213}$/;
export const ADVISORY_ID_RE = /^[A-Za-z0-9._:-]{3,80}$/;
export const RELEASE_NOTES_RE = /^https:\/\/[^\s/@:]+\.[^\s/@:]+(\/\S*)?$/;

export interface LifecycleSources {
  eolProduct: string | null;
  eolCycle: string | null;
  ecosystem: Ecosystem | null;
  packageName: string | null;
  releaseNotesUrl: string | null;
}

/** Validates editor input; returns the cleaned sources or the first problem in plain words. */
export function checkSources(
  raw: Partial<Record<keyof LifecycleSources, string | null | undefined>>,
): { ok: true; value: LifecycleSources } | { ok: false; error: string } {
  const t = (v: string | null | undefined) => (v ?? "").trim() || null;
  const eolProduct = t(raw.eolProduct)?.toLowerCase() ?? null;
  const eolCycle = t(raw.eolCycle);
  const eco = t(raw.ecosystem);
  const packageName = t(raw.packageName);
  const releaseNotesUrl = t(raw.releaseNotesUrl);
  if (eolProduct && !EOL_PRODUCT_RE.test(eolProduct))
    return { ok: false, error: "Use the endoflife.date product name, for example nodejs." };
  if (eolCycle && !EOL_CYCLE_RE.test(eolCycle))
    return { ok: false, error: "Version in use: letters, numbers and dots, up to 40 characters." };
  if (eco && !(ECOSYSTEMS as readonly string[]).includes(eco))
    return { ok: false, error: "Choose a supported package ecosystem." };
  if (!!eco !== !!packageName)
    return { ok: false, error: "A package needs both its ecosystem and its name." };
  if (packageName && !PACKAGE_RE.test(packageName))
    return { ok: false, error: "The package name has characters that are not allowed." };
  if (releaseNotesUrl && (releaseNotesUrl.length > 500 || !RELEASE_NOTES_RE.test(releaseNotesUrl)))
    return { ok: false, error: "The release notes link must be a full https:// address." };
  return {
    ok: true,
    value: {
      eolProduct,
      eolCycle,
      ecosystem: (eco as Ecosystem | null) ?? null,
      packageName,
      releaseNotesUrl,
    },
  };
}

/** Product names to try on endoflife.date for a radar name ("Node.js" → nodejs, node-js). */
export function slugCandidates(name: string): string[] {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)/g, " ")
    .trim();
  const dashed = base
    .replace(/[^a-z0-9.+]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\.(?=-|$)/g, "");
  const out = [
    dashed,
    dashed.replace(/\./g, ""),
    dashed.replace(/\./g, "-"),
    dashed.replace(/-/g, ""),
    dashed.replace(/\.js$/, "js"),
  ];
  return [...new Set(out.filter((s) => EOL_PRODUCT_RE.test(s)))];
}

export interface EolProductIndex {
  /** Every product name and alias → product name. */
  names: Map<string, string>;
}
/** Parses https://endoflife.date/api/v1/products. */
export function parseProductIndex(json: unknown): EolProductIndex | null {
  const list = (json as { result?: unknown })?.result;
  if (!Array.isArray(list)) return null;
  const names = new Map<string, string>();
  for (const p of list as { name?: unknown; aliases?: unknown }[]) {
    if (typeof p?.name !== "string" || !EOL_PRODUCT_RE.test(p.name)) continue;
    names.set(p.name, p.name);
    if (Array.isArray(p.aliases))
      for (const a of p.aliases)
        if (typeof a === "string" && EOL_PRODUCT_RE.test(a) && !names.has(a)) names.set(a, p.name);
  }
  return names.size ? { names } : null;
}

/** The editor override when set; else the first name candidate that is a known product. */
export function matchProduct(
  name: string,
  override: string | null,
  index: EolProductIndex | null,
): string | null {
  if (override) return override;
  if (!index) return null;
  for (const s of slugCandidates(name)) {
    const hit = index.names.get(s);
    if (hit) return hit;
  }
  return null;
}

export interface EolRelease {
  name: string;
  label: string;
  releaseDate: string | null;
  isLts: boolean;
  isEol: boolean;
  /** End of support date (YYYY-MM-DD) or null when the vendor has not announced one. */
  eolFrom: string | null;
  latest: string | null;
  latestDate: string | null;
}
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const short = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

/** Parses https://endoflife.date/api/v1/products/{product}; keeps at most 40 releases. */
export function parseProduct(
  json: unknown,
): { product: string; label: string; releases: EolRelease[] } | null {
  type Raw = {
    name?: unknown;
    label?: unknown;
    releaseDate?: unknown;
    isLts?: unknown;
    isEol?: unknown;
    eolFrom?: unknown;
    latest?: unknown;
  };
  const r = (json as { result?: Raw & { releases?: unknown } })?.result;
  if (!r || typeof r.name !== "string" || !Array.isArray(r.releases)) return null;
  const releases: EolRelease[] = [];
  for (const x of r.releases as Raw[]) {
    if (!x || typeof x.name !== "string" || !x.name.trim()) continue;
    const latest = (x.latest ?? null) as { name?: unknown; date?: unknown } | null;
    releases.push({
      name: x.name.slice(0, 40),
      label: short(x.label, 60) || x.name.slice(0, 40),
      releaseDate: day(x.releaseDate),
      isLts: x.isLts === true,
      isEol: x.isEol === true,
      eolFrom: day(x.eolFrom),
      latest: short(latest?.name, 60) || null,
      latestDate: day(latest?.date),
    });
    if (releases.length >= 40) break;
  }
  return { product: r.name.slice(0, 80), label: short(r.label, 120) || r.name, releases };
}

/** Parses an OSV /v1/querybatch reply for one query: count, whether more pages exist, ids. */
export function parseOsvBatch(
  json: unknown,
): { count: number; more: boolean; ids: string[] } | null {
  const first = (json as { results?: unknown[] })?.results?.[0] as
    { vulns?: unknown; next_page_token?: unknown } | undefined;
  if (!first || typeof first !== "object") return null;
  const vulns = Array.isArray(first.vulns) ? (first.vulns as { id?: unknown }[]) : [];
  const ids = vulns
    .map((v) => v?.id)
    .filter((id): id is string => typeof id === "string" && ADVISORY_ID_RE.test(id));
  return {
    count: ids.length,
    more: typeof first.next_page_token === "string" && first.next_page_token.length > 0,
    ids: ids.slice(0, 50),
  };
}

/** deps.dev package reply → the default (latest stable) version. */
export function defaultVersion(json: unknown): string | null {
  const versions = (json as { versions?: unknown })?.versions;
  if (!Array.isArray(versions)) return null;
  const def = (versions as { isDefault?: unknown; versionKey?: { version?: unknown } }[]).find(
    (v) => v?.isDefault === true,
  );
  const v = def?.versionKey?.version;
  return typeof v === "string" && v.length <= 100 ? v : null;
}
/** deps.dev version reply → its licence expression ("MIT", "Apache-2.0 OR MIT"), or null. */
export function versionLicence(json: unknown): string | null {
  const l = (json as { licenses?: unknown })?.licenses;
  if (!Array.isArray(l)) return null;
  const list = l.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  if (!list.length) return null;
  return list.join(" AND ").slice(0, 200);
}

export type LicenceClass = "open_source" | "source_available" | "unknown";
/** Licences that restrict use and are not open source by the OSI definition. */
const SOURCE_AVAILABLE =
  /\b(BUSL|BSL-1\.[01]|Business Source|SSPL|Server Side Public|Elastic-2\.0|Elastic License|Commons[- ]Clause|Confluent Community|FSL|Functional Source|PolyForm|Redis Source Available|RSAL|Sustainable Use)\b/i;
const OPEN_SOURCE =
  /\b(MIT|Apache|BSD|ISC|MPL|LGPL|GPL|AGPL|EPL|Zlib|Unlicense|CC0|0BSD|Python-2\.0|PSF|BSL-1\.0|Artistic|EUPL|PostgreSQL|Ruby|OpenSSL)\b/i;
export function licenceClass(licence: string | null | undefined): LicenceClass {
  if (!licence) return "unknown";
  if (SOURCE_AVAILABLE.test(licence) && !/\bBSL-1\.0\b/.test(licence)) return "source_available";
  if (/non-standard|unknown|NOASSERTION/i.test(licence)) return "unknown";
  return OPEN_SOURCE.test(licence) ? "open_source" : "unknown";
}
export const LICENCE_CLASS_LABEL: Record<LicenceClass, string> = {
  open_source: "Open source",
  source_available: "Source-available (usage restrictions)",
  unknown: "Not classified",
};

export type SupportState = "supported" | "ending_soon" | "ended" | "no_date" | "unknown";
/** Support state of one release on `today` (YYYY-MM-DD); "ending soon" = within 6 months. */
export function supportState(r: EolRelease | undefined, today: string): SupportState {
  if (!r) return "unknown";
  if (r.isEol || (r.eolFrom && r.eolFrom <= today)) return "ended";
  if (!r.eolFrom) return "no_date";
  return r.eolFrom <= addMonths(today, 6) ? "ending_soon" : "supported";
}
export function addMonths(isoDay: string, months: number): string {
  const [y, m, d] = isoDay.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
export const findRelease = (releases: EolRelease[], cycle: string | null) =>
  cycle ? releases.find((r) => r.name.toLowerCase() === cycle.toLowerCase()) : undefined;

export const osvLink = (id: string) => `https://osv.dev/vulnerability/${encodeURIComponent(id)}`;
export const osvPackageLink = (eco: Ecosystem, name: string) =>
  `https://osv.dev/list?ecosystem=${encodeURIComponent(eco)}&q=${encodeURIComponent(name)}`;
export const eolLink = (product: string) => `https://endoflife.date/${encodeURIComponent(product)}`;

/** Advisory count in words; never implies safety. */
export function advisoryText(count: number | null, more: boolean): string {
  if (count === null) return "Not checked yet";
  if (count === 0)
    return "No advisories recorded in OSV.dev for this package. This does not mean it is safe.";
  return `${count}${more ? "+" : ""} known ${count === 1 && !more ? "advisory" : "advisories"} recorded in OSV.dev (all versions). Check which apply to the version you use.`;
}

/** Row as stored in `technology_lifecycle` (snake_case from the database). */
export interface LifecycleRow {
  item_id: string;
  eol_product: string | null;
  eol_cycle: string | null;
  package_ecosystem: Ecosystem | null;
  package_name: string | null;
  release_notes_url: string | null;
  eol_matched: string | null;
  eol_label: string | null;
  eol_releases: EolRelease[];
  eol_checked_at: string | null;
  eol_error: string | null;
  advisory_count: number | null;
  advisory_more: boolean;
  advisory_ids: string[];
  advisories_checked_at: string | null;
  advisory_error: string | null;
  licence: string | null;
  licence_version: string | null;
  licence_checked_at: string | null;
  licence_error: string | null;
  licence_previous: string | null;
  licence_changed_at: string | null;
}
export const LIFECYCLE_COLUMNS =
  "item_id,eol_product,eol_cycle,package_ecosystem,package_name,release_notes_url,eol_matched,eol_label,eol_releases,eol_checked_at,eol_error,advisory_count,advisory_more,advisory_ids,advisories_checked_at,advisory_error,licence,licence_version,licence_checked_at,licence_error,licence_previous,licence_changed_at";

// ---------- AI release-notes summary (switch `ai_release_notes`) ----------
const str = { type: "string" } as const;
const strList = { type: "array", items: str } as const;
export interface ReleaseNotesSummary {
  /** Release or version range the notes cover, as written on the page. */
  covers: string;
  breaking: string[];
  licence: string[];
  security: string[];
  /** Other changes that need action (deprecations, removed support, required upgrades). */
  actions: string[];
  /** One sentence for the owner; says plainly when the page had nothing relevant. */
  summary: string;
}
export const RELEASE_NOTES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["covers", "breaking", "licence", "security", "actions", "summary"],
  properties: {
    covers: str,
    breaking: strList,
    licence: strList,
    security: strList,
    actions: strList,
    summary: str,
  },
} as const;
