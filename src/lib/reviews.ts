import type { RadarItem, RingId } from "./radar-types";

export type Criticality = "low" | "normal" | "high" | "critical";
export interface Stewardship {
  item_id: string;
  owner_user_id: string | null;
  owner_team: string;
  criticality: Criticality;
  next_review: string | null;
  last_reviewed: string | null;
  plan_kind: "none" | "adoption" | "deprecation";
  replacement_id: string | null;
  migration_milestone: string;
  sunset_date: string | null;
  dependencies: string[];
  adr_links: string[];
  revision: number;
}
export interface CyclePolicy {
  ring: RingId;
  criticality: Criticality;
  cycle_days: number;
}

export const DEFAULT_CYCLE_DAYS: Record<RingId, number> = {
  adopt: 365,
  trial: 180,
  assess: 90,
  hold: 180,
};

/** Cycle for a ring+criticality: exact policy, else ring "normal" policy, else default. Critical never exceeds 90 days. */
export function cycleDays(ring: RingId, crit: Criticality, policies: CyclePolicy[]): number {
  const exact = policies.find((p) => p.ring === ring && p.criticality === crit)?.cycle_days;
  const base =
    exact ??
    policies.find((p) => p.ring === ring && p.criticality === "normal")?.cycle_days ??
    DEFAULT_CYCLE_DAYS[ring];
  return crit === "critical" ? Math.min(base, 90) : base;
}

export interface ReviewRow {
  item: RadarItem;
  owner: string;
  ownerless: boolean;
  due: string | null;
  overdue: boolean;
  daysLeft: number | null;
  sunset: string | null;
  replacement: string | null;
  plan: Stewardship["plan_kind"];
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

/** Review scheduling comes from the item's canonical date; stewardship supplies ownership/plan. */
export function buildRows(items: RadarItem[], stew: Stewardship[], today: string): ReviewRow[] {
  const map = new Map(stew.map((s) => [s.item_id, s]));
  return items.map((item) => {
    const s = map.get(item.id);
    const due = item.nextReviewDate || null;
    const owner = (s?.owner_team || item.techChampion || "").trim();
    const daysLeft = due ? dayDiff(due, today) : null;
    return {
      item,
      owner,
      ownerless: !owner && !s?.owner_user_id,
      due,
      overdue: daysLeft !== null && daysLeft < 0,
      daysLeft,
      sunset: s?.sunset_date ?? null,
      replacement: s?.replacement_id ?? null,
      plan: s?.plan_kind ?? "none",
    };
  });
}

export type ReviewFilter = "all" | "overdue" | "ownerless" | "due30" | "retiring" | "unscheduled";
export const REVIEW_FILTERS: readonly ReviewFilter[] = [
  "all",
  "overdue",
  "ownerless",
  "due30",
  "retiring",
  "unscheduled",
];
export function filterRows(rows: ReviewRow[], f: ReviewFilter, today: string): ReviewRow[] {
  switch (f) {
    case "overdue":
      return rows.filter((r) => r.overdue);
    case "ownerless":
      return rows.filter((r) => r.ownerless);
    case "due30":
      return rows.filter((r) => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= 30);
    case "retiring":
      return rows.filter(
        (r) => r.plan === "deprecation" || (r.sunset !== null && r.sunset >= today),
      );
    case "unscheduled":
      return rows.filter((r) => !r.due);
    default:
      return rows;
  }
}

export function reviewStats(rows: ReviewRow[], today: string) {
  return {
    total: rows.length,
    overdue: rows.filter((r) => r.overdue).length,
    ownerless: rows.filter((r) => r.ownerless).length,
    unscheduled: rows.filter((r) => !r.due).length,
    due30: filterRows(rows, "due30", today).length,
    retiring: filterRows(rows, "retiring", today).length,
  };
}

/** Groups due dates by YYYY-MM-DD for one calendar month (YYYY-MM). */
export function monthCalendar(rows: ReviewRow[], month: string): Map<string, ReviewRow[]> {
  const m = new Map<string, ReviewRow[]>();
  for (const r of rows) {
    for (const d of [r.due, r.sunset])
      if (d && d.startsWith(month)) m.set(d, [...(m.get(d) ?? []), r]);
  }
  return m;
}

export function validateExtension(
  current: string | null,
  next: string,
  reason: string,
  today: string,
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return "invalid-date";
  if (next <= today) return "not-future";
  if (current && next <= current) return "not-later";
  if (reason.trim().length < 5) return "reason-required";
  return null;
}

export const parseList = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);
export const badAdrLinks = (links: string[]) => links.filter((l) => !/^https:\/\/\S+$/.test(l));
