import type { RadarItem, RingId } from "./radar-types";
import { RINGS } from "./radar-types";
import { safeCsvCell } from "./item-field-rules";

/** Folds Arabic hamza/alef/ya/ta-marbuta variants, diacritics, tatweel and Latin case/accents. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // harakat, dagger alef, tatweel
    .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u064a")
    .replace(/\u0649/g, "\u064a")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0621/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ")
    .trim();
}

/** Light stemming: Arabic "legacy input"/"legacy input" prefix and common Latin plurals. */
export function stem(token: string): string {
  let t = token;
  if (/^[\u0600-\u06FF]/.test(t)) {
    t = t.replace(
      /^(\u0648\u0627\u0644|\u0628\u0627\u0644|\u0643\u0627\u0644|\u0641\u0627\u0644|\u0627\u0644)(?=..)/,
      "",
    );
    t = t.replace(/(\u0627\u062a|\u0648\u0646|\u064a\u0646)$/, (m) => (t.length > 4 ? "" : m));
  } else if (t.length > 4) {
    t = t.replace(/(ies)$/, "y").replace(/(es|s)$/, "");
  }
  return t;
}

/** Synonym groups (normalized). Any term in a group matches the others. */
export const SYNONYMS: string[][] = [
  ["k8s", "kubernetes", "\u0643\u0648\u0628\u0631\u0646\u064a\u062a\u0633"],
  ["js", "javascript", "\u062c\u0627\u0641\u0627\u0633\u0643\u0631\u0628\u062a"],
  ["ts", "typescript", "\u062a\u0627\u064a\u0628\u0633\u0643\u0631\u0628\u062a"],
  [
    "db",
    "database",
    "\u0642\u0627\u0639\u062f\u0647 \u0628\u064a\u0627\u0646\u0627\u062a",
    "\u0642\u0648\u0627\u0639\u062f \u0628\u064a\u0627\u0646\u0627\u062a",
  ],
  [
    "ai",
    "ml",
    "\u0630\u0643\u0627\u0621 \u0627\u0635\u0637\u0646\u0627\u0639\u064a",
    "\u062a\u0639\u0644\u0645 \u0627\u0644\u064a",
  ],
  ["cloud", "\u0633\u062d\u0627\u0628\u0647", "\u0633\u062d\u0627\u0628\u064a"],
  ["security", "\u0627\u0645\u0646", "\u0627\u0645\u0627\u0646", "\u062d\u0645\u0627\u064a\u0647"],
  ["container", "\u062d\u0627\u0648\u064a\u0647", "docker"],
  ["api", "\u0648\u0627\u062c\u0647\u0647 \u0628\u0631\u0645\u062c\u064a\u0647"],
];

function expand(token: string): string[] {
  const out = new Set([token, stem(token)]);
  for (const g of SYNONYMS)
    if (g.some((w) => normalizeText(w) === token)) g.forEach((w) => out.add(normalizeText(w)));
  return [...out];
}

export interface SearchFilters {
  q: string;
  rings: RingId[];
  section: string;
  tag: string;
}

function fields(i: RadarItem) {
  return {
    name: normalizeText(i.name),
    tags: normalizeText(i.tags.join(" ")),
    body: normalizeText([i.description, i.rationale, i.badge ?? ""].join(" ")),
  };
}

/** Ranked search: name > tag > text. All tokens must match (AND). Empty query keeps order. */
export function searchItems(items: RadarItem[], f: Partial<SearchFilters>): RadarItem[] {
  const alternatives = normalizeText(f.q ?? "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 8)
    .map(expand);
  const scored: { i: RadarItem; s: number; idx: number }[] = [];
  items.forEach((i, idx) => {
    if (f.rings?.length && !f.rings.includes(i.ring)) return;
    if (f.section && f.section !== "all" && i.quadrant !== f.section) return;
    if (f.tag && !i.tags.some((t) => normalizeText(t) === normalizeText(f.tag!))) return;
    if (!alternatives.length) return void scored.push({ i, s: 0, idx });
    const fl = fields(i);
    let s = 0;
    for (const alts of alternatives) {
      const hit = (txt: string) => alts.some((a) => a && txt.includes(a));
      const best = hit(fl.name)
        ? 10 + (alts.some((a) => fl.name.startsWith(a)) ? 5 : 0)
        : hit(fl.tags)
          ? 6
          : hit(fl.body)
            ? 2
            : 0;
      if (!best) return;
      s += best;
    }
    scored.push({ i, s, idx });
  });
  return scored.sort((a, b) => b.s - a.s || a.idx - b.idx).map((x) => x.i);
}

/** Type-ahead: up to `limit` names/tags starting with or containing the prefix. */
export function suggest(items: RadarItem[], prefix: string, limit = 6): string[] {
  const p = normalizeText(prefix);
  if (p.length < 1) return [];
  const pool = new Map<string, number>();
  for (const i of items) {
    for (const label of [i.name, ...i.tags]) {
      const n = normalizeText(label);
      if (!n) continue;
      const rank = n.startsWith(p) ? 0 : n.includes(p) ? 1 : -1;
      if (rank >= 0 && !(pool.get(label) !== undefined && pool.get(label)! <= rank))
        pool.set(label, rank);
    }
  }
  return [...pool.entries()]
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([l]) => l);
}

/** Validates deep-link search params; unknown or malformed values are dropped. */
export function parseSearchParams(raw: Record<string, unknown>): SearchFilters & { page: number } {
  // Strip control characters from deep-link input before use.
  const str = (v: unknown, max: number) =>
    // eslint-disable-next-line no-control-regex
    typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, "").slice(0, max) : "";
  const rings = str(raw["rings"], 40)
    .split(",")
    .filter((r): r is RingId => (RINGS as string[]).includes(r));
  const section = str(raw["section"], 60);
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(raw["page"]) || 1)));
  return {
    q: str(raw["q"], 200),
    rings: [...new Set(rings)],
    section: /^[\w-]{1,60}$/.test(section) ? section : "all",
    tag: str(raw["tag"], 60),
    page,
  };
}

export function paginate<T>(
  rows: T[],
  page: number,
  size = 50,
): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages };
}

/** Spreadsheet-safe CSV cell: neutralises formulas (=,+,-,@,tab,CR) and quotes. */
export function csvCell(v: unknown): string {
  return safeCsvCell(v);
}

export const EXPORT_SCHEMA_VERSION = "1.0";
export const EXPORT_FIELDS = [
  "id",
  "name",
  "quadrant",
  "ring",
  "status",
  "tags",
  "description",
  "rationale",
  "license",
] as const;

/** Builds the public export record from already-sanitized public data only. */
export function toPublicRecord(d: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of EXPORT_FIELDS) {
    const v = d[k];
    out[k] =
      k === "tags"
        ? Array.isArray(v)
          ? v.filter((t) => typeof t === "string")
          : []
        : typeof v === "string"
          ? v
          : "";
  }
  return out;
}

export function publicCsv(records: Record<string, unknown>[]): string {
  const head = EXPORT_FIELDS.join(",");
  const rows = records.map((r) =>
    EXPORT_FIELDS.map((k) => csvCell(k === "tags" ? (r[k] as string[]).join("; ") : r[k])).join(
      ",",
    ),
  );
  return `\uFEFF# schema ${EXPORT_SCHEMA_VERSION}\n${head}\n${rows.join("\n")}\n`;
}

/** Only https (or same-site relative) links are allowed in shared/export output. */
export function isSafeUrl(u: string): boolean {
  if (u.startsWith("/") && !u.startsWith("//")) return true;
  try {
    const x = new URL(u);
    return x.protocol === "https:" && !x.username && !x.password;
  } catch {
    return false;
  }
}
