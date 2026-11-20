import type { RadarItem } from "./radar-types";

/**
 * Single source of truth for radar-item field limits and cell safety.
 * The database functions `radar_mutate_item` and `radar_replace_all` enforce the
 * same limits server-side; keep the two in sync when changing a value here.
 */
export const FIELD_LIMITS = {
  id: 120,
  name: 120,
  nameAr: 120,
  badge: 60,
  badgeAr: 60,
  description: 5000,
  descriptionAr: 5000,
  rationale: 5000,
  rationaleAr: 5000,
  recommendedAlternative: 2000,
  whenToUse: 2000,
  whenNotToUse: 2000,
  techChampion: 120,
  teamsUsing: 500,
  license: 120,
  securityStatus: 120,
  nextReviewDate: 10, // YYYY-MM-DD
  documentationUrl: 2048,
  adrUrl: 2048,
} as const;

export type LimitedField = keyof typeof FIELD_LIMITS;

export const TAG_LIMIT = 30;
export const TAG_MAX_CHARS = 60;
export const HISTORY_LIMIT = 50;

/** Optional long-text columns carried by imports. */
export const EXTRA_TEXT_FIELDS = [
  "recommendedAlternative",
  "whenToUse",
  "whenNotToUse",
  "techChampion",
  "teamsUsing",
  "license",
  "securityStatus",
  "nextReviewDate",
] as const;

export const LINK_FIELDS = ["documentationUrl", "adrUrl"] as const;

// Control characters except tab (\u0009) and LF (\u000A), which CSV quoting handles.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const FORMULA_START = /^[=+\-@\t\r]/;
/** A leading =,+,-,@ is harmless only when the WHOLE value is a plain number. */
const STRICT_NUMBER = /^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/;

/**
 * Removes control characters and neutralises spreadsheet formulas.
 * Leading whitespace is ignored for the check, so `"  =HYPERLINK(...)"` and
 * `"-1+HYPERLINK(...)"` are caught, while plain numbers like `-5` pass through.
 */
export function neutralizeFormula(raw: unknown): { text: string; formula: boolean } {
  const s = String(raw ?? "").replace(CONTROL, "");
  const lead = s.trimStart();
  const formula = FORMULA_START.test(lead) && !STRICT_NUMBER.test(lead);
  return { text: formula ? `'${s}` : s, formula };
}

/** The one safe CSV cell encoder every generated CSV report must use. */
export function safeCsvCell(v: unknown): string {
  const { text } = neutralizeFormula(v);
  return /[",\n\r]/.test(text) || text.startsWith("'") ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Validates an external link: https only, no embedded credentials, length-capped.
 * Returns null when the value is empty or acceptable, otherwise a short reason.
 */
export function checkLink(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.length > FIELD_LIMITS.documentationUrl)
    return `link is ${s.length} chars — the limit is ${FIELD_LIMITS.documentationUrl}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return "not a valid URL";
  }
  if (u.protocol !== "https:") return "only https:// links are allowed";
  if (u.username || u.password) return "links must not contain credentials";
  return null;
}

/**
 * Validates every limited field of an item. Returns one message per violation;
 * an empty array means the item is acceptable. Nothing is truncated here —
 * callers must reject the item and show the messages.
 */
export function validateItemFields(item: RadarItem): string[] {
  const problems: string[] = [];
  const rec = item as unknown as Record<string, unknown>;
  for (const field of Object.keys(FIELD_LIMITS) as LimitedField[]) {
    const v = rec[field];
    if (typeof v !== "string" || v === "") continue;
    const max = FIELD_LIMITS[field];
    if (v.length > max) problems.push(`${field} is ${v.length} chars — the limit is ${max}`);
  }
  for (const field of LINK_FIELDS) {
    const v = rec[field];
    if (typeof v !== "string" || !v.trim()) continue;
    const bad = checkLink(v);
    if (bad) problems.push(`${field}: ${bad}`);
  }
  const review = rec["nextReviewDate"];
  if (typeof review === "string" && review && !/^\d{4}-\d{2}-\d{2}$/.test(review))
    problems.push("nextReviewDate must be YYYY-MM-DD");
  const tags = Array.isArray(item.tags) ? item.tags : [];
  if (tags.length > TAG_LIMIT) problems.push(`${tags.length} tags — the limit is ${TAG_LIMIT}`);
  for (const t of tags) {
    if (typeof t === "string" && t.length > TAG_MAX_CHARS)
      problems.push(
        `tag "${t.slice(0, 20)}…" is ${t.length} chars — the limit is ${TAG_MAX_CHARS}`,
      );
  }
  const history = Array.isArray(item.history) ? item.history : [];
  if (history.length > HISTORY_LIMIT)
    problems.push(`${history.length} history entries — the limit is ${HISTORY_LIMIT}`);
  return problems;
}
