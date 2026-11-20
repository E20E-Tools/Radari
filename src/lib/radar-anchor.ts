/**
 * Where the home radar's centre is on screen, published by RadarStage so a
 * Signature background (e.g. the Warp star tunnel) can centre on the radar
 * instead of the viewport. Visual only; null when no stage is mounted.
 */
export interface RadarAnchor {
  x: number;
  y: number;
  r: number;
}

let anchor: RadarAnchor | null = null;
let introAt = -Infinity;

export function setRadarAnchor(a: RadarAnchor | null) {
  anchor = a;
}
export function getRadarAnchor(): RadarAnchor | null {
  return anchor;
}
/** Marks the moment the entrance started (performance.now clock). */
export function markRadarIntro(now = performance.now()) {
  introAt = now;
}
export function radarIntroAt(): number {
  return introAt;
}
