/** Technology usage discovery: shared rules and pure report helpers (safe for the browser). */
import type { RingId } from "./radar-types";
import { ECOSYSTEMS, type Ecosystem } from "./usage-manifests";

/** The only host the worker calls. Exact origin; redirects are refused. */
export const GITHUB_API = "https://api.github.com";
export const ORG_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const REPO_NAME = /^[A-Za-z0-9_.-]{1,100}$/;
/** Env secret names an organization may point at (the token itself never reaches the database). */
export const TOKEN_SECRET_DEFAULT = "USAGE_GITHUB_TOKEN";
const TOKEN_SECRET = /^USAGE_GITHUB_TOKEN(_[A-Z0-9]{1,32})?$/;
export const isValidTokenSecret = (s: string) => TOKEN_SECRET.test(s);
/** Alias syntax (lower case); a trailing * matches by prefix. Mirrors the database check. */
export const ALIAS_PATTERN = /^[a-z0-9@][a-z0-9@/._:+-]{0,212}\*?$/;
export const ALIAS_ECOSYSTEMS = ["any", ...ECOSYSTEMS] as const;
export type AliasEcosystem = (typeof ALIAS_ECOSYSTEMS)[number];

export const USAGE_SCAN_LIMITS = {
  /** Whole scheduled run, all organizations. */
  runMs: 50_000,
  /** One GitHub request, headers and body. */
  requestMs: 8_000,
  orgsPerRun: 5,
  /** GitHub calls per organization per run (the token allows 5,000 an hour). */
  callsPerOrg: 600,
  /** Repository list pages of 100. */
  repoPages: 20,
  listBytes: 2 * 1024 * 1024,
  treeBytes: 4 * 1024 * 1024,
} as const;

export const ECOSYSTEM_LABEL: Record<Ecosystem, string> = {
  npm: "npm",
  maven: "Maven",
  gradle: "Gradle plugin",
  pypi: "Python",
  go: "Go",
  docker: "Docker image",
  nuget: "NuGet",
};

export interface UsageUse {
  repo: string;
  ecosystem: Ecosystem;
  package: string;
}
export interface UsageTechnology {
  item_id: string;
  name: string;
  ring: RingId;
  quadrant: string;
  repo_count: number;
  uses: UsageUse[];
}
export interface UsageMissing {
  ecosystem: Ecosystem;
  package: string;
  repo_count: number;
  sample: string[];
}
export interface UsageAlias {
  id: string;
  item_id: string | null;
  ecosystem: AliasEcosystem;
  alias: string;
  created_at: string;
}
export interface UsageOrg {
  id: string;
  org: string;
  /** Admins only. */
  token_secret: string | null;
  /** Admins only: whether the named server secret exists (presence, never the value). */
  secret_configured?: boolean;
  enabled: boolean;
  last_scan_at: string | null;
  last_status: "complete" | "partial" | "failed" | null;
  last_error: string | null;
  scan_requested: boolean;
  scanning: boolean;
  repo_count: number;
}
export interface UsageReport {
  technologies: UsageTechnology[];
  missing: UsageMissing[];
  missing_total: number;
  aliases: UsageAlias[];
  orgs: UsageOrg[];
  is_admin: boolean;
}

export interface UsageDrift {
  /** On Hold but still found in repositories. */
  holdInUse: UsageTechnology[];
  /** On Adopt but found nowhere. Empty until at least one scan has completed. */
  adoptUnused: UsageTechnology[];
  /** Found in repositories but not on the radar (and not ignored). */
  missing: UsageMissing[];
}

/** Drift lists. "Adopt but unused" is only meaningful after a complete scan of some organization. */
export function usageDrift(r: UsageReport): UsageDrift {
  const scanned = r.orgs.some((o) => o.last_status === "complete");
  return {
    holdInUse: r.technologies
      .filter((t) => t.ring === "hold" && t.repo_count > 0)
      .sort((a, b) => b.repo_count - a.repo_count || a.name.localeCompare(b.name)),
    adoptUnused: scanned
      ? r.technologies
          .filter((t) => t.ring === "adopt" && t.repo_count === 0)
          .sort((a, b) => a.name.localeCompare(b.name))
      : [],
    missing: r.missing,
  };
}

/** Repositories using one technology, with the matching packages per repository. */
export function reposFor(t: UsageTechnology): { repo: string; packages: string[] }[] {
  const by = new Map<string, Set<string>>();
  for (const u of t.uses) {
    const set = by.get(u.repo) ?? new Set<string>();
    set.add(u.package);
    by.set(u.repo, set);
  }
  return [...by]
    .map(([repo, set]) => ({ repo, packages: [...set].sort() }))
    .sort((a, b) => a.repo.localeCompare(b.repo));
}

/** A readable technology name for a pre-filled request ("org.postgresql:postgresql" → "postgresql"). */
export function suggestedName(m: Pick<UsageMissing, "ecosystem" | "package">): string {
  let n = m.package;
  if (m.ecosystem === "maven") n = n.split(":").pop() ?? n;
  else if (m.ecosystem === "docker" || m.ecosystem === "go") n = n.split("/").pop() ?? n;
  else if (m.ecosystem === "npm") n = n.replace(/^@[^/]+\//, "");
  return n.slice(0, 120);
}

/** Search parameters for the normal request flow, pre-filled with the package's name. */
export function requestSearch(m: Pick<UsageMissing, "ecosystem" | "package">) {
  return { item: "", tab: "new" as const, name: suggestedName(m) };
}

/** Normalises user alias input the way the database stores it. */
export function normalizeAlias(raw: string): string | null {
  const a = raw.trim().toLowerCase();
  return ALIAS_PATTERN.test(a) ? a : null;
}
