/**
 * AI architecture assistants (Nov 2026): ADR review, ring-move impact, duplicate detection,
 * request writing, committee question prep and owner suggestion. Shared types, reply schemas and
 * the pure rules that run before (and without) the AI call.
 *
 * Each assistant has its own switch (off by default, staged in
 * drizzle/migrations/0154_ai_architecture_assistants.sql). Replies are advisory and never stored; a person
 * applies them through the normal permission-checked screens. The impact, duplicate and owner
 * assistants first collect plain facts from data the caller can already read, so when the AI
 * provider is unavailable or the daily limit is reached the person still gets those facts.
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

export type Ring = "adopt" | "trial" | "assess" | "hold";

/** The six switches, in the order they appear in Settings and on the page. */
export const ARCHITECTURE_ASSISTANTS = [
  "ai_adr_review",
  "ai_impact_analysis",
  "ai_duplicate_check",
  "ai_request_writer",
  "ai_committee_questions",
  "ai_owner_suggestion",
] as const;
export type ArchitectureAssistant = (typeof ARCHITECTURE_ASSISTANTS)[number];

/**
 * Result of an assistant that also gathers facts. On an AI failure the facts still come back with
 * the error, so the page can show them ("degrade gracefully").
 */
export type FactsResult<F, T> =
  { ok: true; value: { facts: F; ai: T } } | { ok: false; error: string; facts?: F };

// ---------- 1. ADR review ----------
export interface AdrReview {
  verdict: "sound" | "needs_work" | "conflicts";
  summary: string;
  conflicts: { technology: string; issue: string }[];
  relatedDecisions: string[];
  missing: string[];
  suggestions: string[];
}
export const ADR_REVIEW_SCHEMA = obj(
  ["verdict", "summary", "conflicts", "relatedDecisions", "missing", "suggestions"],
  {
    verdict: { type: "string", enum: ["sound", "needs_work", "conflicts"] },
    summary: str,
    conflicts: {
      type: "array",
      items: obj(["technology", "issue"], { technology: str, issue: str }),
    },
    relatedDecisions: strList,
    missing: strList,
    suggestions: strList,
  },
);
export const ADR_SECTIONS = [
  "title",
  "context",
  "decision",
  "consequences",
  "alternatives",
] as const;
export type AdrDraft = Record<(typeof ADR_SECTIONS)[number], string>;

/** Joined ADR text checked against the AI scope rules (and its length for the request). */
export function adrText(d: AdrDraft): string {
  return ADR_SECTIONS.map((k) => d[k].trim())
    .filter(Boolean)
    .join("\n\n");
}

// ---------- 2. Ring-move impact ----------
export interface ImpactFacts {
  technology: string;
  fromRing: Ring;
  toRing: Ring;
  teams: { name: string; status: string }[];
  /** Free-text "teams using" field on the technology, when filled in. */
  teamsNote: string;
  openRequests: { kind: string; status: string; created: string }[];
  /** Relations from this technology to others. */
  relations: { type: string; with: string; withRing: string }[];
  /** Other technologies whose relations point at this one. */
  linkedFrom: { type: string; from: string; fromRing: string }[];
}
export interface ImpactAdvice {
  summary: string;
  severity: "low" | "medium" | "high";
  affected: { who: string; how: string }[];
  actions: string[];
  risks: string[];
}
export const IMPACT_ADVICE_SCHEMA = obj(["summary", "severity", "affected", "actions", "risks"], {
  summary: str,
  severity: { type: "string", enum: ["low", "medium", "high"] },
  affected: { type: "array", items: obj(["who", "how"], { who: str, how: str }) },
  actions: strList,
  risks: strList,
});

type Relation = { target?: unknown; type?: unknown };
type StewardRelations = { item_id: string; relations: unknown };
const relationList = (v: unknown): Relation[] => (Array.isArray(v) ? (v as Relation[]) : []);

/** Builds the impact facts from rows the caller could read; pure so it is unit-tested. */
export function impactFacts(input: {
  item: { id: string; name: string; ring: Ring; teamsUsing?: string | undefined };
  toRing: Ring;
  items: { id: string; name: string; ring: string }[];
  teams: { status: string; teams: { name: string } | null }[];
  requests: { kind: string; status: string; created_at: string }[];
  stewardship: StewardRelations[];
}): ImpactFacts {
  const byId = new Map(input.items.map((i) => [i.id, i]));
  const own = input.stewardship.find((s) => s.item_id === input.item.id);
  return {
    technology: input.item.name,
    fromRing: input.item.ring,
    toRing: input.toRing,
    teams: input.teams.map((t) => ({ name: t.teams?.name ?? "Team", status: t.status })),
    teamsNote: (input.item.teamsUsing ?? "").slice(0, 300),
    openRequests: input.requests
      .filter((r) => !["rejected", "withdrawn", "approved", "published"].includes(r.status))
      .map((r) => ({ kind: r.kind, status: r.status, created: String(r.created_at).slice(0, 10) })),
    relations: relationList(own?.relations)
      .filter((r) => typeof r.target === "string")
      .map((r) => {
        const t = byId.get(r.target as string);
        return {
          type: String(r.type ?? ""),
          with: t?.name ?? String(r.target),
          withRing: t?.ring ?? "",
        };
      }),
    linkedFrom: input.stewardship
      .filter((s) => s.item_id !== input.item.id)
      .flatMap((s) =>
        relationList(s.relations)
          .filter((r) => r.target === input.item.id)
          .map((r) => {
            const from = byId.get(s.item_id);
            return {
              type: String(r.type ?? ""),
              from: from?.name ?? s.item_id,
              fromRing: from?.ring ?? "",
            };
          }),
      ),
  };
}

/** No facts at all means the move touches nothing recorded on the radar. */
export const impactIsEmpty = (f: ImpactFacts) =>
  !f.teams.length &&
  !f.teamsNote &&
  !f.openRequests.length &&
  !f.relations.length &&
  !f.linkedFrom.length;

// ---------- 3. Duplicate detector ----------
export interface DuplicateCandidate {
  kind: "technology" | "request";
  name: string;
  ring: string;
  /** 0..1 name/description similarity computed without AI. */
  score: number;
}
export interface DuplicateAdvice {
  verdict: "duplicate" | "overlap" | "distinct";
  summary: string;
  matches: { name: string; relation: "same" | "overlapping" | "related"; why: string }[];
}
export const DUPLICATE_ADVICE_SCHEMA = obj(["verdict", "summary", "matches"], {
  verdict: { type: "string", enum: ["duplicate", "overlap", "distinct"] },
  summary: str,
  matches: {
    type: "array",
    items: obj(["name", "relation", "why"], {
      name: str,
      relation: { type: "string", enum: ["same", "overlapping", "related"] },
      why: str,
    }),
  },
});

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "a",
  "an",
  "of",
  "to",
  "in",
  "on",
  "js",
  "io",
  "app",
  "platform",
  "tool",
  "tools",
  "service",
  "services",
  "framework",
  "library",
  "system",
  "software",
  "open",
  "source",
]);
/** Lower-case words of a name or description, without punctuation, versions or filler words. */
export function words(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9+#]+/)
    .map((w) => w.replace(/^v?\d+(\.\d+)*$/, ""))
    .filter((w) => w.length > 1 && !STOP.has(w));
}
/** Name squashed for exact comparison ("Node.js" = "nodejs" = "Node JS"). */
export const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9+#]/g, "")
    .replace(/js$/, "");

function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
function dice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const g of x) if (y.has(g)) both++;
  return (2 * both) / (x.size + y.size);
}
function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const x = new Set(a);
  const y = new Set(b);
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

/** Similarity of a draft to one existing entry: the name counts most, the description helps. */
export function similarity(
  draft: { name: string; description: string },
  other: { name: string; description: string },
): number {
  const a = squash(draft.name);
  const b = squash(other.name);
  if (a && a === b) return 1;
  const containment = a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a)) ? 0.8 : 0;
  const name = Math.max(dice(a, b), containment, jaccard(words(draft.name), words(other.name)));
  const text = jaccard(
    words(`${draft.name} ${draft.description}`).slice(0, 80),
    words(`${other.name} ${other.description}`).slice(0, 80),
  );
  return Math.round(Math.min(1, Math.max(name, 0.5 * name + 0.8 * text)) * 100) / 100;
}

/** Closest existing technologies and open requests, best first (at most `max`, above `min`). */
export function duplicateCandidates(
  draft: { name: string; description: string },
  items: { name: string; ring: string; description?: string | undefined }[],
  requests: { name: string; description: string }[],
  max = 8,
  min = 0.35,
): DuplicateCandidate[] {
  const all: DuplicateCandidate[] = [
    ...items.map((i) => ({
      kind: "technology" as const,
      name: i.name,
      ring: i.ring,
      score: similarity(draft, { name: i.name, description: i.description ?? "" }),
    })),
    ...requests
      .filter((r) => r.name.trim())
      .map((r) => ({
        kind: "request" as const,
        name: r.name,
        ring: "",
        score: similarity(draft, r),
      })),
  ];
  return (
    all
      .filter((c) => c.score >= min)
      // Ties: radar technologies before requests, then by name.
      .sort(
        (x, y) =>
          y.score - x.score ||
          (x.kind === y.kind ? 0 : x.kind === "technology" ? -1 : 1) ||
          x.name.localeCompare(y.name),
      )
      .slice(0, max)
  );
}

/** Keeps only AI matches that name a real candidate or radar technology (no invented names). */
export function knownMatches(
  matches: DuplicateAdvice["matches"],
  known: string[],
): DuplicateAdvice["matches"] {
  const names = new Map(known.map((n) => [n.toLowerCase().trim(), n]));
  return matches.flatMap((m) => {
    const real = names.get(m.name.toLowerCase().trim());
    return real ? [{ ...m, name: real }] : [];
  });
}

// ---------- 4. Request-writing assistant ----------
export interface RequestDraftSuggestion {
  name: string;
  quadrant: string;
  ring: Ring;
  description: string;
  opportunities: string;
  reason: string;
  stillMissing: string[];
}
export const REQUEST_WRITER_SCHEMA = obj(
  ["name", "quadrant", "ring", "description", "opportunities", "reason", "stillMissing"],
  {
    name: str,
    quadrant: str,
    ring,
    description: str,
    opportunities: str,
    reason: str,
    stillMissing: strList,
  },
);
/** Field limits of the request form (same as `checkRequestDraft`). */
export const REQUEST_LIMITS = { name: 150, description: 5000, opportunities: 5000, reason: 5000 };

/** Clamps a suggestion to the form's limits and to a section id that exists. */
export function cleanDraftSuggestion(
  s: RequestDraftSuggestion,
  sections: { id: string; name: string }[],
): RequestDraftSuggestion {
  const section =
    sections.find((c) => c.id === s.quadrant) ??
    sections.find((c) => c.name.toLowerCase() === s.quadrant.toLowerCase().trim());
  return {
    name: s.name.trim().slice(0, REQUEST_LIMITS.name),
    quadrant: section?.id ?? "",
    ring: (["adopt", "trial", "assess", "hold"] as const).includes(s.ring) ? s.ring : "assess",
    description: s.description.trim().slice(0, REQUEST_LIMITS.description),
    opportunities: s.opportunities.trim().slice(0, REQUEST_LIMITS.opportunities),
    reason: s.reason.trim().slice(0, REQUEST_LIMITS.reason),
    stillMissing: s.stillMissing.slice(0, 8),
  };
}

// ---------- 5. Committee question prep ----------
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** Accepts a request id or a pasted request link; empty when neither. */
export const requestIdFrom = (s: string) => UUID.exec(s)?.[0]?.toLowerCase() ?? "";
export const QUESTION_THEMES = [
  "fit",
  "security",
  "cost",
  "architecture",
  "operations",
  "people",
  "exit",
] as const;
export type QuestionTheme = (typeof QUESTION_THEMES)[number];
export const THEME_LABEL: Record<QuestionTheme, string> = {
  fit: "Need and fit",
  security: "Security and data",
  cost: "Cost and licence",
  architecture: "Architecture and overlap",
  operations: "Running it",
  people: "Skills and support",
  exit: "Exit and lock-in",
};
export interface CommitteeQuestions {
  summary: string;
  questions: { theme: QuestionTheme; question: string; why: string }[];
  missingEvidence: string[];
}
export const COMMITTEE_QUESTIONS_SCHEMA = obj(["summary", "questions", "missingEvidence"], {
  summary: str,
  questions: {
    type: "array",
    items: obj(["theme", "question", "why"], {
      theme: { type: "string", enum: [...QUESTION_THEMES] },
      question: str,
      why: str,
    }),
  },
  missingEvidence: strList,
});

/** Questions grouped by theme in the fixed theme order, at most `max` overall. */
export function groupQuestions(q: CommitteeQuestions["questions"], max = 15) {
  const kept = q.slice(0, max);
  return QUESTION_THEMES.map((theme) => ({
    theme,
    label: THEME_LABEL[theme],
    questions: kept.filter((x) => x.theme === theme),
  })).filter((g) => g.questions.length);
}

// ---------- 6. Owner suggestion ----------
/** Signals for one person, counted from past activity. Never sent to the AI with ids or emails. */
export interface OwnerSignals {
  edits: number;
  lastEdit: string;
  requests: number;
  ownsRelated: number;
  ownsTeamUsing: number;
}
export interface OwnerCandidate extends OwnerSignals {
  userId: string;
  /** Shown only to the admin; the AI sees "Candidate 1", "Candidate 2"… */
  email: string;
  score: number;
}
export interface OwnerAdvice {
  summary: string;
  picks: { candidate: string; why: string }[];
  ownerTeam: string;
}
export const OWNER_ADVICE_SCHEMA = obj(["summary", "picks", "ownerTeam"], {
  summary: str,
  picks: { type: "array", items: obj(["candidate", "why"], { candidate: str, why: str }) },
  ownerTeam: str,
});
export interface OwnerFacts {
  technology: string;
  currentOwner: boolean;
  candidates: OwnerCandidate[];
}

/** Weighted score; recent edits count a little more. Pure so the ranking is unit-tested. */
export function ownerScore(s: OwnerSignals, today: string): number {
  const days = s.lastEdit ? (Date.parse(today) - Date.parse(s.lastEdit)) / 86_400_000 : Infinity;
  const recent = days <= 180 ? 2 : days <= 365 ? 1 : 0;
  return (
    Math.min(s.edits, 10) * 2 + recent + s.requests * 3 + s.ownsRelated * 2 + s.ownsTeamUsing * 3
  );
}

/** Collects the signals per person from activity rows; skips the system user and empty ids. */
export function ownerCandidates(
  input: {
    itemId: string;
    edits: { actor: string | null; created_at: string }[];
    requests: { user_id: string | null }[];
    relatedOwners: (string | null)[];
    teamOwners: (string | null)[];
    exclude?: (string | null)[];
  },
  today: string,
  max = 5,
): Omit<OwnerCandidate, "email">[] {
  const skip = new Set((input.exclude ?? []).filter(Boolean) as string[]);
  const by = new Map<string, OwnerSignals>();
  const get = (id: string | null) => {
    if (!id || skip.has(id) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    let s = by.get(id);
    if (!s)
      by.set(id, (s = { edits: 0, lastEdit: "", requests: 0, ownsRelated: 0, ownsTeamUsing: 0 }));
    return s;
  };
  for (const e of input.edits) {
    const s = get(e.actor);
    if (!s) continue;
    s.edits++;
    const d = String(e.created_at).slice(0, 10);
    if (d > s.lastEdit) s.lastEdit = d;
  }
  for (const r of input.requests) {
    const s = get(r.user_id);
    if (s) s.requests++;
  }
  for (const o of input.relatedOwners) {
    const s = get(o);
    if (s) s.ownsRelated++;
  }
  for (const o of input.teamOwners) {
    const s = get(o);
    if (s) s.ownsTeamUsing++;
  }
  return [...by.entries()]
    .map(([userId, s]) => ({ userId, ...s, score: ownerScore(s, today) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.userId.localeCompare(b.userId))
    .slice(0, max);
}

/** What the AI may see about candidates: labels and counts only. */
export const candidateLabel = (i: number) => `Candidate ${i + 1}`;
export function anonymousCandidates(c: OwnerSignals[]) {
  return c.map((x, i) => ({
    label: candidateLabel(i),
    editsToThisTechnology: x.edits,
    lastEdit: x.lastEdit || "never",
    requestsAboutIt: x.requests,
    ownsRelatedTechnologies: x.ownsRelated,
    ownsTeamsUsingIt: x.ownsTeamUsing,
  }));
}
/** Maps AI picks back to candidates by label; unknown labels are dropped. */
export function resolvePicks<C>(picks: OwnerAdvice["picks"], candidates: C[]) {
  const seen = new Set<number>();
  return picks.flatMap((p) => {
    const m = /^candidate\s+(\d+)$/i.exec(p.candidate.trim());
    const i = m ? Number(m[1]) - 1 : -1;
    if (i < 0 || i >= candidates.length || seen.has(i)) return [];
    seen.add(i);
    return [{ candidate: candidates[i]!, why: p.why }];
  });
}
