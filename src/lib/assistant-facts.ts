/**
 * Technology facts for the assistant: the same human-readable fields a signed-in user sees on the
 * technology page (never emails, user ids or other account data). Every source row must already
 * have been read with the asking user's own client, so row-level security decides what exists here.
 */
import type { AssistantItem } from "./assistant-context";

export interface AssistantFacts {
  status?: string | undefined;
  champion?: string | undefined;
  teamsUsing?: string | undefined;
  ownerTeam?: string | undefined;
  criticality?: string | undefined;
  license?: string | undefined;
  security?: string | undefined;
  whenToUse?: string | undefined;
  whenNotToUse?: string | undefined;
  alternative?: string | undefined;
  nextReview?: string | undefined;
  /** Plain-language review state relative to today ("overdue by 3 days", "due in 10 days"). */
  review?: string | undefined;
  lastReviewed?: string | undefined;
  lastUpdated?: string | undefined;
  firstSeen?: string | undefined;
  lastChange?: { date: string; what: string; reason?: string | undefined } | undefined;
  history?: { date: string; ring: string; note?: string | undefined }[] | undefined;
  plan?: string | undefined;
  sunset?: string | undefined;
  assessment?: string | undefined;
}

/** Rows read for one technology; any of them may be missing when the user cannot see it. */
export interface FactSources {
  updatedAt?: string | null;
  stewardship?: {
    owner_team?: string | null;
    criticality?: string | null;
    next_review?: string | null;
    last_reviewed?: string | null;
    plan_kind?: string | null;
    sunset_date?: string | null;
  } | null;
  dates?: { first_seen_at?: string | null; last_reviewed_at?: string | null } | null;
  lastChange?: {
    created_at: string;
    operation: string;
    before?: unknown;
    after?: unknown;
    reason?: string | null;
    source?: string | null;
  } | null;
  assessment?: { weighted_score: number | null; status: string; updated_at: string } | null;
}

const DAY_MS = 86_400_000;

function text(v: unknown, max = 160): string | undefined {
  if (typeof v !== "string") return undefined;
  const visible = Array.from(v, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 ? " " : ch;
  }).join("");
  const s = visible.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : undefined;
}

/** YYYY-MM-DD from a date or timestamp string; anything else is dropped. */
function day(v: unknown): string | undefined {
  const s = typeof v === "string" ? v.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
}

function reviewState(next: string | undefined, today: string): string | undefined {
  if (!next) return undefined;
  const diff = Math.round((Date.parse(next) - Date.parse(today)) / DAY_MS);
  if (!Number.isFinite(diff)) return undefined;
  if (diff < 0) return `overdue by ${-diff} day${diff === -1 ? "" : "s"}`;
  if (diff === 0) return "due today";
  return `due in ${diff} day${diff === 1 ? "" : "s"}`;
}

const ringOf = (v: unknown) =>
  v && typeof v === "object" && "ring" in v ? text((v as { ring: unknown }).ring, 20) : undefined;

function describeChange(c: NonNullable<FactSources["lastChange"]>): string {
  const from = ringOf(c.before);
  const to = ringOf(c.after);
  if (c.operation === "create" || c.operation === "insert")
    return `added to the radar${to ? ` in ${to}` : ""}`;
  if (c.operation === "delete") return "removed from the radar";
  if (from && to && from !== to) return `ring ${from} → ${to}`;
  return "details updated";
}

function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

/** Adds page-visible facts to a normalized item. `raw` is the item's stored data. */
export function attachFacts(
  item: AssistantItem,
  raw: unknown,
  sources: FactSources,
  today: string,
): AssistantItem {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = sources.stewardship ?? null;
  const nextReview = day(r["nextReviewDate"]) ?? day(s?.next_review);
  const history = Array.isArray(r["history"])
    ? (r["history"] as Record<string, unknown>[])
        .map((h) =>
          clean({
            date: text(h["date"], 10) ?? "",
            ring: text(h["ring"], 20) ?? "",
            note: text(h["note"], 200),
          }),
        )
        .filter((h) => h.date && h.ring)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 3)
    : [];
  const a = sources.assessment;
  const facts: AssistantFacts = clean({
    status: text(r["status"], 30),
    champion: text(r["techChampion"], 120),
    teamsUsing: text(r["teamsUsing"], 200),
    ownerTeam: text(s?.owner_team, 120),
    criticality: text(s?.criticality, 30),
    license: text(r["license"], 80),
    security: text(r["securityStatus"], 200),
    whenToUse: text(r["whenToUse"], 400),
    whenNotToUse: text(r["whenNotToUse"], 400),
    alternative: text(r["recommendedAlternative"], 160),
    nextReview,
    review: reviewState(nextReview, today),
    lastReviewed: day(s?.last_reviewed) ?? day(sources.dates?.last_reviewed_at),
    lastUpdated: day(sources.updatedAt),
    firstSeen: day(sources.dates?.first_seen_at),
    lastChange: sources.lastChange
      ? clean({
          date: day(sources.lastChange.created_at) ?? "",
          what: describeChange(sources.lastChange),
          reason: text(sources.lastChange.reason, 300),
        })
      : undefined,
    history: history.length ? history : undefined,
    plan: s?.plan_kind && s.plan_kind !== "none" ? text(s.plan_kind, 40) : undefined,
    sunset: day(s?.sunset_date),
    assessment:
      a && a.weighted_score !== null
        ? `${a.weighted_score} / 5 (${a.status} ${day(a.updated_at) ?? ""})`.replace(" )", ")")
        : undefined,
  });
  return { ...item, facts };
}

/** People and team names that make a question about the radar recognisable to the scope guard. */
export function factNames(items: AssistantItem[]): string[] {
  const names = new Set<string>();
  for (const i of items) {
    if (i.facts?.champion) names.add(i.facts.champion);
    if (i.facts?.ownerTeam) names.add(i.facts.ownerTeam);
  }
  return [...names];
}

export interface AssistantContextBlocks {
  /** Full facts for the technologies the question is about. */
  details: string;
  /** One compact line per technology, for radar-wide questions (overdue, owners, rings). */
  catalog: string;
  catalogTruncated: boolean;
}

export const CONTEXT_BUDGET = { details: 7000, catalog: 7000 } as const;

/** Serializes facts as JSON lines (data, never instructions) within fixed size budgets. */
export function assistantContext(
  all: AssistantItem[],
  relevant: AssistantItem[],
  budget: { details: number; catalog: number } = CONTEXT_BUDGET,
): AssistantContextBlocks {
  const fit = (lines: string[], max: number) => {
    const out: string[] = [];
    let size = 0;
    for (const line of lines) {
      if (size + line.length + 1 > max) return { text: out.join("\n"), truncated: true };
      out.push(line);
      size += line.length + 1;
    }
    return { text: out.join("\n"), truncated: false };
  };
  const details = fit(
    relevant.map((i) =>
      JSON.stringify(
        clean({
          ref: i.id,
          name: i.name,
          quadrant: i.quadrant,
          ring: i.ring,
          description: i.description || undefined,
          rationale: i.rationale || undefined,
          tags: i.tags.length ? i.tags : undefined,
          ...i.facts,
        }),
      ),
    ),
    budget.details,
  );
  const catalog = fit(
    all.map((i) =>
      JSON.stringify(
        clean({
          ref: i.id,
          name: i.name,
          quadrant: i.quadrant,
          ring: i.ring,
          status: i.facts?.status,
          champion: i.facts?.champion,
          ownerTeam: i.facts?.ownerTeam,
          nextReview: i.facts?.nextReview,
          review: i.facts?.review,
          lastReviewed: i.facts?.lastReviewed,
          lastUpdated: i.facts?.lastUpdated,
          lastChange: i.facts?.lastChange?.date,
        }),
      ),
    ),
    budget.catalog,
  );
  return { details: details.text, catalog: catalog.text, catalogTruncated: catalog.truncated };
}
