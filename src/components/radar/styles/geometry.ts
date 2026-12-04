import { RINGS, RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import { R_MAX, VB, type PlottedBlip } from "@/lib/radar-geometry";

const MAX_LINKS = 240;

/** Pure geometry and label helpers shared by the radar style renderers. */
/** Wedge of `deg` degrees ending on the positive x-axis. */
export function wedge(deg: number, r = R_MAX) {
  const a = (-deg * Math.PI) / 180;
  return `M0,0 L${r * Math.cos(a)},${r * Math.sin(a)} A${r},${r} 0 0 1 ${r},0 Z`;
}

/** Space (viewBox units) between a label anchor and the radar's visible edge. */
export function labelRoom(x: number, anchor: "start" | "middle" | "end"): number {
  const left = VB.x + 6;
  const right = VB.x + VB.w - 6;
  if (anchor === "start") return right - x;
  if (anchor === "end") return x - left;
  return 2 * Math.min(right - x, x - left);
}

/** Shortens a label with an ellipsis so it fits `room` units at `charW` per character. */
export function fitLabel(label: string, room: number, charW: number): string {
  const max = Math.max(4, Math.floor(room / charW));
  if (label.length <= max) return label;
  return `${label.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Inline style for a radar label of `px` units. `k` (from radarTextScale) enlarges the text on
 * narrow radars so it stays at least 11px on screen; at k = 1 only the active underline offset is
 * set, so large radars keep their exact markup.
 */
export function labelStyle(px: number, k: number, active: boolean) {
  if (k <= 1) return active ? { textUnderlineOffset: 4 } : undefined;
  return {
    fontSize: `${Math.round(px * k * 10) / 10}px`,
    ...(active && { textUnderlineOffset: 4 }),
  };
}

/**
 * Splits a long label over at most two lines (at a word break) so section names stay whole;
 * shortens with an ellipsis only when a line still does not fit.
 */
export function wrapLabel(label: string, room: number, charW: number): string[] {
  const max = Math.max(4, Math.floor(room / charW));
  if (label.length <= max) return [label];
  const words = label.split(/\s+/);
  let best: [string, string] | null = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    if (
      a.length <= max &&
      (!best || Math.abs(a.length - b.length) < Math.abs(best[0].length - best[1].length))
    )
      best = [a, b];
  }
  if (!best) return [fitLabel(label, room, charW)];
  return [best[0], fitLabel(best[1], room, charW)];
}

export const ringColor = (i: number) => RING_COLOR_VAR[RINGS[i] ?? "adopt"];

/** Deterministic pseudo-random sequence for star fields. */
export function seeded(n: number, seed = 7) {
  let s = seed;
  return Array.from({ length: n }, () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  });
}

/** Ring-coded shapes so colour is never the only cue. */
export const RING_SHAPE: Record<RingId, "circle" | "diamond" | "triangle" | "square"> = {
  adopt: "circle",
  trial: "diamond",
  assess: "triangle",
  hold: "square",
};

/** Links each blip to its two nearest neighbours in the same quadrant (deduplicated, capped). */
export function constellationLinks(blips: PlottedBlip[]): [PlottedBlip, PlottedBlip][] {
  const byQ = new Map<string, PlottedBlip[]>();
  for (const b of blips) byQ.set(b.item.quadrant, [...(byQ.get(b.item.quadrant) ?? []), b]);
  const seen = new Set<string>();
  const out: [PlottedBlip, PlottedBlip][] = [];
  for (const list of byQ.values()) {
    for (const b of list) {
      const near = list
        .filter((o) => o !== b)
        .map((o) => ({ o, d: Math.hypot(o.x - b.x, o.y - b.y) }))
        .sort((p, q) => p.d - q.d)
        .slice(0, 2);
      for (const { o } of near) {
        const key = [b.item.id, o.item.id].sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        out.push([b, o]);
        if (out.length >= MAX_LINKS) return out;
      }
    }
  }
  return out;
}
