import { historyDay } from "./history-date";
import type { HistoryEntry, RadarItem, RingId } from "./radar-types";

export const datedHistory = (h: readonly HistoryEntry[] | undefined) =>
  [...(h ?? [])]
    .map((e) => ({ e, day: historyDay(e.date) }))
    .filter((x): x is { e: HistoryEntry; day: string } => x.day !== null)
    .sort((a, b) => a.day.localeCompare(b.day));

/**
 * The move that put the item in its current ring: latest entry for that ring, with its reason.
 * Null when there is no dated entry for the current ring or no reason was recorded.
 */
export function lastMove(item: Pick<RadarItem, "ring" | "history">) {
  const h = datedHistory(item.history);
  const latest = h.at(-1);
  if (!latest || latest.e.ring !== item.ring) return null;
  const note = (latest.e.note ?? "").trim();
  // `added`: the only entry is the one that put it on the radar.
  return note ? { date: latest.day, ring: latest.e.ring, note, added: h.length === 1 } : null;
}

/** Day the item entered its current ring, or null when history does not say. */
export function inRingSince(item: Pick<RadarItem, "ring" | "history">): string | null {
  const h = datedHistory(item.history);
  let since: string | null = null;
  for (let i = h.length - 1; i >= 0; i--) {
    if (h[i]!.e.ring !== item.ring) break;
    since = h[i]!.day;
  }
  return since;
}

/** Rings where staying too long needs a decision (adopt or hold are end states). */
export const STALE_RINGS: readonly RingId[] = ["trial", "assess"];
export const STALE_MONTHS = 12;

/**
 * Trial/Assess technologies that have not moved for `months` (by their history): candidates for a
 * decision. Items without a dated entry are left out rather than guessed.
 */
export function staleTechnologies(
  items: readonly RadarItem[],
  today: string,
  months = STALE_MONTHS,
) {
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  const limit = cutoff.toISOString().slice(0, 10);
  return items
    .filter((i) => STALE_RINGS.includes(i.ring))
    .map((i) => ({ item: i, since: inRingSince(i) }))
    .filter((x): x is { item: RadarItem; since: string } => !!x.since && x.since <= limit)
    .sort((a, b) => a.since.localeCompare(b.since));
}

/** One row per history entry (oldest first) for the movement-history CSV. */
export function historyRows(items: readonly RadarItem[], quadrantName: (id: string) => string) {
  const rows: string[][] = [];
  for (const i of items) {
    let prev: RingId | null = null;
    for (const { e, day } of datedHistory(i.history)) {
      rows.push([day, i.name, quadrantName(i.quadrant), prev ?? "", e.ring, (e.note ?? "").trim()]);
      prev = e.ring;
    }
  }
  return rows.sort((x, y) => x[0]!.localeCompare(y[0]!) || x[1]!.localeCompare(y[1]!));
}
export const HISTORY_CSV_HEADER = [
  "Date",
  "Technology",
  "Section",
  "From ring",
  "To ring",
  "Reason",
];
