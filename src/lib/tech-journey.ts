import { historyDay } from "./history-date";
import type { RingId } from "./radar-types";

/**
 * A technology's journey: the rings it has been in, in order, how long each lasted, and what
 * happened in each stage (move notes, requests, committee decisions, clearances, reviews).
 * Pure: callers pass only what the viewer is allowed to see.
 */
export type JourneyKind = "entered" | "note" | "request" | "decision" | "clearance" | "review";
export interface JourneyEvent {
  date: string; // YYYY-MM-DD or ISO
  kind: JourneyKind;
  title: string;
  detail?: string | undefined;
}
export interface JourneyStage {
  ring: RingId;
  from: string;
  to: string | null;
  days: number;
  current: boolean;
  events: JourneyEvent[];
}

const day = (d: string) => d.slice(0, 10);
const daysBetween = (a: string, b: string) =>
  Math.max(0, Math.round((Date.parse(day(b)) - Date.parse(day(a))) / 86_400_000));

export function buildJourney(
  history: readonly { date: string; ring: RingId; note?: string | undefined }[],
  extra: readonly JourneyEvent[],
  currentRing: RingId,
  today: string,
  label: (r: RingId) => string = (r) => r,
): JourneyStage[] {
  const h = [...history]
    // Month-only dates (YYYY-MM, from the first import) count as the first of the month.
    .flatMap((x) => {
      const d = historyDay(x.date);
      return d ? [{ ...x, date: d }] : [];
    })
    .sort((a, b) => day(a.date).localeCompare(day(b.date)));
  const stages: JourneyStage[] = [];
  for (const entry of h) {
    const last = stages.at(-1);
    const note = (entry.note ?? "").trim();
    if (!last || last.ring !== entry.ring) {
      if (last) last.to = day(entry.date);
      stages.push({
        ring: entry.ring,
        from: day(entry.date),
        to: null,
        days: 0,
        current: false,
        events: [
          {
            date: day(entry.date),
            kind: "entered",
            title: last
              ? `Moved from ${label(last.ring)} to ${label(entry.ring)}`
              : `Entered the radar in ${label(entry.ring)}`,
            detail: note || undefined,
          },
        ],
      });
    } else if (note)
      last.events.push({ date: day(entry.date), kind: "note", title: "Note", detail: note });
  }
  // History can lag behind the live ring (e.g. an edit without a history entry), or be empty:
  // the live ring then starts at the earliest thing we know about after the last history entry.
  if (!stages.length || stages.at(-1)!.ring !== currentRing) {
    const last = stages.at(-1);
    const after = last ? last.from : "";
    const known = extra
      .map((e) => day(e.date))
      .filter((d) => d > after && d <= day(today))
      .sort();
    const from = known[0] ?? day(today);
    if (last) last.to = from;
    stages.push({
      ring: currentRing,
      from,
      to: null,
      days: 0,
      current: false,
      events: [
        {
          date: from,
          kind: "entered",
          title: last
            ? `Moved from ${label(last.ring)} to ${label(currentRing)}`
            : `In ${label(currentRing)} (first recorded date)`,
        },
      ],
    });
  }
  for (const e of [...extra].sort((a, b) => a.date.localeCompare(b.date))) {
    const d = day(e.date);
    const s =
      stages.find((st) => d >= st.from && (st.to === null || d < st.to)) ??
      (d < stages[0]!.from ? stages[0]! : stages.at(-1)!);
    s.events.push({ ...e, date: d });
  }
  for (const s of stages) {
    s.events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "entered" ? -1 : 1));
    s.days = daysBetween(s.from, s.to ?? today);
  }
  stages.at(-1)!.current = true;
  return stages;
}

/** "1 year 2 months", "3 months", "12 days" — rough, for reading at a glance. */
export function durationText(days: number): string {
  if (days < 31) return `${days} day${days === 1 ? "" : "s"}`;
  const months = Math.round(days / 30.44);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"}`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `${y} year${y === 1 ? "" : "s"}${m ? ` ${m} month${m === 1 ? "" : "s"}` : ""}`;
}

export interface ChangeEventRow {
  created_at: string;
  operation: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

const SKIP_FIELDS = new Set(["history", "pos", "status", "ring", "quadrant", "id"]);
const RINGS = ["adopt", "trial", "assess", "hold"];

/**
 * Turns change-log rows into journey input: ring entries (added, ring moves) join the history;
 * other edits become dated "updated" events. Existing history entries win on the same day+ring.
 */
export function journeyFromChanges(
  history: readonly { date: string; ring: RingId; note?: string | undefined }[],
  rows: readonly ChangeEventRow[],
): {
  history: { date: string; ring: RingId; note?: string | undefined }[];
  events: JourneyEvent[];
} {
  const out = [...history];
  const events: JourneyEvent[] = [];
  const has = (d: string, r: string) => out.some((h) => day(h.date) === d && h.ring === r);
  for (const row of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const d = day(row.created_at);
    const after = row.after ?? {};
    const before = row.before ?? {};
    const ring = String(after["ring"] ?? "");
    const reason = (row.reason ?? "").trim();
    if (row.operation.toLowerCase() === "delete" || !RINGS.includes(ring)) continue;
    const moved = String(before["ring"] ?? "") !== ring;
    if (moved) {
      if (!has(d, ring)) out.push({ date: d, ring: ring as RingId, note: reason || undefined });
      continue;
    }
    const changed = Object.keys({ ...before, ...after }).filter(
      (k) =>
        !SKIP_FIELDS.has(k) &&
        !k.endsWith("Ar") &&
        JSON.stringify(before[k]) !== JSON.stringify(after[k]),
    );
    if (changed.length)
      events.push({
        date: row.created_at,
        kind: "note",
        title: `Updated ${changed.slice(0, 6).map(fieldName).join(", ")}${changed.length > 6 ? "…" : ""}`,
        detail: reason || undefined,
      });
  }
  return { history: out, events };
}

const FIELD_NAMES: Record<string, string> = {
  name: "name",
  quadrant: "section",
  description: "description",
  rationale: "rationale",
  whenToUse: "when to use",
  whenNotToUse: "when not to use",
  recommendedAlternative: "recommended alternative",
  techChampion: "champion",
  teamsUsing: "teams using it",
  license: "licence",
  securityStatus: "security status",
  nextReviewDate: "next review date",
  documentationUrl: "documentation link",
  adrUrl: "decision record link",
  strategyObjective: "strategy objective",
  badge: "badge",
  tags: "tags",
};

/** A stored field key in words people use ("strategyObjective" → "strategy objective"). */
export function fieldName(key: string): string {
  return (
    FIELD_NAMES[key] ??
    key
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .toLowerCase()
  );
}
