import type { RadarItem } from "./radar-types";
import { securityState } from "./radar-indicators";

/**
 * Technology health score (0–100) with a visible breakdown. This module is the only place the
 * formula lives: pages and lists call `healthScore`, nothing stores the result, and nobody can
 * edit it. Each factor earns part of its weight; a factor whose data does not exist (only the
 * end-of-support date today) is "not counted" and the other weights are scaled up so the score
 * still runs from 0 to 100.
 *
 * Weights (sum 100):
 * - review freshness 25: next review in the future = full; up to 90 days overdue = half;
 *   longer overdue or no review date = none.
 * - named owner 20: a champion or stewardship owner (person or team) is named.
 * - security status 20: approved (any recorded status that is not pending or not approved) = full;
 *   pending = half; not approved or not recorded = none.
 * - teams using it 15: none = 0, one = 50%, two = 75%, three or more = full.
 * - documentation link 10: an https link is recorded.
 * - end of support 10 (only when the date is known): more than 180 days away = full; within 180
 *   days = half; already past = none.
 */
export type HealthFactorKey = "review" | "owner" | "security" | "teams" | "docs" | "support";
export interface HealthFactor {
  key: HealthFactorKey;
  label: string;
  /** Maximum points before rescaling. */
  weight: number;
  /** Share earned, 0–1; null when the data does not exist and the factor is not counted. */
  share: number | null;
  /** Points contributed to the final score after rescaling (0 when not counted). */
  points: number;
  detail: string;
}
export type HealthBand = "good" | "fair" | "poor";
export interface HealthScore {
  score: number;
  band: HealthBand;
  factors: HealthFactor[];
}
export interface HealthInput {
  /** Canonical review date (radar item `nextReviewDate`), YYYY-MM-DD or YYYY-MM. */
  nextReviewDate?: string | null | undefined;
  ownerNamed: boolean;
  securityStatus?: string | null | undefined;
  teamCount: number;
  documentationUrl?: string | null | undefined;
  /** Vendor or community end-of-support date when known (YYYY-MM-DD); null = not available. */
  endOfSupport?: string | null | undefined;
}

export const HEALTH_WEIGHTS: Record<HealthFactorKey, number> = {
  review: 25,
  owner: 20,
  security: 20,
  teams: 15,
  docs: 10,
  support: 10,
};
export const HEALTH_LABELS: Record<HealthFactorKey, string> = {
  review: "Review freshness",
  owner: "Named owner",
  security: "Security status",
  teams: "Teams using it",
  docs: "Documentation link",
  support: "End of support",
};
export const OVERDUE_GRACE_DAYS = 90;
export const SUPPORT_WARNING_DAYS = 180;

/** Whole days from `from` to `to` (both YYYY-MM-DD; YYYY-MM means the first of the month). */
export function daysBetween(from: string, to: string): number | null {
  const a = parseDay(from);
  const b = parseDay(to);
  return a === null || b === null ? null : Math.round((b - a) / 86_400_000);
}
function parseDay(v: string | null | undefined): number | null {
  const s = (v ?? "").trim();
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3] ?? "1"));
  const d = new Date(t);
  if (d.getUTCMonth() !== Number(m[2]) - 1) return null; // 2026-02-31 and similar
  return t;
}

function reviewFactor(next: string | null | undefined, today: string) {
  const days = next ? daysBetween(today, next) : null;
  if (days === null) return { share: 0, detail: "No review date" };
  if (days >= 0) return { share: 1, detail: `Next review in ${days} day${days === 1 ? "" : "s"}` };
  const late = -days;
  return {
    share: late <= OVERDUE_GRACE_DAYS ? 0.5 : 0,
    detail: `Review overdue by ${late} day${late === 1 ? "" : "s"}`,
  };
}
function securityFactor(v: string | null | undefined) {
  const text = (v ?? "").trim();
  if (!text) return { share: 0, detail: "Not recorded" };
  const state = securityState(text);
  if (state === "blocked") return { share: 0, detail: text };
  if (state === "pending") return { share: 0.5, detail: text };
  return { share: 1, detail: text };
}
function teamsFactor(n: number) {
  const count = Math.max(0, Math.floor(n || 0));
  const share = count === 0 ? 0 : count === 1 ? 0.5 : count === 2 ? 0.75 : 1;
  return {
    share,
    detail: count === 0 ? "No teams recorded" : `${count} team${count === 1 ? "" : "s"}`,
  };
}
function supportFactor(date: string | null | undefined, today: string) {
  const days = date ? daysBetween(today, date) : null;
  if (days === null) return { share: null, detail: "Not available — not counted" };
  if (days < 0) return { share: 0, detail: `Support ended ${date}` };
  return {
    share: days > SUPPORT_WARNING_DAYS ? 1 : 0.5,
    detail: `Support ends ${date} (${days} day${days === 1 ? "" : "s"})`,
  };
}
function isHttpsLink(v: string | null | undefined): boolean {
  try {
    return new URL((v ?? "").trim()).protocol === "https:";
  } catch {
    return false;
  }
}

/** The score for one technology. `today` is YYYY-MM-DD so results never depend on the clock. */
export function healthScore(input: HealthInput, today: string): HealthScore {
  const raw: Array<{ key: HealthFactorKey; share: number | null; detail: string }> = [
    { key: "review", ...reviewFactor(input.nextReviewDate, today) },
    {
      key: "owner",
      share: input.ownerNamed ? 1 : 0,
      detail: input.ownerNamed ? "Owner named" : "No owner",
    },
    { key: "security", ...securityFactor(input.securityStatus) },
    { key: "teams", ...teamsFactor(input.teamCount) },
    {
      key: "docs",
      share: isHttpsLink(input.documentationUrl) ? 1 : 0,
      detail: isHttpsLink(input.documentationUrl) ? "Link recorded" : "No https link",
    },
    { key: "support", ...supportFactor(input.endOfSupport, today) },
  ];
  const counted = raw.reduce((s, f) => s + (f.share === null ? 0 : HEALTH_WEIGHTS[f.key]), 0);
  const scale = counted ? 100 / counted : 0;
  const factors: HealthFactor[] = raw.map((f) => ({
    key: f.key,
    label: HEALTH_LABELS[f.key],
    weight: HEALTH_WEIGHTS[f.key],
    share: f.share,
    points: f.share === null ? 0 : Math.round(HEALTH_WEIGHTS[f.key] * f.share * scale * 10) / 10,
    detail: f.detail,
  }));
  const score = Math.max(0, Math.min(100, Math.round(factors.reduce((s, f) => s + f.points, 0))));
  return { score, band: healthBand(score), factors };
}

export function healthBand(score: number): HealthBand {
  return score >= 80 ? "good" : score >= 50 ? "fair" : "poor";
}

/** Team names from the free-text "Teams using it" field (comma, semicolon or new line). */
export function countTeamsText(v: string | null | undefined): number {
  return new Set(
    (v ?? "")
      .split(/[,;\n]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  ).size;
}

export interface HealthContext {
  /** Stewardship owner (person or team), when the caller can read it. */
  stewardOwner?: boolean | undefined;
  /** Teams recorded in team usage; when absent the free-text field is counted. */
  usageTeams?: number | undefined;
  endOfSupport?: string | null | undefined;
}

/** Builds the input from a radar item plus optional richer data the caller already has. */
export function healthInputFor(item: RadarItem, ctx: HealthContext = {}): HealthInput {
  return {
    nextReviewDate: item.nextReviewDate ?? null,
    ownerNamed: !!item.techChampion?.trim() || !!ctx.stewardOwner,
    securityStatus: item.securityStatus ?? null,
    teamCount: ctx.usageTeams ?? countTeamsText(item.teamsUsing),
    documentationUrl: item.documentationUrl ?? null,
    endOfSupport: ctx.endOfSupport ?? null,
  };
}

export type HealthSortKey = "score" | "name";
export interface HealthRow {
  item: RadarItem;
  health: HealthScore;
}
/** Sorted rows for the dashboard list; ties fall back to the name so the order is stable. */
export function sortHealthRows(
  rows: readonly HealthRow[],
  key: HealthSortKey,
  dir: "asc" | "desc",
): HealthRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const byName = a.item.name.localeCompare(b.item.name);
    if (key === "name") return sign * byName || a.item.id.localeCompare(b.item.id);
    return sign * (a.health.score - b.health.score) || byName || a.item.id.localeCompare(b.item.id);
  });
}
