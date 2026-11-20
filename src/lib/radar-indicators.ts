import type { RadarItem } from "@/lib/radar-types";
import type { UiText } from "@/lib/i18n";

/** Pure helpers for the small status markers drawn around radar blips. */
export const INDICATOR_GROUPS = ["change", "review", "security", "licence"] as const;
export type IndicatorGroup = (typeof INDICATOR_GROUPS)[number];
export type IndicatorSettings = Record<IndicatorGroup, boolean>;
export const DEFAULT_INDICATORS: IndicatorSettings = {
  change: true,
  review: true,
  security: true,
  licence: true,
};

export type IndicatorKind =
  | "new"
  | "moved-in"
  | "moved-out"
  | "review-overdue"
  | "review-soon"
  | "security-blocked"
  | "security-pending"
  | "licence-review";

export const INDICATOR_KINDS: { kind: IndicatorKind; group: IndicatorGroup; label: UiText }[] = [
  { kind: "new", group: "change", label: "New" },
  { kind: "moved-in", group: "change", label: "Moved in" },
  { kind: "moved-out", group: "change", label: "Moved out" },
  { kind: "review-overdue", group: "review", label: "Review overdue" },
  { kind: "review-soon", group: "review", label: "Review due soon" },
  { kind: "security-blocked", group: "security", label: "Security: not approved" },
  { kind: "security-pending", group: "security", label: "Security: pending review" },
  { kind: "licence-review", group: "licence", label: "Licence needs review" },
];

export interface BlipIndicators {
  change: "new" | "moved-in" | "moved-out" | null;
  review: "overdue" | "soon" | null;
  security: "blocked" | "pending" | null;
  licence: boolean;
}

/** Licences that need attention. Extend this list as policy evolves. */
export const ATTENTION_LICENCES: RegExp[] = [
  /\bagpl/i,
  /\bsspl/i,
  /\bbusl/i,
  /\bbsl\b(?!-1\.0)/i, // Business Source License; excludes Boost "BSL-1.0"
  /business source/i,
  /proprietary/i,
  /commercial/i,
];

export const REVIEW_SOON_DAYS = 30;

function dayKey(d: Date): number {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/** Parses a YYYY-MM-DD (optionally followed by a time) into a local calendar day key. */
export function parseReviewDay(v: string | undefined | null): number | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const d = new Date(y, mo - 1, da);
  if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
  return dayKey(d);
}

export function reviewState(
  next: string | undefined | null,
  today: Date = new Date(),
): "overdue" | "soon" | null {
  const due = parseReviewDay(next);
  if (due === null) return null;
  const now = dayKey(today);
  if (due < now) return "overdue";
  const limit = new Date(today.getFullYear(), today.getMonth(), today.getDate() + REVIEW_SOON_DAYS);
  return due <= dayKey(limit) ? "soon" : null;
}

export function securityState(v: string | undefined | null): "blocked" | "pending" | null {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/not\s*approved|rejected|blocked/.test(s)) return "blocked";
  if (/pending/.test(s)) return "pending";
  return null;
}

export function licenceNeedsReview(v: string | undefined | null): boolean {
  const s = (v ?? "").trim();
  return !!s && ATTENTION_LICENCES.some((re) => re.test(s));
}

export function computeIndicators(
  item: Pick<RadarItem, "status" | "nextReviewDate" | "securityStatus" | "license">,
  today: Date = new Date(),
): BlipIndicators {
  return {
    change: item.status === "no-change" || !item.status ? null : item.status,
    review: reviewState(item.nextReviewDate, today),
    security: securityState(item.securityStatus),
    licence: licenceNeedsReview(item.license),
  };
}

export function indicatorKinds(ind: BlipIndicators): IndicatorKind[] {
  const out: IndicatorKind[] = [];
  if (ind.change) out.push(ind.change);
  if (ind.review) out.push(ind.review === "overdue" ? "review-overdue" : "review-soon");
  if (ind.security) out.push(ind.security === "blocked" ? "security-blocked" : "security-pending");
  if (ind.licence) out.push("licence-review");
  return out;
}

export function groupOf(kind: IndicatorKind): IndicatorGroup {
  return INDICATOR_KINDS.find((k) => k.kind === kind)?.group ?? "change";
}

/** Only the kinds whose group is visible. */
export function visibleKinds(ind: BlipIndicators, shown: IndicatorSettings): IndicatorKind[] {
  return indicatorKinds(ind).filter((k) => shown[groupOf(k)]);
}

/** English labels (UiText keys); pass through `tx()` to display them in the selected language. */
export function indicatorLabels(kinds: IndicatorKind[]): UiText[] {
  return kinds.flatMap((k) => INDICATOR_KINDS.find((x) => x.kind === k)?.label ?? []);
}

export function countIndicators(list: BlipIndicators[]): Record<IndicatorKind, number> {
  const out = Object.fromEntries(INDICATOR_KINDS.map((k) => [k.kind, 0])) as Record<
    IndicatorKind,
    number
  >;
  for (const ind of list) for (const k of indicatorKinds(ind)) out[k] += 1;
  return out;
}

export function parseIndicatorSettings(v: unknown): IndicatorSettings {
  const o = v && typeof v === "object" ? (v as Partial<Record<IndicatorGroup, unknown>>) : {};
  const pick = (g: IndicatorGroup) => (typeof o[g] === "boolean" ? (o[g] as boolean) : true);
  return {
    change: pick("change"),
    review: pick("review"),
    security: pick("security"),
    licence: pick("licence"),
  };
}
