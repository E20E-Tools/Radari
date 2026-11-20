import type { Candidate, RingReview } from "./ai-insights";
import { safeCsvCell } from "./item-field-rules";
import type { ReportTable } from "./report-data";

/** Serializable content envelope stored in ai_suggestions.content for the monthly kinds. */
export interface SuggestContent {
  summary?: string;
  candidates?: Candidate[];
  reviews?: RingReview[];
}

/** Row shape read from ai_suggestions for the AI Suggest page (monthly kinds only). */
export interface SuggestRow {
  id: string;
  kind: "monthly_candidates" | "monthly_ring_review";
  period: string;
  status: string;
  content: SuggestContent;
  item_status: Record<string, string> | null;
  model: string;
  created_at: string;
  scheduled: boolean;
}

export interface CandidatesContent {
  summary: string;
  candidates: Candidate[];
}

export interface ReviewsContent {
  summary: string;
  reviews: RingReview[];
}

export function asCandidates(content: SuggestContent | null | undefined): CandidatesContent | null {
  return Array.isArray(content?.candidates)
    ? { summary: content.summary ?? "", candidates: content.candidates }
    : null;
}

export function asReviews(content: SuggestContent | null | undefined): ReviewsContent | null {
  return Array.isArray(content?.reviews)
    ? { summary: content.summary ?? "", reviews: content.reviews }
    : null;
}

/** Stable per-item keys stored in ai_suggestions.item_status via ai_suggestion_review_item. */
export const candidateKey = (c: Pick<Candidate, "name">) => `c:${c.name}`;
export const reviewKey = (r: Pick<RingReview, "ref">) => `r:${r.ref}`;

export type ItemDecision = "accepted" | "dismissed" | undefined;
export function itemDecision(row: SuggestRow, key: string): ItemDecision {
  const v = row.item_status?.[key];
  return v === "accepted" || v === "dismissed" ? v : undefined;
}

/** Shared data for CSV and Excel; preserves both sections and individual decisions. */
export function suggestionsTable(rows: SuggestRow[]): ReportTable {
  const header = [
    "Section",
    "Name",
    "Quadrant",
    "Current ring",
    "Suggested ring",
    "Maturity",
    "Reason",
    "Source",
    "Decision",
  ];
  const records: string[][] = [];
  for (const row of rows) {
    const c = asCandidates(row.content);
    if (c)
      for (const cand of c.candidates)
        records.push([
          "New candidate",
          cand.name,
          cand.quadrant,
          "",
          cand.ring,
          cand.maturity ?? "",
          cand.reason,
          cand.source,
          itemDecision(row, candidateKey(cand)) ?? "pending",
        ]);
    const r = asReviews(row.content);
    if (r)
      for (const rev of r.reviews)
        records.push([
          rev.action === "move" ? "Ring move" : "Keep",
          rev.name,
          "",
          rev.current,
          rev.suggested,
          "",
          rev.reason,
          rev.source,
          itemDecision(row, reviewKey(rev)) ?? "pending",
        ]);
  }
  return { name: "AI Suggest", headers: header, rows: records };
}

/** Formula-safe CSV using the same records as the Excel export. */
export function suggestionsCsv(rows: SuggestRow[]): string {
  const table = suggestionsTable(rows);
  return [table.headers, ...table.rows].map((r) => r.map(safeCsvCell).join(",")).join("\r\n");
}

/** One reviewable suggestion card (candidate or move) with its run and decision. */
export type SuggestEntry =
  | { kind: "candidate"; row: SuggestRow; key: string; decision: ItemDecision; c: Candidate }
  | { kind: "move"; row: SuggestRow; key: string; decision: ItemDecision; r: RingReview };

/** Flattens runs into cards; ring reviews contribute only "move" actions, as before. */
export function suggestionEntries(rows: SuggestRow[]): SuggestEntry[] {
  return rows.flatMap((row): SuggestEntry[] => {
    if (row.kind === "monthly_candidates")
      return (asCandidates(row.content)?.candidates ?? []).map((c) => {
        const key = candidateKey(c);
        return { kind: "candidate", row, key, decision: itemDecision(row, key), c };
      });
    return (asReviews(row.content)?.reviews ?? [])
      .filter((r) => r.action === "move")
      .map((r) => {
        const key = reviewKey(r);
        return { kind: "move", row, key, decision: itemDecision(row, key), r };
      });
  });
}

export function suggestionStats(entries: SuggestEntry[]) {
  return {
    candidates: entries.filter((e) => e.kind === "candidate").length,
    moves: entries.filter((e) => e.kind === "move").length,
    approved: entries.filter((e) => e.decision === "accepted").length,
    rejected: entries.filter((e) => e.decision === "dismissed").length,
  };
}

/** The latest AI Suggest entry about one technology, reduced to the fields placement shares. */
export interface LinkedSuggest {
  source: "move" | "keep" | "candidate";
  period: string;
  ring: Candidate["ring"];
  /** Quadrant id or name as stored; ring reviews keep the current quadrant (null). */
  quadrant: string | null;
  reason: string;
  decision: ItemDecision;
}

const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Finds the newest monthly AI Suggest entry for a technology: ring reviews match by item id
 * (or name), candidates match by name. Rows are newest first, as listAiSuggestions returns them.
 */
export function linkedSuggestFor(
  rows: SuggestRow[],
  item: { id?: string; name: string },
): LinkedSuggest | null {
  const name = normName(item.name);
  if (!name && !item.id) return null;
  const sorted = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const row of sorted) {
    for (const r of asReviews(row.content)?.reviews ?? []) {
      if ((item.id && r.ref === item.id) || (name && normName(r.name) === name))
        return {
          source: r.action,
          period: row.period,
          ring: r.suggested,
          quadrant: null,
          reason: r.reason,
          decision: itemDecision(row, reviewKey(r)),
        };
    }
    for (const c of asCandidates(row.content)?.candidates ?? []) {
      if (name && normName(c.name) === name)
        return {
          source: "candidate",
          period: row.period,
          ring: c.ring,
          quadrant: c.quadrant,
          reason: c.reason,
          decision: itemDecision(row, candidateKey(c)),
        };
    }
  }
  return null;
}

/** Agreement on the shared fields; quadrant is null when AI Suggest did not state one. */
export function compareWithLinked(
  placement: { ring: string; quadrant: string },
  linked: LinkedSuggest,
  quadrantNames: (id: string) => string[],
): { ring: boolean; quadrant: boolean | null } {
  const q = linked.quadrant ? normName(linked.quadrant) : null;
  return {
    ring: placement.ring === linked.ring,
    quadrant:
      q === null
        ? null
        : [placement.quadrant, ...quadrantNames(placement.quadrant)].some(
            (v) => v && normName(v) === q,
          ),
  };
}

/** One part of a monthly run as returned by runMonthlyReview. */
export interface RunPartResult {
  kind: string;
  status: string;
  message?: string;
}

/** Statuses that mean the part finished without a problem. */
const RUN_FINE = new Set(["ok", "already_done", "skipped"]);

/** Plain-English next steps for failures whose server message is generic. */
const RUN_HINTS: Record<string, string> = {
  truncated:
    "The AI reply was cut off by the answer length limit. Raise Max answer tokens in AI settings, then run again.",
  unparseable: "The AI reply could not be read. Run again.",
  save_failed: "The suggestions could not be saved. Run again.",
};

/**
 * Summarises a monthly run for the page toast. Success is only claimed when nothing failed,
 * so a run that saved nothing can never look successful.
 */
export function runOutcome(results: RunPartResult[]): {
  tone: "success" | "warning" | "error";
  text: string;
} {
  if (!results.length) return { tone: "error", text: "The run did not produce any result." };
  const failed = results.filter((r) => !RUN_FINE.has(r.status));
  if (!failed.length) {
    const saved = results.some((r) => r.status === "ok");
    return saved
      ? { tone: "success", text: "New suggestions generated" }
      : { tone: "success", text: "This month's suggestions are already up to date." };
  }
  const first = failed[0]!;
  const reason =
    RUN_HINTS[first.status] ?? first.message ?? `The run did not finish (${first.status}).`;
  const saved = results.some((r) => r.status === "ok");
  return saved
    ? {
        tone: "warning",
        text: `Some suggestions were generated, but part of the run failed. ${reason}`,
      }
    : { tone: "error", text: reason };
}
