export type RingId = "adopt" | "trial" | "assess" | "hold";
export type QuadrantId = string;

export interface Category {
  id: string;
  name: string;
  /** Legacy stored Arabic value; kept unchanged on save, never shown or edited. */
  nameAr?: string | undefined;
  /** Optional quadrant tint (hex), chosen by admins. */
  color?: string | undefined;
}

export interface RadarSettings {
  /** Shared display-only frame for entry, sign-in, reset and MFA. */
  loginStyle?: import("@/lib/login-style").LoginStyle | undefined;
  title: string;
  /** Legacy stored Arabic value; kept unchanged on save, never shown or edited. */
  titleAr?: string | undefined;
  logo: string;
  /** Legacy stored switch; unused since the interface became English-only. */
  arabicEnabled?: boolean | undefined;
  /** Public About dialog text; no secrets or security settings. */
  about?: import("@/lib/about-app").AboutInfo | undefined;
  /** Radar display size in percent of the default (60–150). */
  size?: number | undefined;
  colorTheme?: "classic" | "emerald" | "rose" | "graphite" | "hub" | undefined;
  /** Shared visual design, independent of the site colour palette. */
  designTheme?: import("@/lib/design-theme").DesignThemeId | undefined;
  /** Design themes an admin removed from the Appearance gallery (restorable; never the active one). */
  hiddenDesignThemes?: import("@/lib/design-theme").DesignThemeId[] | undefined;
  /** Shared light/night mode; absent or auto preserves the theme's original mode. */
  siteMode?: "auto" | "light" | "dark" | undefined;
  /** Technology page layout (Settings › Appearance); presentation only. */
  techPageLayout?: import("@/lib/page-layouts").TechPageLayout | undefined;
  /** Requests page arrangement (Settings › Appearance); presentation only. */
  requestsLayout?: import("@/lib/requests-layout").RequestsLayout | undefined;
  /** Reports views (Settings › Appearance); presentation only. */
  reportsViews?: import("@/lib/reports-views").ReportsViews | undefined;
  /** GovCom part views (Settings › Appearance); presentation only. */
  govcomParts?: import("@/lib/govcom-parts").GovcomParts | undefined;
  /** GovCom overview layout (Settings › Appearance); presentation only. */
  govcomLayout?: import("@/lib/page-layouts").GovcomLayout | undefined;
  /** Shared Settings-only visual style; never a personal browser override. */
  settingsStyle?: import("@/lib/settings-style").SettingsStyleId | undefined;
  /** Font pairing for the site title, technologies, sections and rings. */
  fontTheme?: "modern" | "classic" | "rounded" | "mono" | "elegant" | "hub" | undefined;
  footerFirst?: string | undefined;
  footerSecond?: string | undefined;
  /** Footer text before the heart (default "Build with"). */
  footerPrefix?: string | undefined;
  /** Optional https links for the two footer names; empty = plain text. */
  footerFirstUrl?: string | undefined;
  footerSecondUrl?: string | undefined;
  /** Company single sign-on (Active Directory) shown on the sign-in page. */
  ssoEnabled?: boolean | undefined;
  ssoDomain?: string | undefined;
  /** Invite-only: when non-empty, new sign-ups must use one of these email domains. */
  allowedDomains?: string[] | undefined;
  /** Hide password sign-in for non-admin flow; password always stays available via "Admin recovery". */
  ssoEnforced?: boolean | undefined;
  /** Admins must pass a second factor (authenticator app) before managing. */
  requireAdminMfa?: boolean | undefined;
  /** Controls home-screen guest entry only; public sharing remains available. */
  guestEntryEnabled?: boolean | undefined;
  /** Admin-edited permission matrix text (documentation only; never enforces access). */
  permissionMatrix?:
    { label: [string, string]; access: (boolean | [string, string])[] }[] | undefined;
  itemDefaults?:
    | Partial<
        Record<
          | "techChampion"
          | "teamsUsing"
          | "license"
          | "securityStatus"
          | "nextReviewDate"
          | "documentationUrl",
          string
        >
      >
    | undefined;
  /** Admin-edited top menu (display only; pages keep their own access checks). */
  navMenu?: import("@/lib/nav-menu").MenuEntry[] | undefined;
  /** Site default radar style (visual only); see radar-style.ts. */
  radarStyle?: import("@/lib/radar-style").RadarStyleId | undefined;
  /** Site default detail-panel style (visual only). */
  detailStyle?: import("@/lib/detail-style").DetailStyleId | undefined;
  /** Indicator groups shown on blips by default (all on when absent). */
  radarIndicators?: Partial<import("@/lib/radar-indicators").IndicatorSettings> | undefined;
  /** Legacy: retired tab-renaming feature; kept optional and ignored for stored-data compatibility. */
  adminTabLabels?:
    Partial<Record<"items" | "settings" | "people" | "ai" | "reports", string>> | undefined;
}
export type ChangeStatus = "new" | "moved-in" | "moved-out" | "no-change";

export interface HistoryEntry {
  date: string;
  ring: RingId;
  note: string;
  /** Legacy stored Arabic value; kept unchanged on save, never shown or edited. */
  noteAr?: string | undefined;
}

export interface RadarItem {
  id: string;
  name: string;
  /** Legacy stored Arabic value; kept unchanged on save, never shown or edited. */
  nameAr?: string | undefined;
  quadrant: QuadrantId;
  ring: RingId;
  status: ChangeStatus;
  tags: string[];
  /** Fixed label shown next to quadrant and ring (e.g. "Strategic"). */
  badge?: string | undefined;
  badgeAr?: string | undefined;
  description: string;
  /** Legacy stored Arabic value; kept unchanged on save, never shown or edited. */
  descriptionAr?: string | undefined;
  rationale: string;
  /** Legacy stored Arabic value; kept unchanged on save, never shown or edited. */
  rationaleAr?: string | undefined;
  history: HistoryEntry[];
  pos?: { x: number; y: number } | undefined;
  recommendedAlternative?: string | undefined;
  whenToUse?: string | undefined;
  whenNotToUse?: string | undefined;
  techChampion?: string | undefined;
  teamsUsing?: string | undefined;
  license?: string | undefined;
  securityStatus?: string | undefined;
  nextReviewDate?: string | undefined;
  documentationUrl?: string | undefined;
  adrUrl?: string | undefined;
  /** Optional strategic alignment proposed through the request workspace. */
  strategyObjective?: string | undefined;
}

export const RINGS: RingId[] = ["adopt", "trial", "assess", "hold"];
export const STATUSES: ChangeStatus[] = ["new", "moved-in", "moved-out", "no-change"];

export const RING_COLOR_VAR: Record<RingId, string> = {
  adopt: "var(--ring-adopt)",
  trial: "var(--ring-trial)",
  assess: "var(--ring-assess)",
  hold: "var(--ring-hold)",
};

export const RING_TEXT_CLASS: Record<RingId, string> = {
  adopt: "text-ring-adopt",
  trial: "text-ring-trial",
  assess: "text-ring-assess",
  hold: "text-ring-hold",
};
