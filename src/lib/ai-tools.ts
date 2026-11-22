/**
 * AI tools (Nov 2026 batch): shared types and the JSON Schemas each tool's reply must match.
 * Every tool is advisory: replies are shown to a person, who decides and saves through the
 * normal permission-checked paths. Nothing here writes to the radar.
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

// 1 + 3. Request draft check (before sending, or for a reviewer returning a request).
export interface DraftCheck {
  ready: boolean;
  missing: string[];
  tips: string[];
  similar: string[];
}
export const DRAFT_CHECK_SCHEMA = obj(["ready", "missing", "tips", "similar"], {
  ready: { type: "boolean" },
  missing: strList,
  tips: strList,
  similar: strList,
});

// 4. Missing guidance drafts for one technology.
export const GAP_FIELDS = [
  "description",
  "rationale",
  "whenToUse",
  "whenNotToUse",
  "recommendedAlternative",
] as const;
export type GapField = (typeof GAP_FIELDS)[number];
export type GapDrafts = Partial<Record<GapField, string>>;
export const GAP_SCHEMA = obj([...GAP_FIELDS], Object.fromEntries(GAP_FIELDS.map((f) => [f, str])));

// 5. Review note for one technology.
export interface ReviewNote {
  recommendation: "keep" | "move";
  ring: "adopt" | "trial" | "assess" | "hold";
  summary: string;
  checks: string[];
}
export const REVIEW_SCHEMA = obj(["recommendation", "ring", "summary", "checks"], {
  recommendation: { type: "string", enum: ["keep", "move"] },
  ring,
  summary: str,
  checks: strList,
});

// 6. Radar consistency check.
export interface ConsistencyIssue {
  items: string[];
  problem: string;
  suggestion: string;
  severity: "high" | "medium" | "low";
}
export const CONSISTENCY_SCHEMA = obj(["issues"], {
  issues: {
    type: "array",
    items: obj(["items", "problem", "suggestion", "severity"], {
      items: strList,
      problem: str,
      suggestion: str,
      severity: { type: "string", enum: ["high", "medium", "low"] },
    }),
  },
});

// 7. Committee item impact.
export interface ImpactAnalysis {
  summary: string;
  affected: { name: string; how: string }[];
  risks: string[];
  recommendation: string;
}
export const IMPACT_SCHEMA = obj(["summary", "affected", "risks", "recommendation"], {
  summary: str,
  affected: { type: "array", items: obj(["name", "how"], { name: str, how: str }) },
  risks: strList,
  recommendation: str,
});

// 8. Executive briefing.
export interface Briefing {
  headline: string;
  highlights: string[];
  changes: string[];
  decisions: string[];
  risks: string[];
  next: string[];
}
export const BRIEFING_SCHEMA = obj(
  ["headline", "highlights", "changes", "decisions", "risks", "next"],
  {
    headline: str,
    highlights: strList,
    changes: strList,
    decisions: strList,
    risks: strList,
    next: strList,
  },
);

// 9. Natural-language search.
export interface AiSearchResult {
  answer: string;
  matches: { name: string; why: string }[];
}
export const SEARCH_SCHEMA = obj(["answer", "matches"], {
  answer: str,
  matches: { type: "array", items: obj(["name", "why"], { name: str, why: str }) },
});

// 10. "What changed for me" (technologies the person follows).
export interface FollowDigest {
  summary: string;
  items: { name: string; note: string }[];
}
export const DIGEST_SCHEMA = obj(["summary", "items"], {
  summary: str,
  items: { type: "array", items: obj(["name", "note"], { name: str, note: str }) },
});

// 11. Spreadsheet column mapping for import.
export const IMPORT_TARGETS = [
  "name",
  "quadrant",
  "ring",
  "description",
  "rationale",
  "tags",
  "techChampion",
  "teamsUsing",
  "license",
  "whenToUse",
  "whenNotToUse",
  "recommendedAlternative",
  "documentationUrl",
  "ignore",
] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];
export interface ColumnMapping {
  columns: { column: string; field: ImportTarget }[];
}
export const MAPPING_SCHEMA = obj(["columns"], {
  columns: {
    type: "array",
    items: obj(["column", "field"], {
      column: str,
      field: { type: "string", enum: [...IMPORT_TARGETS] },
    }),
  },
});

// 12. Archy change proposal ("add Kafka to Trial", "move Jenkins to Hold", "set Kafka's license to Apache-2.0"...).
export interface ChangeProposal {
  action: "add" | "move" | "edit" | "remove" | "none";
  /** Existing technology name for move/edit/remove; the new name for add. */
  name: string;
  quadrant: string;
  ring: "adopt" | "trial" | "assess" | "hold" | "";
  description: string;
  rationale: string;
  whenToUse: string;
  whenNotToUse: string;
  recommendedAlternative: string;
  techChampion: string;
  teamsUsing: string;
  license: string;
  securityStatus: string;
  nextReviewDate: string;
  documentationUrl: string;
  adrUrl: string;
  addTags: string[];
  removeTags: string[];
  reply: string;
}
const PROPOSAL_TEXT = [
  "description",
  "rationale",
  "whenToUse",
  "whenNotToUse",
  "recommendedAlternative",
  "techChampion",
  "teamsUsing",
  "license",
  "securityStatus",
  "nextReviewDate",
  "documentationUrl",
  "adrUrl",
] as const;
export const PROPOSAL_SCHEMA = obj(
  ["action", "name", "quadrant", "ring", ...PROPOSAL_TEXT, "addTags", "removeTags", "reply"],
  {
    action: { type: "string", enum: ["add", "move", "edit", "remove", "none"] },
    name: str,
    quadrant: str,
    ring: { type: "string", enum: ["adopt", "trial", "assess", "hold", ""] },
    ...Object.fromEntries(PROPOSAL_TEXT.map((k) => [k, str])),
    addTags: strList,
    removeTags: strList,
    reply: str,
  },
);

/** Words that turn an Archy message into a change proposal instead of a question. */
export function looksLikeChange(text: string): boolean {
  return /^\s*(please\s+)?(add|create|move|put|change|update|edit|set|remove|delete|retire|أضف|اضف|انقل|عدل|عدّل|غير|غيّر|حدث|حدّث|اضبط|احذف|امسح)(?=\s|$)/i.test(
    text,
  );
}

export type ToolResult<T> = { ok: true; value: T } | { ok: false; error: string };

// Move request reasons: AI drafts the three parts (why now, evidence, what changes).
export interface MoveReasonDraft {
  why: string;
  evidence: string;
  impact: string;
  questions: string[];
}
export const MOVE_REASON_SCHEMA = obj(["why", "evidence", "impact", "questions"], {
  why: str,
  evidence: str,
  impact: str,
  questions: strList,
});

// AI ring-move recommendation: details a reviewer needs before approving or rejecting.
export interface MoveExplanation {
  why: string;
  evidence: string;
  risks: string;
  impact: string;
  confidence: "low" | "medium" | "high";
  checks: string[];
}
export const MOVE_EXPLAIN_SCHEMA = obj(
  ["why", "evidence", "risks", "impact", "confidence", "checks"],
  {
    why: str,
    evidence: str,
    risks: str,
    impact: str,
    confidence: { type: "string", enum: ["low", "medium", "high"] },
    checks: strList,
  },
);
