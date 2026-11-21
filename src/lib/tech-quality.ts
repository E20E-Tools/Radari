import type { RadarItem } from "./radar-types";
import { reviewState, securityState } from "./radar-indicators";

/**
 * Two at-a-glance measures for a technology:
 * - risk: how much attention it needs (Hold, security, overdue review, no owner, dependents);
 * - completeness: how much of the information people rely on is filled in.
 * Both are explained, never a bare number.
 */
export interface RiskFactor {
  label: string;
  points: number;
}
export interface RiskScore {
  score: number; // 0-100
  level: "low" | "medium" | "high";
  factors: RiskFactor[];
}

export function riskScore(
  item: Pick<RadarItem, "ring" | "securityStatus" | "nextReviewDate" | "license">,
  opts: { ownerless: boolean; dependents: number; today?: Date },
): RiskScore {
  const f: RiskFactor[] = [];
  if (item.ring === "hold") f.push({ label: "On Hold: should be replaced", points: 30 });
  const sec = securityState(item.securityStatus);
  if (sec === "blocked") f.push({ label: "Security not approved", points: 30 });
  else if (sec === "pending") f.push({ label: "Security review pending", points: 15 });
  const review = reviewState(item.nextReviewDate, opts.today);
  if (review === "overdue") f.push({ label: "Review overdue", points: 15 });
  else if (!item.nextReviewDate) f.push({ label: "No review date", points: 5 });
  if (opts.ownerless) f.push({ label: "No owner", points: 10 });
  if (opts.dependents > 0) {
    // More dependents means more is affected when something goes wrong.
    const pts = Math.min(15, opts.dependents * 3);
    f.push({
      label: `${opts.dependents} technolog${opts.dependents === 1 ? "y depends" : "ies depend"} on it`,
      points: pts,
    });
  }
  if (!item.license?.trim()) f.push({ label: "Licence not recorded", points: 5 });
  const score = Math.min(
    100,
    f.reduce((s, x) => s + x.points, 0),
  );
  return { score, level: score >= 45 ? "high" : score >= 20 ? "medium" : "low", factors: f };
}

/** Fields people rely on, with the label shown when one is missing. */
export const COMPLETENESS_FIELDS: { key: keyof RadarItem; label: string }[] = [
  { key: "description", label: "Description" },
  { key: "rationale", label: "Why it is in this ring" },
  { key: "whenToUse", label: "When to use" },
  { key: "whenNotToUse", label: "When not to use" },
  { key: "recommendedAlternative", label: "Recommended alternative" },
  { key: "techChampion", label: "Owner / champion" },
  { key: "teamsUsing", label: "Teams using it" },
  { key: "license", label: "Licence" },
  { key: "securityStatus", label: "Cybersecurity approval" },
  { key: "nextReviewDate", label: "Next review date" },
  { key: "documentationUrl", label: "Documentation link" },
];

export function completeness(item: Partial<RadarItem>): { percent: number; missing: string[] } {
  const missing = COMPLETENESS_FIELDS.filter((f) => {
    const v = item[f.key];
    return typeof v !== "string" || !v.trim();
  }).map((f) => f.label);
  const percent = Math.round(
    ((COMPLETENESS_FIELDS.length - missing.length) / COMPLETENESS_FIELDS.length) * 100,
  );
  return { percent, missing };
}

export interface SectionCompleteness {
  id: string;
  count: number;
  percent: number;
  /** Technologies missing each key field. */
  missing: { owner: number; licence: number; review: number; security: number };
}

/** Average completeness per section, plus counts of the fields people look for most. */
export function completenessBySection(items: Partial<RadarItem>[]): SectionCompleteness[] {
  const by = new Map<string, Partial<RadarItem>[]>();
  for (const i of items) {
    const k = i.quadrant ?? "";
    by.set(k, [...(by.get(k) ?? []), i]);
  }
  const blank = (v: unknown) => typeof v !== "string" || !v.trim();
  return [...by.entries()]
    .map(([id, list]) => ({
      id,
      count: list.length,
      percent: Math.round(list.reduce((n, i) => n + completeness(i).percent, 0) / list.length),
      missing: {
        owner: list.filter((i) => blank(i.techChampion)).length,
        licence: list.filter((i) => blank(i.license)).length,
        review: list.filter((i) => blank(i.nextReviewDate)).length,
        security: list.filter((i) => blank(i.securityStatus)).length,
      },
    }))
    .sort((a, b) => a.percent - b.percent);
}
