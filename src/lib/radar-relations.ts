import {
  RELATION_INFO,
  RELATION_TYPES,
  normalizeRelations,
  type RelationRow,
  type RelationType,
} from "./relations";
import type { UiText } from "./i18n";

/** A recorded relationship between two technologies (source → target). */
export interface RadarLink {
  source: string;
  target: string;
  type: RelationType;
}

/** One relationship as seen from a hovered technology. */
export interface HoverLink extends RadarLink {
  /** The other technology on the line. */
  other: string;
  /** "out" = the hovered technology is the source; "in" = it is the target. */
  direction: "out" | "in";
  /** Index among links joining the same two technologies (keeps parallel lines apart). */
  lane: number;
}

/** Short wording for the line label, read from the hovered technology's point of view. */
export const RELATION_LABEL: Record<RelationType, { out: UiText; in: UiText }> = Object.fromEntries(
  RELATION_TYPES.map((t) => [t, { out: RELATION_INFO[t].word, in: RELATION_INFO[t].inverse }]),
) as Record<RelationType, { out: UiText; in: UiText }>;

/** Dash pattern per relation type, matching the dependency map legend. */
export const RELATION_DASH: Record<RelationType, string | undefined> = Object.fromEntries(
  RELATION_TYPES.map((t) => [t, RELATION_INFO[t].dash]),
) as Record<RelationType, string | undefined>;

/** Flatten stored relationship rows into unique links; self links are ignored. */
export function radarLinks(rows: readonly RelationRow[]): RadarLink[] {
  const seen = new Set<string>();
  const out: RadarLink[] = [];
  for (const row of rows)
    for (const r of normalizeRelations(row.dependencies, row.relations)) {
      if (r.target === row.item_id) continue;
      const key = `${row.item_id}\u0000${r.target}\u0000${r.type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ source: row.item_id, target: r.target, type: r.type });
    }
  return out;
}

/** Validate rows from the public relationship read; anything malformed is dropped. */
export function publicRadarLinks(
  rows: readonly { source?: unknown; target?: unknown; type?: unknown }[],
): RadarLink[] {
  const seen = new Set<string>();
  const out: RadarLink[] = [];
  for (const r of rows) {
    if (typeof r.source !== "string" || typeof r.target !== "string") continue;
    if (!RELATION_TYPES.includes(r.type as RelationType) || r.source === r.target) continue;
    const key = `${r.source}\u0000${r.target}\u0000${String(r.type)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: r.source, target: r.target, type: r.type as RelationType });
  }
  return out;
}

/** Links touching `id` whose other end is currently shown on the radar. */
export function linksFor(
  links: readonly RadarLink[],
  id: string,
  present: ReadonlySet<string>,
): HoverLink[] {
  const lanes = new Map<string, number>();
  const out: HoverLink[] = [];
  for (const l of links) {
    const direction = l.source === id ? "out" : l.target === id ? "in" : null;
    if (!direction) continue;
    const other = direction === "out" ? l.target : l.source;
    if (other === id || !present.has(other)) continue;
    const lane = lanes.get(other) ?? 0;
    lanes.set(other, lane + 1);
    out.push({ ...l, other, direction, lane });
  }
  return out;
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Gentle curve from `a` to `b` that bows toward the radar centre, trimmed by
 * `trim` at both ends so the arrow head sits outside the technology dot.
 * Extra lanes between the same pair bow further so lines never overlap.
 */
export function relationPath(a: Pt, b: Pt, lane = 0, trim = 11): { d: string; mid: Pt } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  // Perpendicular, oriented toward the centre so curves stay inside the radar.
  let px = -dy / len;
  let py = dx / len;
  if (px * -mx + py * -my < 0) {
    px = -px;
    py = -py;
  }
  const bow = len * (0.18 + lane * 0.14);
  const c = { x: mx + px * bow, y: my + py * bow };
  const towards = (from: Pt, to: Pt, dist: number): Pt => {
    const l = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const k = Math.min(dist, l / 2) / l;
    return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
  };
  const s = towards(a, c, trim);
  const e = towards(b, c, trim);
  const f = (n: number) => Math.round(n * 10) / 10;
  return {
    d: `M${f(s.x)},${f(s.y)} Q${f(c.x)},${f(c.y)} ${f(e.x)},${f(e.y)}`,
    mid: { x: 0.25 * s.x + 0.5 * c.x + 0.25 * e.x, y: 0.25 * s.y + 0.5 * c.y + 0.25 * e.y },
  };
}
