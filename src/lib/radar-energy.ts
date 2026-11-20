/**
 * Pure helpers for Fusion Reactor energy arcs (visual only). Randomness is
 * injected so tests stay deterministic.
 */
export type Rand = () => number;
type Pt = { x: number; y: number };
type ArcBlip = { x: number; y: number; item: { id: string; quadrant: string; ring: string } };

/** Jagged lightning path from a to b: `steps` segments with perpendicular jitter. */
export function jaggedPath(a: Pt, b: Pt, rand: Rand, steps = 8, amp = 0.09): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const pts = [`M${a.x.toFixed(1)},${a.y.toFixed(1)}`];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const j = (rand() * 2 - 1) * len * amp * Math.sin(Math.PI * t);
    pts.push(`L${(a.x + dx * t + nx * j).toFixed(1)},${(a.y + dy * t + ny * j).toFixed(1)}`);
  }
  pts.push(`L${b.x.toFixed(1)},${b.y.toFixed(1)}`);
  return pts.join(" ");
}

/**
 * Picks an arc: sometimes core → an Adopt blip, otherwise a blip and its
 * nearest neighbour in the same quadrant (within `maxDist`). Null if none.
 */
export function pickArc(blips: readonly ArcBlip[], rand: Rand, maxDist = 80): [Pt, Pt] | null {
  if (!blips.length) return null;
  const adopt = blips.filter((b) => b.item.ring === "adopt");
  if (adopt.length && rand() < 0.35) {
    const b = adopt[Math.floor(rand() * adopt.length)]!;
    return [{ x: 0, y: 0 }, b];
  }
  const a = blips[Math.floor(rand() * blips.length)]!;
  let best: ArcBlip | null = null;
  let bestD = maxDist;
  for (const b of blips) {
    if (b === a || b.item.quadrant !== a.item.quadrant) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > 0 && d < bestD) {
      best = b;
      bestD = d;
    }
  }
  return best ? [a, best] : null;
}

/** Fusion "core output": share of technologies in Adopt + Trial (whole percent). */
export function coreOutput(blips: readonly { item: { ring: string } }[]): number {
  if (!blips.length) return 0;
  const hot = blips.filter((b) => b.item.ring === "adopt" || b.item.ring === "trial").length;
  return Math.round((hot / blips.length) * 100);
}
