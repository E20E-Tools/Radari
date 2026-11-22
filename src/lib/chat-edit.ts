/**
 * Archy chat edits: which technology fields a chat message may change, how each value is checked,
 * and which of them this person may change. Mirrors the database guard (technology_item_guard):
 * section editors change everything in their sections, a technology's owner changes its
 * information fields, and only Cybersecurity changes the security status. The database still
 * decides on save; this only tells people up front.
 */
import { EDIT_FIELDS, type EditField } from "./requests";

export const CHAT_FIELDS = {
  description: { label: "Description", max: 5000 },
  rationale: { label: "Rationale", max: 5000 },
  whenToUse: { label: "When to use", max: 2000 },
  whenNotToUse: { label: "When not to use", max: 2000 },
  recommendedAlternative: { label: "Recommended alternative", max: 2000 },
  techChampion: { label: "Champion", max: 120 },
  teamsUsing: { label: "Teams using it", max: 500 },
  license: { label: "License", max: 120 },
  securityStatus: { label: "Security status", max: 120 },
  nextReviewDate: { label: "Next review", max: 10 },
  documentationUrl: { label: "Documentation link", max: 2048 },
  adrUrl: { label: "Decision record link", max: 2048 },
} as const;
export type ChatField = keyof typeof CHAT_FIELDS;
export const CHAT_FIELD_KEYS = Object.keys(CHAT_FIELDS) as ChatField[];

/** Fields a technology's owner may change (database list); the rest need section rights. */
const OWNER_FIELDS = new Set<string>([
  "description",
  "rationale",
  "whenToUse",
  "whenNotToUse",
  "recommendedAlternative",
  "techChampion",
  "teamsUsing",
  "license",
  "nextReviewDate",
  "documentationUrl",
  "adrUrl",
  "tags",
]);

export type FieldProblem =
  | "invalid_date"
  | "invalid_link"
  | "too_long"
  | "past_date"
  | "beyond_limit"
  | "license_choice"
  | "security_choice";

/** The values the database accepts (technology_item_guard, item-guidance SECURITY_OPTIONS). */
export const LICENSE_CHOICES = ["Commercial", "Opensource"] as const;
export const SECURITY_CHOICES = ["Approved", "Pending review", "Not approved"] as const;

/** Maps what people type to the stored choice, or returns the text unchanged. */
export function normaliseChoice(field: ChatField, value: string): string {
  const v = value.trim();
  const k = v.toLowerCase().replace(/[\s_-]+/g, "");
  if (field === "license") {
    if (["opensource", "oss", "free", "foss"].includes(k)) return "Opensource";
    if (["commercial", "proprietary", "paid", "licensed"].includes(k)) return "Commercial";
  }
  if (field === "securityStatus") {
    const hit = SECURITY_CHOICES.find((c) => c.toLowerCase().replace(/\s+/g, "") === k);
    if (hit) return hit;
    if (["pending", "inreview", "underreview"].includes(k)) return "Pending review";
    if (["rejected", "notapproved", "denied"].includes(k)) return "Not approved";
  }
  return v;
}

/**
 * Checks one proposed value. Empty means "no change" and is never an error. `reviewLimit` is the
 * latest review date the database allows (six months after the last review), when known.
 */
export function checkValue(
  field: ChatField,
  value: string,
  today: string,
  reviewLimit: string | null = null,
): FieldProblem | null {
  const v = value.trim();
  if (!v) return null;
  if (v.length > CHAT_FIELDS[field].max) return "too_long";
  if (field === "license" && !(LICENSE_CHOICES as readonly string[]).includes(v))
    return "license_choice";
  if (field === "securityStatus" && !(SECURITY_CHOICES as readonly string[]).includes(v))
    return "security_choice";
  if (field === "nextReviewDate") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)))
      return "invalid_date";
    if (v <= today) return "past_date";
    if (reviewLimit && v > reviewLimit) return "beyond_limit";
  }
  if (
    (field === "documentationUrl" || field === "adrUrl") &&
    !/^https:\/\/[^/@\s]+(\/\S*)?$/.test(v)
  )
    return "invalid_link";
  return null;
}

/** Normalises a tag list change: trimmed, de-duplicated, at most 60 characters each. */
export function nextTags(current: string[], add: string[], remove: string[]): string[] {
  const norm = (s: string) => s.trim().slice(0, 60);
  const drop = new Set(remove.map((t) => norm(t).toLowerCase()).filter(Boolean));
  const out: string[] = [];
  for (const t of [...current, ...add.map(norm)]) {
    const k = t.toLowerCase();
    if (!t || drop.has(k) || out.some((o) => o.toLowerCase() === k)) continue;
    out.push(t);
  }
  return out.slice(0, 30);
}

export interface Capability {
  metadata: boolean;
  cybersecurity: boolean;
  move: boolean;
  delete: boolean;
}
export type Denial = "section" | "cybersecurity" | "owner";

/**
 * Why this person may not change `field` on this technology, or null when they may.
 * `legacy` (no policy installed) falls back to the global editor right.
 */
export function fieldDenial(
  field: ChatField | "tags",
  cap: Capability | undefined,
  legacyEditor: boolean | null,
): Denial | null {
  if (legacyEditor !== null) return legacyEditor ? null : "section";
  if (!cap) return "section";
  if (field === "securityStatus") return cap.cybersecurity ? null : "cybersecurity";
  if (cap.move) return null; // section editor
  if (cap.metadata && OWNER_FIELDS.has(field)) return null; // the technology's owner
  return cap.metadata ? "section" : "owner";
}

/** The fields that a change request can carry (for what this person cannot change directly). */
export const REQUESTABLE = new Set<string>(Object.keys(EDIT_FIELDS));
export const isRequestable = (f: string): f is EditField => REQUESTABLE.has(f);

export const DENIAL_TEXT: Record<Denial, string> = {
  section: "Only this section's editors can change this.",
  owner: "Only the technology's owner or this section's editors can change this.",
  cybersecurity: "Only Cybersecurity approvers can change this.",
};
export const PROBLEM_TEXT: Record<FieldProblem, string> = {
  invalid_date: "Not a valid date (use YYYY-MM-DD).",
  past_date: "The review date must be in the future.",
  invalid_link: "Links must start with https://",
  too_long: "Too long for this field.",
  beyond_limit: "Reviews can be set at most six months after the last review.",
  license_choice: "License must be Commercial or Opensource.",
  security_choice: "Security status must be Approved, Pending review or Not approved.",
};
