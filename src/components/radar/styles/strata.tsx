import { RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart } from "@/lib/radar-geometry";
import { Rotating } from "./shared";
import { PlainQuadrantLabel } from "./shared";
import { ringColor, wedge } from "./geometry";
import type { RadarStyleRenderer } from "./types";

/** Pointy-top hexagon vertex k (0 = top, clockwise). */
function hv(k: number, s: number): [number, number] {
  const a = ((-90 + k * 60) * Math.PI) / 180;
  return [Math.cos(a) * s, Math.sin(a) * s];
}
const pts = (list: [number, number][]) =>
  list.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");

/** Isometric cube: top face lighter, side faces in the ring colour. */
function cube({ ring, s, active }: { ring: RingId; s: number; active: boolean }) {
  const c = RING_COLOR_VAR[ring];
  const o: [number, number] = [0, 0];
  return (
    <g className="radar-blip">
      <polygon
        points={pts([o, hv(5, s), hv(0, s), hv(1, s)])}
        fill={`color-mix(in oklab, ${c} 55%, white)`}
      />
      <polygon points={pts([o, hv(5, s), hv(4, s), hv(3, s)])} fill={c} />
      <polygon
        points={pts([o, hv(1, s), hv(2, s), hv(3, s)])}
        fill={`color-mix(in oklab, ${c} 68%, black)`}
      />
      <polygon
        points={pts([0, 1, 2, 3, 4, 5].map((k) => hv(k, s)))}
        fill="none"
        stroke={
          active
            ? "var(--color-foreground)"
            : `color-mix(in oklab, ${c} 60%, var(--color-foreground))`
        }
        strokeWidth={active ? 1.6 : 0.9}
        strokeLinejoin="round"
      />
    </g>
  );
}

/** Architecture Strata: layered glass bands, load-bearing beams, extruded cube blips. */
export const strataStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "uppercase tracking-[0.14em]",
  Defs: ({ uid }) => (
    <>
      <radialGradient id={`${uid}-strata-base`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.14" />
        <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.04" />
      </radialGradient>
      <linearGradient id={`${uid}-strata-sheen`} x1="0" y1="1" x2="1" y2="0">
        <stop offset="0%" stopColor="var(--color-foreground)" stopOpacity="0" />
        <stop offset="100%" stopColor="var(--color-foreground)" stopOpacity="0.09" />
      </linearGradient>
      <filter id={`${uid}-strata-beam`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="2.2" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </>
  ),
  Background: ({ uid, categories }) => {
    const n = Math.max(1, categories.length);
    return (
      <>
        <circle r={R_MAX} fill={`url(#${uid}-strata-base)`} />
        {[3, 2, 1, 0].map((i) => {
          const r = RING_OUTER[i] ?? R_MAX;
          return (
            <g key={i}>
              {/* Glass band in the ring colour. */}
              <circle
                r={r}
                fill={`color-mix(in oklab, ${ringColor(i)} ${8 + (3 - i) * 2}%, transparent)`}
              />
              {/* Outer rim + inner edge highlight give each band a layered depth. */}
              <circle
                r={r}
                fill="none"
                stroke={`color-mix(in oklab, ${ringColor(i)} 70%, transparent)`}
                strokeWidth={1.4}
                className="radar-intro-ring"
                style={{ "--ring-i": i } as React.CSSProperties}
              />
              <circle
                r={r - 3}
                fill="none"
                stroke="color-mix(in oklab, var(--color-foreground) 22%, transparent)"
                strokeWidth={0.6}
              />
            </g>
          );
        })}
        {/* Load-bearing beams along the quadrant dividers (glow only on this decorative group). */}
        <g filter={`url(#${uid}-strata-beam)`} aria-hidden="true">
          {categories.map((c, i) => {
            const a = (sectorStart(i, n) * Math.PI) / 180;
            return (
              <line
                key={c.id}
                x1={Math.cos(a) * 8}
                y1={Math.sin(a) * 8}
                x2={Math.cos(a) * R_MAX}
                y2={Math.sin(a) * R_MAX}
                stroke="var(--color-primary)"
                strokeWidth={2.4}
                strokeOpacity={0.75}
                strokeLinecap="round"
              />
            );
          })}
        </g>
        <polygon
          points={pts([0, 1, 2, 3, 4, 5].map((k) => hv(k, 9)))}
          fill="color-mix(in oklab, var(--color-primary) 35%, transparent)"
          stroke="var(--color-primary)"
          strokeWidth={1}
        />
      </>
    );
  },
  Overlay: ({ uid }) => (
    <Rotating dur="16s" className="radar-main-sweep">
      <path d={wedge(60)} fill={`url(#${uid}-strata-sheen)`} />
    </Rotating>
  ),
  Blip: ({ ring, r, active }) => cube({ ring, s: r * 1.22, active }),
  QuadrantLabel: (p) => <PlainQuadrantLabel {...p} />,
};
