import type { RadarItem } from "./radar-types";

export const DEFAULT_FIELDS = [
  "techChampion",
  "teamsUsing",
  "license",
  "securityStatus",
  "nextReviewDate",
  "documentationUrl",
] as const;
export type DefaultField = (typeof DEFAULT_FIELDS)[number];
export type ItemDefaults = Partial<Record<DefaultField, string>>;

/** Fills only the empty fields of an item with the saved defaults. */
export function applyDefaults(item: RadarItem, defaults: ItemDefaults | undefined): RadarItem {
  if (!defaults) return item;
  const next = { ...item };
  for (const key of DEFAULT_FIELDS) {
    const v = defaults[key]?.trim();
    if (v && !next[key]?.trim()) next[key] = v;
  }
  return next;
}
