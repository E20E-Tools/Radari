import { RELATION_INFO, type Relation, type RelationType } from "./relations";
import { RINGS } from "./radar-types";
import type { RadarItem } from "./radar-types";

/** A drawn relationship: stored on `source`, pointing at `target`. */
export type MapEdge = Relation & { source: string };

/** A technology card on the grouped map (top-left corner, size). */
export type MapNode = RadarItem & { x: number; y: number; w: number; h: number };

/** One quadrant box holding its technology cards. */
export interface MapGroup {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GroupedMap {
  groups: MapGroup[];
  nodes: MapNode[];
  width: number;
  height: number;
}

/** Fixed drawing width; the SVG scales it to the screen. */
export const MAP_WIDTH = 1000;
/** Narrow (one-column) drawing width: close to a phone's width, so text stays readable. */
export const NARROW_MAP_WIDTH = 360;
const MARGIN = 16;
const PAD = 14;
const HEADER = 30;
const CARD_H = 36;
const GAP_X = 10;
const GAP_Y = 10;
const MIN_CARD_W = 128;

/**
 * Grouped layout: one box per quadrant (two per row, or one on narrow screens), cards inside
 * sorted by ring (Adopt first) then name, so the same technology always lands in the same place.
 */
export function layoutGroupedMap(
  items: readonly RadarItem[],
  quadrants: readonly { id: string; label: string }[],
  columns: 1 | 2 = 2,
): GroupedMap {
  const width = columns === 1 ? NARROW_MAP_WIDTH : MAP_WIDTH;
  const groupW = (width - MARGIN * (columns + 1)) / columns;
  const cols = Math.max(1, Math.floor((groupW - PAD * 2 + GAP_X) / (MIN_CARD_W + GAP_X)));
  const cardW = (groupW - PAD * 2 - GAP_X * (cols - 1)) / cols;
  const known = new Set(quadrants.map((q) => q.id));
  const order = [...quadrants];
  if (items.some((i) => !known.has(i.quadrant))) order.push({ id: "__other", label: "Other" });
  const members = order
    .map((q) => ({
      q,
      list: items
        .filter((i) => (q.id === "__other" ? !known.has(i.quadrant) : i.quadrant === q.id))
        .sort(
          (a, b) =>
            RINGS.indexOf(a.ring) - RINGS.indexOf(b.ring) ||
            (a.name ?? a.id).localeCompare(b.name ?? b.id),
        ),
    }))
    .filter((m) => m.list.length > 0);
  const groups: MapGroup[] = [];
  const nodes: MapNode[] = [];
  let y = MARGIN;
  for (let row = 0; row < members.length; row += columns) {
    const slice = members.slice(row, row + columns);
    const rows = Math.max(...slice.map((m) => Math.ceil(m.list.length / cols)));
    const h = HEADER + PAD + rows * CARD_H + (rows - 1) * GAP_Y + PAD;
    slice.forEach((m, c) => {
      const x = MARGIN + c * (groupW + MARGIN);
      groups.push({ id: m.q.id, label: m.q.label, x, y, w: groupW, h });
      m.list.forEach((item, i) =>
        nodes.push({
          ...item,
          x: x + PAD + (i % cols) * (cardW + GAP_X),
          y: y + HEADER + PAD + Math.floor(i / cols) * (CARD_H + GAP_Y),
          w: cardW,
          h: CARD_H,
        }),
      );
    });
    y += h + MARGIN;
  }
  return { groups, nodes, width, height: Math.max(y, 200) };
}

type Box = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };

/** Point on a card's border facing another point, with the outward direction there. */
function anchor(b: Box, toward: Pt): { p: Pt; n: Pt } {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (Math.abs(dx) * b.h >= Math.abs(dy) * b.w)
    return dx >= 0
      ? { p: { x: b.x + b.w, y: cy }, n: { x: 1, y: 0 } }
      : { p: { x: b.x, y: cy }, n: { x: -1, y: 0 } };
  return dy >= 0
    ? { p: { x: cx, y: b.y + b.h }, n: { x: 0, y: 1 } }
    : { p: { x: cx, y: b.y }, n: { x: 0, y: -1 } };
}

/**
 * Smooth curve between two cards, leaving and entering perpendicular to their borders.
 * `lane` separates several links between the same pair; the midpoint carries the label.
 */
export function edgePath(a: Box, b: Box, lane = 0): { d: string; mid: Pt } {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const s = anchor(a, cb);
  const t = anchor(b, ca);
  const dist = Math.hypot(t.p.x - s.p.x, t.p.y - s.p.y);
  const pull = Math.max(28, dist * 0.35);
  const off = lane * 14;
  const c1 = { x: s.p.x + s.n.x * pull + s.n.y * off, y: s.p.y + s.n.y * pull + s.n.x * off };
  const c2 = { x: t.p.x + t.n.x * pull + t.n.y * off, y: t.p.y + t.n.y * pull + t.n.x * off };
  const r = (v: number) => Math.round(v * 10) / 10;
  const mid = {
    x: r(0.125 * s.p.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * t.p.x),
    y: r(0.125 * s.p.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * t.p.y),
  };
  return {
    d: `M${r(s.p.x)},${r(s.p.y)} C${r(c1.x)},${r(c1.y)} ${r(c2.x)},${r(c2.y)} ${r(t.p.x)},${r(t.p.y)}`,
    mid,
  };
}

/** Lane per edge so links joining the same two cards never overlap. */
export function edgeLanes(edges: readonly MapEdge[]): number[] {
  const seen = new Map<string, number>();
  return edges.map((e) => {
    const key = [e.source, e.target].sort().join("\u0000");
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n === 0 ? 0 : n % 2 ? Math.ceil(n / 2) : -Math.ceil(n / 2);
  });
}

/** The technology plus everything directly linked to it (for hover highlighting). */
export function neighbourhood(id: string, edges: readonly MapEdge[]): Set<string> {
  const out = new Set([id]);
  for (const e of edges) {
    if (e.source === id) out.add(e.target);
    if (e.target === id) out.add(e.source);
  }
  return out;
}

/** One linked technology in the focus view, with the wording read from the focused one. */
export interface FocusLink {
  other: string;
  type: RelationType;
  label: string;
  note: string;
  /** The stored edge, so it can be removed from either side. */
  edge: MapEdge;
}

/**
 * Focus view: "uses" = chain types going out, "used by" = chain types coming in,
 * "related" = alternatives, integrations, conflicts and replacements in either direction.
 */
export function focusLinks(
  id: string,
  edges: readonly MapEdge[],
): { uses: FocusLink[]; usedBy: FocusLink[]; related: FocusLink[] } {
  const uses: FocusLink[] = [];
  const usedBy: FocusLink[] = [];
  const related: FocusLink[] = [];
  for (const e of edges) {
    if (e.source !== id && e.target !== id) continue;
    const out = e.source === id;
    const info = RELATION_INFO[e.type];
    const link = {
      other: out ? e.target : e.source,
      type: e.type,
      label: out ? info.word : info.inverse,
      note: e.note,
      edge: e,
    };
    if (info.chain) (out ? uses : usedBy).push(link);
    else related.push(link);
  }
  return { uses, usedBy, related };
}

/** Whether `to` is reachable from `from` along chain relations (depends on, built on, part of). */
function chainReaches(from: string, to: string, edges: readonly MapEdge[]): boolean {
  const next = new Map<string, string[]>();
  for (const e of edges)
    if (RELATION_INFO[e.type].chain) next.set(e.source, [...(next.get(e.source) ?? []), e.target]);
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === to) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(next.get(cur) ?? []));
  }
  return false;
}

/** Most relations one technology may store (enforced by the database too). */
export const MAX_RELATIONS = 50;

/**
 * Checks a new link before saving. Errors block saving; a warning (a dependency loop) is shown
 * but the editor may still save, because some loops are real and worth recording.
 */
export function checkNewRelation(
  source: string,
  target: string,
  type: RelationType,
  edges: readonly MapEdge[],
): { error?: string; warning?: string } {
  if (!source || !target) return { error: "Choose both technologies." };
  if (source === target) return { error: "A technology can't be linked to itself." };
  const symmetric = RELATION_INFO[type].symmetric;
  const exists = edges.some(
    (e) =>
      e.type === type &&
      ((e.source === source && e.target === target) ||
        (symmetric && e.source === target && e.target === source)),
  );
  if (exists) return { error: "This relationship already exists." };
  if (edges.filter((e) => e.source === source).length >= MAX_RELATIONS)
    return { error: `A technology can have at most ${MAX_RELATIONS} relationships.` };
  if (RELATION_INFO[type].chain && chainReaches(target, source, edges))
    return {
      warning:
        "This creates a loop: the second technology already depends on the first through other links.",
    };
  if (
    type !== "conflicts_with" &&
    edges.some(
      (e) =>
        e.type === "conflicts_with" &&
        ((e.source === source && e.target === target) ||
          (e.source === target && e.target === source)),
    )
  )
    return { warning: "These two are marked as conflicting with each other." };
  return {};
}

/** Sentence preview for a new link: "Argo CD depends on Docker". */
export function relationSentence(source: string, type: RelationType, target: string): string {
  return `${source} ${RELATION_INFO[type].phrase} ${target}`;
}
