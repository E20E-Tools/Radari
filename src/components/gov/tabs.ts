// Committee tab names, kept apart from GovShell so the route definition stays small.
export const GOV_TABS = [
  "overview",
  "pipeline",
  "meetings",
  "decisions",
  "execution",
  "targets",
  "team",
  "reports",
] as const;
export type GovTab = (typeof GOV_TABS)[number];
