import type { RadarItem } from "./radar-types";
import { norm } from "./assistant-context";
import { fuzzyToken, TECHNOLOGY_ALIASES } from "./assistant-retrieval";
import { safeCsvCell } from "./item-field-rules";

/**
 * Mirrors the database `search_query_normalize`: lower-case, Arabic diacritics/tatweel removed,
 * alef/ya/ta-marbuta/hamza-seat variants folded, whitespace collapsed, at most 120 characters.
 */
export function normalizeSearchQuery(q: string): string {
  return q
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627")
    .replace(/\u0649/g, "\u064a")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u064a")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
    .trim();
}

/** Mirrors `search_query_storable`: emails and long numbers are never recorded. */
export function isStorableQuery(q: string): boolean {
  return q.length >= 2 && q.length <= 120 && !q.includes("@") && !/[0-9\u0660-\u0669]{6,}/.test(q);
}

export interface UnmetSearchRow {
  query: string;
  searches: number;
  visitors: number;
  lastSearched: string;
  dismissed: boolean;
}
export interface UnmetSearchReport {
  rows: UnmetSearchRow[];
  total: number;
  suppressed: number;
  dismissed: number;
}
export const UNMET_PERIODS = [7, 30, 90] as const;

const compact = (s: string) =>
  norm(s)
    .replace(/\.js\b/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
const tokens = (s: string) =>
  norm(s)
    .split(/[^\p{L}\p{N}+#.]+/u)
    .filter((t) => t.length >= 2);

export interface PossibleMatch {
  id: string;
  name: string;
}

/**
 * Existing technologies an unmatched query probably meant, using the assistant's deterministic
 * retrieval pieces (curated aliases, Arabic folding, fuzzy tokens). Names only, so a match means
 * a likely synonym, transliteration or misspelling rather than a loosely related topic.
 */
export function possibleMatches(
  query: string,
  items: readonly Pick<RadarItem, "id" | "name">[],
  limit = 2,
): PossibleMatch[] {
  const q = norm(query).trim();
  const qc = compact(q);
  const qt = tokens(q);
  if (qc.length < 2) return [];
  const canonical = new Set<string>();
  for (const [name, aliases] of Object.entries(TECHNOLOGY_ALIASES))
    if (
      name === q ||
      aliases.some((a) => {
        const n = norm(a);
        return n === q || compact(n) === qc || qt.includes(n);
      })
    )
      canonical.add(name);
  const scored = items.map((item) => {
    let best = 0;
    for (const raw of [item.name]) {
      if (!raw) continue;
      const n = norm(raw);
      const nc = compact(n);
      const parts = tokens(n);
      let s = 0;
      if (nc === qc) s = 10;
      else if (canonical.has(n) || parts.some((p) => canonical.has(p))) s = 9;
      else if (nc.length >= 3 && qc.length >= 3 && (nc.includes(qc) || qc.includes(nc))) s = 7;
      else if (fuzzyToken(qc, nc) || parts.some((p) => qt.some((t) => fuzzyToken(t, p)))) s = 6;
      best = Math.max(best, s);
    }
    return { item, best };
  });
  return scored
    .filter((x) => x.best > 0)
    .sort((a, b) => b.best - a.best || a.item.name.localeCompare(b.item.name))
    .slice(0, limit)
    .map(({ item }) => ({ id: item.id, name: item.name }));
}

export function unmetSearchesCsv(
  rows: readonly UnmetSearchRow[],
  match: (q: string) => string,
  headers: readonly string[],
): string {
  const lines = [headers.map(safeCsvCell).join(",")];
  for (const r of rows)
    lines.push(
      [r.query, r.searches, r.visitors, r.lastSearched, match(r.query)].map(safeCsvCell).join(","),
    );
  return lines.join("\r\n");
}
