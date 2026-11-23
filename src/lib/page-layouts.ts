/**
 * Site-wide page layouts (Settings › Appearance). Purely presentational: a layout changes how the
 * technology page or the GovCom overview is arranged, never which content, actions or permissions
 * apply. Values must match the public settings projection (migration 0138).
 */
export const TECH_PAGE_LAYOUTS = ["classic", "brief", "dossier", "board"] as const;
export type TechPageLayout = (typeof TECH_PAGE_LAYOUTS)[number];
export const GOVCOM_LAYOUTS = ["classic", "mission", "boardroom"] as const;
export type GovcomLayout = (typeof GOVCOM_LAYOUTS)[number];

export const TECH_PAGE_LAYOUT_INFO: { id: TechPageLayout; name: string; description: string }[] = [
  {
    id: "classic",
    name: "Classic",
    description: "Header card with a facts column and section tabs.",
  },
  {
    id: "brief",
    name: "Mission Brief",
    description: "Dark header with a ring gauge, vital-sign cards and a side section index.",
  },
  {
    id: "dossier",
    name: "Decision Dossier",
    description: "Editorial: large name, use or avoid at a glance, and a fact sheet beside it.",
  },
  {
    id: "board",
    name: "Signal Board",
    description: "Dashboard tiles: position, health, review countdown, security and next step.",
  },
];

export const GOVCOM_LAYOUT_INFO: { id: GovcomLayout; name: string; description: string }[] = [
  { id: "classic", name: "Classic", description: "Tabs with stage counts and summary cards." },
  {
    id: "mission",
    name: "Mission Control",
    description: "Side menu with counts, next-board countdown and the pipeline as columns.",
  },
  {
    id: "boardroom",
    name: "Board Room",
    description: "The next meeting's agenda first, with a quarter scoreboard beside it.",
  },
];

export function parseTechPageLayout(v: unknown): TechPageLayout {
  return typeof v === "string" && (TECH_PAGE_LAYOUTS as readonly string[]).includes(v)
    ? (v as TechPageLayout)
    : "classic";
}
export function parseGovcomLayout(v: unknown): GovcomLayout {
  return typeof v === "string" && (GOVCOM_LAYOUTS as readonly string[]).includes(v)
    ? (v as GovcomLayout)
    : "classic";
}
