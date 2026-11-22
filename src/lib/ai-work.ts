/**
 * AI helpers for day-to-day work (Nov 2026, second batch): security brief, owner review, exit plan,
 * request triage, text clean-up. Shared types and the JSON Schemas each reply must match.
 * Every helper is advisory: a person reads it, edits it and saves through the normal screens.
 */

const str = { type: "string" } as const;
const strList = { type: "array", items: str } as const;
const ring = { type: "string", enum: ["adopt", "trial", "assess", "hold"] } as const;
const obj = (required: string[], properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required,
  properties,
});

// 1. Security brief for a Cybersecurity approver (Adopt request or yearly re-check).
export interface CyberBrief {
  summary: string;
  dataHandled: string;
  integrations: string;
  access: string;
  gaps: string[];
  checks: string[];
  outcome: "looks_clear" | "concern" | "need_info";
  note: string;
}
export const CYBER_BRIEF_SCHEMA = obj(
  ["summary", "dataHandled", "integrations", "access", "gaps", "checks", "outcome", "note"],
  {
    summary: str,
    dataHandled: str,
    integrations: str,
    access: str,
    gaps: strList,
    checks: strList,
    outcome: { type: "string", enum: ["looks_clear", "concern", "need_info"] },
    note: str,
  },
);

// 2. Periodic review for the technology owner.
export interface OwnerReview {
  summary: string;
  changes: string[];
  ringFits: boolean;
  ring: "adopt" | "trial" | "assess" | "hold";
  ringNote: string;
  questions: string[];
}
export const OWNER_REVIEW_SCHEMA = obj(
  ["summary", "changes", "ringFits", "ring", "ringNote", "questions"],
  {
    summary: str,
    changes: strList,
    ringFits: { type: "boolean" },
    ring,
    ringNote: str,
    questions: strList,
  },
);

// 3. Exit plan for a technology on Hold.
export interface ExitPlanDraft {
  replacement: string;
  why: string;
  milestone: string;
  sunsetMonths: number;
  phases: { name: string; steps: string[] }[];
  risks: string[];
}
export const EXIT_PLAN_SCHEMA = obj(
  ["replacement", "why", "milestone", "sunsetMonths", "phases", "risks"],
  {
    replacement: str,
    why: str,
    milestone: str,
    sunsetMonths: { type: "integer" },
    phases: {
      type: "array",
      items: obj(["name", "steps"], { name: str, steps: strList }),
    },
    risks: strList,
  },
);

// 4. Request triage for admins.
export const TRIAGE_ROUTES = [
  "section_editors",
  "cybersecurity",
  "committee",
  "architecture",
  "admin_only",
] as const;
export type TriageRoute = (typeof TRIAGE_ROUTES)[number];
export interface RequestTriage {
  priority: "high" | "normal" | "low";
  routes: TriageRoute[];
  needsCommittee: boolean;
  reason: string;
  duplicates: string[];
  missing: string[];
}
export const TRIAGE_SCHEMA = obj(
  ["priority", "routes", "needsCommittee", "reason", "duplicates", "missing"],
  {
    priority: { type: "string", enum: ["high", "normal", "low"] },
    routes: { type: "array", items: { type: "string", enum: [...TRIAGE_ROUTES] } },
    needsCommittee: { type: "boolean" },
    reason: str,
    duplicates: strList,
    missing: strList,
  },
);

// 6. Text clean-up: one suggested rewrite per weak text, checked against the stored text.
export const FIX_FIELDS = [
  "description",
  "rationale",
  "whenToUse",
  "whenNotToUse",
  "relationNote",
] as const;
export type FixField = (typeof FIX_FIELDS)[number];
export interface TextFix {
  technology: string;
  field: FixField;
  /** For relationNote: the related technology's name. */
  relatedTo: string;
  current: string;
  suggested: string;
  reason: string;
}
export const TEXT_FIX_SCHEMA = obj(["fixes"], {
  fixes: {
    type: "array",
    items: obj(["technology", "field", "relatedTo", "current", "suggested", "reason"], {
      technology: str,
      field: { type: "string", enum: [...FIX_FIELDS] },
      relatedTo: str,
      current: str,
      suggested: str,
      reason: str,
    }),
  },
});
/** A fix the server matched to a real stored text (ids filled in, model guesses dropped). */
export interface CheckedFix extends TextFix {
  itemId: string;
  relatedId: string | null;
}

/** Keeps only fixes whose "current" text really is what is stored (no invented problems). */
export function matchFixes(
  fixes: TextFix[],
  items: { id: string; name: string; fields: Record<string, string> }[],
  relations: { itemId: string; targetId: string; note: string }[],
): CheckedFix[] {
  const byName = new Map(items.map((i) => [i.name.trim().toLowerCase(), i]));
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const out: CheckedFix[] = [];
  const seen = new Set<string>();
  for (const f of fixes) {
    const item = byName.get(f.technology.trim().toLowerCase());
    const suggested = f.suggested.trim();
    if (!item || !suggested || norm(suggested) === norm(f.current)) continue;
    let relatedId: string | null = null;
    if (f.field === "relationNote") {
      const target = byName.get(f.relatedTo.trim().toLowerCase());
      const rel = target
        ? relations.find((r) => r.itemId === item.id && r.targetId === target.id)
        : undefined;
      if (!rel || norm(rel.note) !== norm(f.current) || suggested.length > 280) continue;
      relatedId = rel.targetId;
    } else if (norm(item.fields[f.field] ?? "") !== norm(f.current)) continue;
    const key = `${item.id}|${f.field}|${relatedId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...f, suggested, itemId: item.id, relatedId });
  }
  return out.slice(0, 15);
}

/** Calendar quarter containing `d`, or the one before it. ISO dates, `until` exclusive. */
export function quarterRange(d: Date, which: "current" | "previous") {
  let y = d.getUTCFullYear();
  let q = Math.floor(d.getUTCMonth() / 3);
  if (which === "previous") {
    q -= 1;
    if (q < 0) {
      q = 3;
      y -= 1;
    }
  }
  const since = new Date(Date.UTC(y, q * 3, 1)).toISOString().slice(0, 10);
  const until = new Date(Date.UTC(y, q * 3 + 3, 1)).toISOString().slice(0, 10);
  return { since, until, label: `Q${q + 1} ${y}` };
}

/** Months from now as an ISO date, clamped to 3–36 months. */
export function sunsetDate(months: number, from: Date): string {
  const m = Math.min(36, Math.max(3, Math.round(Number.isFinite(months) ? months : 12)));
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + m, 1));
  return d.toISOString().slice(0, 10);
}
