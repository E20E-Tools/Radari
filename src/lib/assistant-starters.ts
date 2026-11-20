import type { Category, RadarItem } from "./radar-types";

/**
 * Uses the already-loaded public radar; no AI or additional reads. Questions are written in the
 * English and always mention the
 * radar so they pass the assistant's scope guard.
 */
export function assistantStarters(
  items: RadarItem[],
  categories: Category[],
  _lang: "en" = "en",
): string[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.quadrant, (counts.get(item.quadrant) ?? 0) + 1);
  const quadrant = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const group = items.filter((i) => i.quadrant === quadrant);
  const changed = [...items].sort((a, b) =>
    (b.history?.at(-1)?.date ?? "").localeCompare(a.history?.at(-1)?.date ?? ""),
  )[0];
  return [
    "Which technologies are overdue for review on the radar?",
    quadrant
      ? `What's in ${categories.find((c) => c.id === quadrant)?.name ?? quadrant}?`
      : "What do the radar quadrants mean?",
    changed
      ? `Who owns ${changed.name} and when was it last updated on the radar?`
      : "How do I request a technology change?",
    group.length >= 2
      ? `Compare ${group[0]?.name} and ${group[1]?.name} on the radar`
      : "What should we avoid for new work on the radar?",
  ];
}

export function nextDailyReset(now = new Date()): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
}
