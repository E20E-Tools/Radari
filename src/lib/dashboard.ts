import type { RadarItem, RingId } from "./radar-types";

export type SecurityFilter = "any" | "approved" | "not_approved";
export interface DashboardFilters {
  q: string;
  section: string;
  ring: "" | RingId;
  security: SecurityFilter;
  owner: string;
  team: string;
  unassigned: boolean;
  overdue: boolean;
  newlyAdded: boolean;
  changedEdition: boolean;
  archived: boolean;
}

export const EMPTY_FILTERS: DashboardFilters = {
  q: "",
  section: "",
  ring: "",
  security: "any",
  owner: "",
  team: "",
  unassigned: false,
  overdue: false,
  newlyAdded: false,
  changedEdition: false,
  archived: false,
};

/** Keep only known keys with the right types — saved views are user-supplied JSON. */
export function sanitizeFilters(raw: unknown): DashboardFilters {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string).slice(0, 100) : "");
  const bool = (k: string) => o[k] === true;
  const ring = str("ring");
  const sec = str("security");
  return {
    q: str("q"),
    section: str("section"),
    ring: (["adopt", "trial", "assess", "hold"].includes(ring)
      ? ring
      : "") as DashboardFilters["ring"],
    security: sec === "approved" || sec === "not_approved" ? sec : "any",
    owner: str("owner"),
    team: str("team"),
    unassigned: bool("unassigned"),
    overdue: bool("overdue"),
    newlyAdded: bool("newlyAdded"),
    changedEdition: bool("changedEdition"),
    archived: bool("archived"),
  };
}

/** Fold Arabic letter variants and diacritics so "legacy input" matches "legacy input". */
export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[\u0625\u0623\u0622\u0671]/g, "\u0627")
    .replace(/\u0649/g, "\u064a")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u064a")
    .replace(/\s+/g, " ")
    .trim();
}

/** Arabic search terms → English equivalents found in names/tags. */
export const AR_SYNONYMS: Record<string, string[]> = {
  "\u0633\u062d\u0627\u0628\u0647": ["cloud", "aws", "azure", "gcp"],
  "\u062d\u0627\u0648\u064a\u0627\u062a": ["container", "docker", "kubernetes"],
  "\u062d\u0627\u0648\u064a\u0647": ["container", "docker", "kubernetes"],
  "\u0642\u0627\u0639\u062f\u0647 \u0628\u064a\u0627\u0646\u0627\u062a": ["database", "sql", "db"],
  "\u0642\u0648\u0627\u0639\u062f \u0628\u064a\u0627\u0646\u0627\u062a": ["database", "sql", "db"],
  "\u0628\u064a\u0627\u0646\u0627\u062a": ["data"],
  "\u0627\u0645\u0646": ["security"],
  "\u062d\u0645\u0627\u064a\u0647": ["security"],
  "\u0630\u0643\u0627\u0621 \u0627\u0635\u0637\u0646\u0627\u0639\u064a": ["ai", "ml", "llm"],
  "\u062a\u0639\u0644\u0645 \u0627\u0644\u064a": ["ml", "machine learning"],
  "\u0648\u0627\u062c\u0647\u0647": ["frontend", "ui", "api"],
  "\u0645\u0631\u0627\u0642\u0628\u0647": ["observability", "monitoring"],
  "\u0634\u0628\u0643\u0647": ["network", "mesh"],
  "\u0627\u062e\u062a\u0628\u0627\u0631": ["test", "testing"],
  "\u0644\u063a\u0647": ["language"],
  "\u0645\u0646\u0635\u0647": ["platform"],
  "\u0627\u062f\u0627\u0647": ["tool"],
};

export function expandQuery(q: string): string[] {
  const n = normalizeSearch(q);
  if (!n) return [];
  const out = new Set([n]);
  for (const [ar, en] of Object.entries(AR_SYNONYMS))
    if (n.includes(ar)) en.forEach((e) => out.add(e));
  return [...out];
}

export const isSecurityApproved = (i: RadarItem) =>
  /approved|\u0645\u0639\u062a\u0645\u062f|\u0645\u0648\u0627\u0641\u0642/i.test(
    i.securityStatus ?? "",
  );
export const isUnassigned = (i: RadarItem) => !(i.techChampion ?? "").trim();
export function isReviewOverdue(i: RadarItem, today: string): boolean {
  const d = (i.nextReviewDate ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d < today;
}
export const needsReview = (i: RadarItem, today: string) =>
  !i.nextReviewDate || isReviewOverdue(i, today);

export interface EditionRef {
  ring: string;
  quadrant: string;
}
export interface FilterCtx {
  today: string;
  edition: Map<string, EditionRef> | null;
}

export function changedSinceEdition(
  i: RadarItem,
  edition: Map<string, EditionRef> | null,
): boolean {
  if (!edition) return false;
  const e = edition.get(i.id);
  return !e || e.ring !== i.ring || e.quadrant !== i.quadrant;
}

export function matches(i: RadarItem, f: DashboardFilters, ctx: FilterCtx): boolean {
  if (f.section && i.quadrant !== f.section) return false;
  if (f.ring && i.ring !== f.ring) return false;
  if (f.security === "approved" && !isSecurityApproved(i)) return false;
  if (f.security === "not_approved" && isSecurityApproved(i)) return false;
  if (f.owner && !normalizeSearch(i.techChampion ?? "").includes(normalizeSearch(f.owner)))
    return false;
  if (f.team && !normalizeSearch(i.teamsUsing ?? "").includes(normalizeSearch(f.team)))
    return false;
  if (f.unassigned && !isUnassigned(i)) return false;
  if (f.overdue && !isReviewOverdue(i, ctx.today)) return false;
  if (f.newlyAdded && i.status !== "new") return false;
  if (f.changedEdition && !changedSinceEdition(i, ctx.edition)) return false;
  const terms = expandQuery(f.q);
  if (terms.length) {
    const hay = normalizeSearch(
      [i.name, i.description, ...i.tags, i.techChampion ?? "", i.teamsUsing ?? ""].join(" "),
    );
    if (!terms.some((t) => hay.includes(t))) return false;
  }
  return true;
}

export function filterItems(items: RadarItem[], f: DashboardFilters, ctx: FilterCtx): RadarItem[] {
  return items.filter((i) => matches(i, f, ctx));
}

export interface Kpis {
  total: number;
  needingReview: number;
  overdue: number;
  unassigned: number;
  health: number;
}
/** Health = share of items that have an owner, security approval and a current review date (0–100). */
export function computeKpis(items: RadarItem[], today: string): Kpis {
  const healthy = items.filter(
    (i) => !isUnassigned(i) && isSecurityApproved(i) && !needsReview(i, today),
  ).length;
  return {
    total: items.length,
    needingReview: items.filter((i) => needsReview(i, today)).length,
    overdue: items.filter((i) => isReviewOverdue(i, today)).length,
    unassigned: items.filter(isUnassigned).length,
    health: items.length ? Math.round((healthy / items.length) * 100) : 0,
  };
}

export interface BulkResult {
  id: string;
  name: string;
  ok: boolean;
  error?: string;
}
export function summarizeBulk(results: BulkResult[]) {
  const ok = results.filter((r) => r.ok).length;
  return { ok, failed: results.length - ok, failures: results.filter((r) => !r.ok) };
}
