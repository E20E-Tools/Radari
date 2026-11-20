import type { RadarItem, RingId } from "./radar-types";

/** "What's new on the radar": built only from data already on the site (no outside sources). */
export interface RadarUpdate {
  id: string;
  kind: "added" | "moved" | "decision" | "review";
  date: string;
  /** Plain sentence, e.g. "Kafka moved to Trial". */
  text: string;
  itemId: string | null;
}

export interface DecisionLite {
  ref: number;
  title: string;
  technology_id: string | null;
  outcome: string;
  decided_at: string;
}

const RING: Record<RingId, string> = {
  adopt: "Adopt",
  trial: "Trial",
  assess: "Assess",
  hold: "Hold",
};
const OUTCOME: Record<string, string> = {
  approved: "approved",
  rejected: "rejected",
  deferred: "deferred",
  changes_requested: "asked for changes on",
};

const day = (d: Date) => d.toISOString().slice(0, 10);

export function buildRadarUpdates(
  items: RadarItem[],
  decisions: DecisionLite[],
  today = new Date(),
  { recentDays = 30, reviewDays = 14, max = 12 } = {},
): RadarUpdate[] {
  const since = day(new Date(today.getTime() - recentDays * 86_400_000));
  const now = day(today);
  const soon = day(new Date(today.getTime() + reviewDays * 86_400_000));
  const out: RadarUpdate[] = [];
  for (const i of items) {
    const hist = [...(i.history ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    hist.forEach((h, n) => {
      if (h.date < since || h.date > now) return;
      const first = n === 0;
      out.push({
        id: `${i.id}:${h.date}:${h.ring}`,
        kind: first ? "added" : "moved",
        date: h.date,
        text: first
          ? `${i.name} added in ${RING[h.ring] ?? h.ring}`
          : `${i.name} moved to ${RING[h.ring] ?? h.ring}`,
        itemId: i.id,
      });
    });
    if (i.nextReviewDate && i.nextReviewDate >= now && i.nextReviewDate <= soon)
      out.push({
        id: `${i.id}:review:${i.nextReviewDate}`,
        kind: "review",
        date: i.nextReviewDate,
        text: `${i.name} is due for review on ${i.nextReviewDate}`,
        itemId: i.id,
      });
  }
  for (const d of decisions) {
    const date = (d.decided_at ?? "").slice(0, 10);
    if (!date || date < since || date > now) continue;
    out.push({
      id: `gov:${d.ref}:${date}`,
      kind: "decision",
      date,
      text: `Committee ${OUTCOME[d.outcome] ?? d.outcome} ${d.title}`,
      itemId: d.technology_id,
    });
  }
  // Newest news first; upcoming reviews after the news, soonest first.
  const news = out.filter((u) => u.kind !== "review").sort((a, b) => b.date.localeCompare(a.date));
  const reviews = out
    .filter((u) => u.kind === "review")
    .sort((a, b) => a.date.localeCompare(b.date));
  return [...news, ...reviews].slice(0, max);
}

/** Stable key of what is shown; a dismissal only lasts until something new appears. */
export const updatesKey = (u: RadarUpdate[]) => u.map((x) => x.id).join("|");
