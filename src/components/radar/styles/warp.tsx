import { RING_COLOR_VAR, RINGS } from "@/lib/radar-types";
import { R_MAX, RING_OUTER } from "@/lib/radar-geometry";
import { PlainQuadrantLabel } from "./shared";
import { ringColor } from "./geometry";
import type { RadarStyleRenderer } from "./types";

/** Each ring is a dashed time track: Adopt slow clockwise … Hold faster counter-clockwise. */
const TRACKS = [
  { dur: 60, dir: 1, dash: "2 7" },
  { dur: 44, dir: -1, dash: "10 6 2 6" },
  { dur: 32, dir: 1, dash: "18 8" },
  { dur: 22, dir: -1, dash: "26 10 4 10" },
];

/** Warp Transformation: rotating tracks, chromatic rims, comet blips with tails to the centre. */
export const warpStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "uppercase tracking-[0.18em]",
  Defs: ({ uid }) => (
    <>
      <radialGradient id={`${uid}-warp-core`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.32" />
        <stop offset="35%" stopColor="var(--color-primary)" stopOpacity="0.08" />
        <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
      </radialGradient>
      {/* RGB split: red shifted one way, blue the other, original on top. */}
      <filter id={`${uid}-warp-chroma`} x="-10%" y="-10%" width="120%" height="120%">
        <feGaussianBlur in="SourceGraphic" stdDeviation="1.1" result="b" />
        <feColorMatrix
          in="b"
          type="matrix"
          values="1 0 0 0 0.25  0 0 0 0 0  0 0 0 0 0.1  0 0 0 0.9 0"
          result="r"
        />
        <feOffset in="r" dx="-1.8" dy="0.6" result="ro" />
        <feColorMatrix
          in="b"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0.2  0 0 1 0 0.35  0 0 0 0.9 0"
          result="bl"
        />
        <feOffset in="bl" dx="1.8" dy="-0.6" result="bo" />
        <feMerge>
          <feMergeNode in="ro" />
          <feMergeNode in="bo" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      {RINGS.map((ring) => (
        <linearGradient key={ring} id={`${uid}-tail-${ring}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0.85" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </linearGradient>
      ))}
    </>
  ),
  Background: ({ uid }) => (
    <>
      <circle r={R_MAX} fill="color-mix(in oklab, var(--color-foreground) 5%, transparent)" />
      <circle r={R_MAX} fill={`url(#${uid}-warp-core)`} />
      {[3, 2, 1, 0].map((i) => (
        <circle
          key={`band-${i}`}
          r={RING_OUTER[i]}
          fill="none"
          stroke="color-mix(in oklab, var(--color-foreground) 10%, transparent)"
          strokeWidth={0.6}
        />
      ))}
      <g filter={`url(#${uid}-warp-chroma)`} aria-hidden="true">
        {[3, 2, 1, 0].map((i) => {
          const t = TRACKS[i]!;
          return (
            <circle
              key={i}
              r={(RING_OUTER[i] ?? R_MAX) - 1}
              fill="none"
              stroke={ringColor(i)}
              strokeWidth={1.8}
              strokeDasharray={t.dash}
              strokeLinecap="round"
              className="warp-track radar-intro-ring"
              style={
                {
                  "--ring-i": i,
                  "--track-dur": `${t.dur}s`,
                  "--track-dir": t.dir > 0 ? "normal" : "reverse",
                } as React.CSSProperties
              }
            />
          );
        })}
      </g>
      <circle r={3} fill="var(--color-primary)" />
    </>
  ),
  Overlay: () => (
    <g
      aria-hidden="true"
      className="radar-animation pointer-events-none motion-reduce:hidden print:hidden"
    >
      {[0, 1, 2].map((k) => (
        <circle
          key={k}
          r={R_MAX}
          fill="none"
          stroke="var(--color-primary)"
          strokeWidth={1}
          className="warp-ripple"
          style={{ animationDelay: `${k * 1.6}s` }}
        />
      ))}
    </g>
  ),
  Blip: ({ uid, ring, r, active, angle }) => {
    // Tail points to the centre: the direction of adoption.
    const deg = (((angle ?? -Math.PI / 4) + Math.PI) * 180) / Math.PI;
    const len = r * 3.4;
    return (
      <g className="radar-blip">
        <g transform={`rotate(${deg.toFixed(1)})`}>
          <polygon
            className="warp-tail"
            points={`0,${-r * 0.7} ${len},0 0,${r * 0.7}`}
            fill={`url(#${uid}-tail-${ring})`}
          />
        </g>
        <circle r={r * 1.05} fill={RING_COLOR_VAR[ring]} />
        <circle r={r * 0.42} fill="color-mix(in oklab, white 85%, transparent)" />
        <circle
          r={r * 1.05}
          fill="none"
          stroke={
            active ? "var(--color-foreground)" : "color-mix(in oklab, white 50%, transparent)"
          }
          strokeWidth={active ? 1.6 : 0.6}
        />
      </g>
    );
  },
  QuadrantLabel: (p) => <PlainQuadrantLabel {...p} />,
};
