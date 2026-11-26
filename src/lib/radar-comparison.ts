import { MAX_ROWS, verifyBackup } from "./data-safety";
import { RINGS, type RingId } from "./radar-types";

/**
 * Read-only comparison between this radar and another radar's export (another branch or
 * organisation). Accepts the existing export formats: the full JSON backup (`app: "ea-radar"`,
 * checksum verified), the public JSON feed (`/api/public/radar`: `{ schemaVersion, items }`) or a
 * plain array of technologies. Nothing here writes anything: results are shown, never merged.
 */
export interface ComparisonItem {
  id: string;
  name: string;
  ring: RingId;
  quadrant: string;
}
export interface ComparisonSource {
  format: "backup" | "public_feed" | "list";
  items: ComparisonItem[];
  /** Entries skipped because they had no name or no valid ring. */
  skipped: number;
}
export type ParseResult =
  { ok: true; source: ComparisonSource; warnings: string[] } | { ok: false; error: string };

export const COMPARISON_MAX_BYTES = 5 * 1024 * 1024;

/** Names match across organisations even when ids differ: case, spacing and punctuation ignored. */
export function matchKey(name: string): string {
  return name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, "");
}

function normalise(raw: unknown[]): { items: ComparisonItem[]; skipped: number } {
  const items: ComparisonItem[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const r of raw) {
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const name = typeof o["name"] === "string" ? o["name"].trim().slice(0, 200) : "";
    const ring = typeof o["ring"] === "string" ? o["ring"].trim().toLowerCase() : "";
    if (
      !name ||
      !matchKey(name) ||
      !(RINGS as string[]).includes(ring) ||
      seen.has(matchKey(name))
    ) {
      skipped++;
      continue;
    }
    seen.add(matchKey(name));
    items.push({
      id: typeof o["id"] === "string" ? o["id"].slice(0, 80) : "",
      name,
      ring: ring as RingId,
      quadrant: typeof o["quadrant"] === "string" ? o["quadrant"].slice(0, 80) : "",
    });
  }
  return { items, skipped };
}

export async function parseRadarExport(text: string): Promise<ParseResult> {
  if (new TextEncoder().encode(text).length > COMPARISON_MAX_BYTES)
    return { ok: false, error: "The file is larger than 5 MB." };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  let format: ComparisonSource["format"];
  let raw: unknown[];
  const warnings: string[] = [];
  if (Array.isArray(parsed)) {
    format = "list";
    raw = parsed;
  } else if (
    parsed &&
    typeof parsed === "object" &&
    (parsed as { app?: unknown }).app === "ea-radar"
  ) {
    const check = await verifyBackup(text);
    if (!check.ok) return { ok: false, error: check.error };
    format = "backup";
    raw = check.backup.items;
    warnings.push(...check.warnings);
  } else if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { items?: unknown }).items)
  ) {
    format = "public_feed";
    raw = (parsed as { items: unknown[] }).items;
  } else {
    return { ok: false, error: "This is not a radar export (backup, public feed or list)." };
  }
  if (raw.length > MAX_ROWS)
    return { ok: false, error: `The export has more than ${MAX_ROWS} technologies.` };
  const { items, skipped } = normalise(raw);
  if (!items.length) return { ok: false, error: "The export has no technologies with a ring." };
  if (skipped)
    warnings.push(
      `${skipped} entr${skipped === 1 ? "y was" : "ies were"} skipped (no name, no valid ring or a repeated name).`,
    );
  return { ok: true, source: { format, items, skipped }, warnings };
}

export interface RingPair {
  name: string;
  ours: ComparisonItem;
  theirs: ComparisonItem;
}
export interface Comparison {
  agreements: RingPair[];
  /** Same technology, different ring; sorted by how far apart the rings are, then name. */
  disagreements: Array<RingPair & { distance: number }>;
  onlyOurs: ComparisonItem[];
  onlyTheirs: ComparisonItem[];
  /** matrix[ourRing][theirRing] = number of shared technologies. */
  matrix: Record<RingId, Record<RingId, number>>;
  /** Share of shared technologies in the same ring, 0–100; null when nothing is shared. */
  agreementRate: number | null;
}

const ringIndex = (r: RingId) => RINGS.indexOf(r);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function compareRadars(
  ours: readonly ComparisonItem[],
  theirs: readonly ComparisonItem[],
): Comparison {
  const theirsByKey = new Map(theirs.map((t) => [matchKey(t.name), t]));
  const matched = new Set<string>();
  const agreements: RingPair[] = [];
  const disagreements: Comparison["disagreements"] = [];
  const onlyOurs: ComparisonItem[] = [];
  const matrix = Object.fromEntries(
    RINGS.map((r) => [r, Object.fromEntries(RINGS.map((c) => [c, 0]))]),
  ) as Comparison["matrix"];
  for (const o of ours) {
    const key = matchKey(o.name);
    const t = theirsByKey.get(key);
    if (!t || matched.has(key)) {
      onlyOurs.push(o);
      continue;
    }
    matched.add(key);
    matrix[o.ring][t.ring]++;
    const pair = { name: o.name, ours: o, theirs: t };
    if (o.ring === t.ring) agreements.push(pair);
    else disagreements.push({ ...pair, distance: Math.abs(ringIndex(o.ring) - ringIndex(t.ring)) });
  }
  const onlyTheirs = theirs.filter((t) => !matched.has(matchKey(t.name)));
  const shared = agreements.length + disagreements.length;
  return {
    agreements: agreements.sort(byName),
    disagreements: disagreements.sort((a, b) => b.distance - a.distance || byName(a, b)),
    onlyOurs: onlyOurs.sort(byName),
    onlyTheirs: onlyTheirs.sort(byName),
    matrix,
    agreementRate: shared ? Math.round((agreements.length / shared) * 100) : null,
  };
}

/** URL check for importing another radar's export: https only, no IP literals, exact allowlist. */
export function checkComparisonUrl(raw: string, allowedHosts: readonly string[]): URL | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443"))
    return null;
  const host = u.hostname.toLowerCase();
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith("[")) return null;
  return allowedHosts.map((h) => h.trim().toLowerCase()).includes(host) ? u : null;
}

/** Comma-separated exact host names from the server environment. */
export function comparisonHosts(env: string | undefined): string[] {
  return (env ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => /^[a-z0-9.-]+$/.test(h) && h.includes("."));
}
