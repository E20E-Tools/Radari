import type { RadarItem } from "./radar-types";
import { itemUsedByTeam } from "./team-filter";

export const REPORT_FIELDS = [
  ["id", "ID"],
  ["name", "Name"],
  ["quadrant", "Quadrant"],
  ["ring", "Ring"],
  ["status", "Change status"],
  ["badge", "Label"],
  ["tags", "Tags"],
  ["description", "Description"],
  ["rationale", "Rationale"],
  ["recommendedAlternative", "Recommended alternative"],
  ["whenToUse", "When to use"],
  ["whenNotToUse", "When not to use"],
  ["techChampion", "Technology champion"],
  ["teamsUsing", "Teams"],
  ["license", "License"],
  ["securityStatus", "Security status"],
  ["nextReviewDate", "Next review date"],
  ["documentationUrl", "Documentation URL"],
  ["adrUrl", "ADR URL"],
] as const;
export type ReportField = (typeof REPORT_FIELDS)[number][0];
export const DEFAULT_REPORT_FIELDS: ReportField[] = [
  "name",
  "quadrant",
  "ring",
  "status",
  "tags",
  "description",
  "rationale",
  "teamsUsing",
  "license",
  "securityStatus",
  "nextReviewDate",
];
export type ReportFilters = {
  query: string;
  quadrant: string;
  ring: string;
  status: string;
  tag: string;
  team: string;
  badge: string;
  techChampion: string;
  license: string;
  securityStatus: string;
  recommendedAlternative: string;
  reviewFrom: string;
  reviewTo: string;
  historyFrom: string;
  historyTo: string;
  documentation: string;
  adr: string;
  followedOnly: boolean;
};
export const EMPTY_REPORT_FILTERS: ReportFilters = {
  query: "",
  quadrant: "",
  ring: "",
  status: "",
  tag: "",
  team: "",
  badge: "",
  techChampion: "",
  license: "",
  securityStatus: "",
  recommendedAlternative: "",
  reviewFrom: "",
  reviewTo: "",
  historyFrom: "",
  historyTo: "",
  documentation: "",
  adr: "",
  followedOnly: false,
};
export function inReportDateRange(date: string, from: string, to: string): boolean {
  const day = date.slice(0, 10);
  return Boolean(day) && (!from || day >= from) && (!to || day <= to);
}
export function filterReportItems(
  items: RadarItem[],
  filters: ReportFilters,
  followed: string[] = [],
): RadarItem[] {
  const query = filters.query.trim().toLowerCase();
  return items.filter((item) => {
    if (
      query &&
      !REPORT_FIELDS.map(([key]) => String(item[key] ?? ""))
        .join(" ")
        .toLowerCase()
        .includes(query)
    )
      return false;
    for (const key of [
      "quadrant",
      "ring",
      "status",
      "badge",
      "techChampion",
      "license",
      "securityStatus",
      "recommendedAlternative",
    ] as const) {
      if (filters[key] && String(item[key] ?? "") !== filters[key]) return false;
    }
    if (filters.tag && !item.tags.includes(filters.tag)) return false;
    if (filters.team && !itemUsedByTeam(item, filters.team)) return false;
    if (filters.followedOnly && !followed.includes(item.id)) return false;
    if (
      (filters.reviewFrom || filters.reviewTo) &&
      !inReportDateRange(item.nextReviewDate ?? "", filters.reviewFrom, filters.reviewTo)
    )
      return false;
    if (
      (filters.historyFrom || filters.historyTo) &&
      !item.history.some((h) => inReportDateRange(h.date, filters.historyFrom, filters.historyTo))
    )
      return false;
    for (const [filter, field] of [
      [filters.documentation, item.documentationUrl],
      [filters.adr, item.adrUrl],
    ]) {
      if (filter === "yes" && !field?.trim()) return false;
      if (filter === "no" && field?.trim()) return false;
    }
    return true;
  });
}

/** A selection never adds rows that are outside the current filters. */
export function selectedReportItems(items: RadarItem[], selected: string[] | null): RadarItem[] {
  return selected === null ? items : items.filter((item) => selected.includes(item.id));
}
