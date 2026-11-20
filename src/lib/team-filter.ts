import type { RadarItem } from "./radar-types";

export type TeamOption = { slug: string; label: string; count: number };

const PLACEHOLDER = /to be confirmed|placeholder|not provided|^n\/?a$|^-+$/i;

/** Splits a free-text "teams using it" value into individual team names. */
export function splitTeams(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\u060c;\n|]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 80 && !PLACEHOLDER.test(s));
}

/** URL-safe slug that keeps Arabic letters, e.g. "Platform Team" → "platform-team". */
export function teamSlug(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

export function teamOptions(items: RadarItem[]): TeamOption[] {
  const map = new Map<string, TeamOption>();
  for (const i of items) {
    const seen = new Set<string>();
    for (const name of splitTeams(i.teamsUsing)) {
      const slug = teamSlug(name);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      const cur = map.get(slug);
      if (cur) cur.count++;
      else map.set(slug, { slug, label: name, count: 1 });
    }
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function itemUsedByTeam(item: RadarItem, slug: string): boolean {
  return splitTeams(item.teamsUsing).some((n) => teamSlug(n) === slug);
}
