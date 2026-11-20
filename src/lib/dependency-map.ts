import { RINGS } from "./radar-types";
import type { RadarItem } from "./radar-types";
import type { Relation } from "./relations";

export type MapEdge = Relation & { source: string };
export type MapNode = RadarItem & { x: number; y: number; angle: number };

/** Map center inside the 900-wide view box. */
export const DEPENDENCY_CENTER = { x: 450, y: 280 } as const;

/** Orbit radius grows with the technology count so dots and labels never collide. */
export function dependencyOrbitRadius(count: number) {
  return Math.max(180, (Math.max(1, count) * 46) / (2 * Math.PI));
}

/**
 * Single-orbit placement: every technology sits on one circle, grouped by ring so
 * colours cluster like the reference arc diagram. Links can never pull a technology
 * off the orbit, and the result is independent of input order.
 */
export function layoutDependencyMap(items: RadarItem[], _edges: MapEdge[]): MapNode[] {
  const ordered = items
    .slice()
    .sort((a, b) => RINGS.indexOf(a.ring) - RINGS.indexOf(b.ring) || a.id.localeCompare(b.id));
  const radius = dependencyOrbitRadius(ordered.length);
  return ordered.map((item, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(1, ordered.length);
    return {
      ...item,
      angle,
      x: DEPENDENCY_CENTER.x + Math.cos(angle) * radius,
      y: DEPENDENCY_CENTER.y + Math.sin(angle) * radius,
    };
  });
}

/** Fit the orbit plus its outside labels into the viewport. */
export function fitDependencyMap(nodes: MapNode[], height = 560) {
  if (!nodes.length) return { x: 0, y: 0, k: 1 };
  const radius = dependencyOrbitRadius(nodes.length) + 150;
  const k = Math.min(1.5, 860 / (radius * 2), (height - 40) / (radius * 2));
  return {
    k,
    x: DEPENDENCY_CENTER.x - DEPENDENCY_CENTER.x * k,
    y: height / 2 - DEPENDENCY_CENTER.y * k,
  };
}

/** Label sits just outside the orbit, anchored away from the circle. */
export function nodeLabelAnchor(node: MapNode, fontSize: number) {
  const dx = node.x - DEPENDENCY_CENTER.x;
  const dy = node.y - DEPENDENCY_CENTER.y;
  const r = Math.hypot(dx, dy) || 1;
  return {
    x: node.x + (dx / r) * 16,
    y: node.y + (dy / r) * 16 + fontSize * 0.35,
    anchor: dx >= 0 ? ("start" as const) : ("end" as const),
  };
}

/**
 * Arc layout: each relationship is a smooth curve that sweeps toward the center —
 * longer chords bow deeper, like the reference diagram. Reciprocal and multiple
 * relationships between the same pair get perpendicular offsets so they stay distinct,
 * and relationship labels are placed where they collide with the fewest technology
 * labels.
 */
export function dependencyEdgeLayout(nodes: MapNode[], edges: MapEdge[], fontSize: number) {
  const map = new Map(nodes.map((node) => [node.id, node]));
  const occupied = nodes.map((node) => {
    const label = nodeLabelAnchor(node, fontSize);
    return { x: label.x, y: label.y, w: 150, h: fontSize * 1.6 };
  });
  const orbit = dependencyOrbitRadius(nodes.length);
  return edges.flatMap((edge) => {
    const a = map.get(edge.source),
      b = map.get(edge.target);
    if (!a || !b) return [];
    const points = edgeEndpoints(a, b);
    if (!points) return [];
    const siblings = edges.filter(
      (other) =>
        [edge.source, edge.target].includes(other.source) &&
        [edge.source, edge.target].includes(other.target),
    );
    const index = siblings.indexOf(edge);
    const direction = edge.source.localeCompare(edge.target) < 0 ? 1 : -1;
    const offset = (index - (siblings.length - 1) / 2) * 26 * direction;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = -(b.y - a.y) / distance,
      ny = (b.x - a.x) / distance;
    const mx = (points.x1 + points.x2) / 2,
      my = (points.y1 + points.y2) / 2;
    const pull = Math.min(0.92, 0.35 + (0.65 * distance) / (orbit * 2));
    const cx = mx + (DEPENDENCY_CENTER.x - mx) * pull + nx * offset;
    const cy = my + (DEPENDENCY_CENTER.y - my) * pull + ny * offset;
    const text = edge.type.replaceAll("_", " ");
    const w = text.length * fontSize * 0.6,
      h = fontSize * 1.5;
    let label = { x: cx, y: cy - fontSize, w, h };
    let best = Infinity;
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      for (const shift of [-1, 1, -2, 2, -3, 3]) {
        const candidate = {
          x:
            (1 - t) ** 2 * points.x1 +
            2 * (1 - t) * t * cx +
            t * t * points.x2 +
            nx * shift * fontSize * 1.6,
          y:
            (1 - t) ** 2 * points.y1 +
            2 * (1 - t) * t * cy +
            t * t * points.y2 +
            ny * shift * fontSize * 1.6,
          w,
          h,
        };
        const collisions = occupied.filter(
          (box) =>
            Math.abs(candidate.x - box.x) < (w + box.w) / 2 &&
            Math.abs(candidate.y - box.y) < (h + box.h) / 2,
        ).length;
        if (collisions < best) {
          best = collisions;
          label = candidate;
        }
        if (!best) break;
      }
      if (!best) break;
    }
    occupied.push(label);
    return [
      {
        ...edge,
        ...points,
        path: `M ${points.x1} ${points.y1} Q ${cx} ${cy} ${points.x2} ${points.y2}`,
        label,
      },
    ];
  });
}

/** Arrow endpoint stays outside the selected target's circle. */
export function edgeEndpoints(source: { x: number; y: number }, target: { x: number; y: number }) {
  const dx = target.x - source.x,
    dy = target.y - source.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 36) return null;
  return {
    x1: source.x + (dx * 17) / distance,
    y1: source.y + (dy * 17) / distance,
    x2: target.x - (dx * 18) / distance,
    y2: target.y - (dy * 18) / distance,
  };
}
