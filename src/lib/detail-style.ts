/**
 * Technology details panel styles. Purely presentational: a style only changes
 * how the details panel is laid out, never which content, actions or
 * permissions apply.
 */
import { parseReviewDay } from "@/lib/radar-indicators";
import { enTr, type Tr } from "@/lib/i18n";

export const DETAIL_STYLE_IDS = [
  "classic",
  "drawer",
  "mission",
  "glass",
  "bento",
  "brief",
  "dossier",
  "board",
] as const;
export type DetailStyleId = (typeof DETAIL_STYLE_IDS)[number];
export const DEFAULT_DETAIL_STYLE: DetailStyleId = "classic";
export type PersonalDetailStyle = DetailStyleId | "site";

export const DETAIL_STYLES: { id: DetailStyleId; name: string; description: string }[] = [
  { id: "classic", name: "Classic Card", description: "Centred card with a ring-tinted header." },
  {
    id: "drawer",
    name: "Side Drawer",
    description: "Full-height panel with tabs; radar stays visible.",
  },
  {
    id: "mission",
    name: "Mission Control",
    description: "Wide panel with a ring gauge beside the summary.",
  },
  {
    id: "glass",
    name: "Glass Spotlight",
    description: "Frosted sheet with a large hero and collapsible sections.",
  },
  {
    id: "bento",
    name: "Bento Grid",
    description: "Compact tiles so most details fit on one screen.",
  },
  {
    id: "brief",
    name: "Mission Brief",
    description: "Dark header with the verdict and four vital-sign cards.",
  },
  {
    id: "dossier",
    name: "Decision Dossier",
    description: "Large name, use or avoid, path to Adopt and a short fact list.",
  },
  {
    id: "board",
    name: "Signal Board",
    description: "Small tiles: ring, security, review countdown and next step.",
  },
];

export function isDetailStyleId(v: unknown): v is DetailStyleId {
  return typeof v === "string" && (DETAIL_STYLE_IDS as readonly string[]).includes(v);
}
export function parseSiteDetailStyle(v: unknown): DetailStyleId {
  return isDetailStyleId(v) ? v : DEFAULT_DETAIL_STYLE;
}
export function parsePersonalDetailStyle(v: unknown): PersonalDetailStyle {
  return isDetailStyleId(v) ? v : "site";
}
/** Personal choice → site default → Classic. */
export function resolveDetailStyle(personal: unknown, siteDefault: unknown): DetailStyleId {
  return isDetailStyleId(personal) ? personal : parseSiteDetailStyle(siteDefault);
}

function keyToDate(k: number): Date {
  return new Date(Math.floor(k / 10000), (Math.floor(k / 100) % 100) - 1, k % 100);
}

/** Whole calendar days from today to the review date (negative = overdue), or null. */
export function daysUntilReview(
  next: string | null | undefined,
  today = new Date(),
): number | null {
  const due = parseReviewDay(next);
  if (due === null) return null;
  const a = keyToDate(due);
  const b = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

/** "in 12 days", "due today", "overdue by 5 days"; null when no valid date. */
export function reviewCountdown(
  next: string | null | undefined,
  today = new Date(),
  tr: Tr = enTr,
): string | null {
  const d = daysUntilReview(next, today);
  if (d === null) return null;
  if (d === 0) return tr("due today");
  const n = Math.abs(d);
  if (d > 0) return n === 1 ? tr("in 1 day") : tr("in {n} days", { n });
  return n === 1 ? tr("overdue by 1 day") : tr("overdue by {n} days", { n });
}

export interface DetailActionInput {
  signedIn: boolean;
  requestsAllowed: boolean;
  frozen: boolean;
  canEdit: boolean;
  canMove: boolean;
}
/** Which actions a layout may show. Same gates as the original details card. */
export function detailActions(p: DetailActionInput) {
  return {
    openPage: true,
    requestChange: p.signedIn && p.requestsAllowed,
    edit: !p.frozen && p.canEdit,
    move: !p.frozen && p.canMove,
    // AI is for signed-in accounts only; snapshots describe the past, so no live questions.
    askAssistant: p.signedIn && !p.frozen,
  };
}

/** Insight sections are hidden in frozen (history snapshot) mode. */
export function insightVisibility(p: { frozen: boolean; reviews: boolean; dependencies: boolean }) {
  return {
    ai: !p.frozen,
    usedBy: !p.frozen && (p.reviews || p.dependencies),
    assessments: !p.frozen,
  };
}
