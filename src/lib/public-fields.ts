import type { RadarItem } from "./radar-types";

/**
 * Every technology field and whether the public API / public CSV may include it. `satisfies`
 * makes a new RadarItem field a type error until someone decides here, so nothing internal
 * reaches outside users by default. The public export list (EXPORT_FIELDS in search.ts) must
 * match the "public" entries; a unit test checks that.
 */
export const FIELD_VISIBILITY = {
  id: "public",
  name: "public",
  quadrant: "public",
  ring: "public",
  status: "public",
  tags: "public",
  description: "public",
  rationale: "public",
  // Shown on the site, not in the API (yet): add to EXPORT_FIELDS before changing these.
  badge: "internal",
  history: "internal",
  pos: "internal",
  recommendedAlternative: "internal",
  whenToUse: "internal",
  whenNotToUse: "internal",
  techChampion: "internal",
  teamsUsing: "internal",
  license: "internal",
  securityStatus: "internal",
  nextReviewDate: "internal",
  documentationUrl: "internal",
  adrUrl: "internal",
  strategyObjective: "internal",
  // Legacy Arabic values: kept in storage, never shown or exported.
  nameAr: "internal",
  badgeAr: "internal",
  descriptionAr: "internal",
  rationaleAr: "internal",
} as const satisfies Record<keyof RadarItem, "public" | "internal">;
