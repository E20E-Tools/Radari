import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { RING_OUTER, R_MAX } from "@/lib/radar-geometry";
import { RingCircles, Rotating } from "./shared";
import { fitLabel, labelStyle, ringColor } from "./geometry";
import type { RadarStyleRenderer } from "./types";

const LABEL_R = R_MAX + 9;

/** Glass Orbit: frosted bands, thin orbit lines, orb blips, curved quadrant names. */
export const glassStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "tracking-wide",
  Defs: ({ uid }) => (
    <>
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-orb-${ring}`} cx="0.35" cy="0.3" r="0.75">
          <stop offset="0%" stopColor={`color-mix(in oklab, ${RING_COLOR_VAR[ring]} 30%, white)`} />
          <stop offset="45%" stopColor={RING_COLOR_VAR[ring]} />
          <stop
            offset="100%"
            stopColor={`color-mix(in oklab, ${RING_COLOR_VAR[ring]} 70%, black)`}
          />
        </radialGradient>
      ))}
      <filter id={`${uid}-shadow`} x="-50%" y="-50%" width="200%" height="200%">
        <feDropShadow dx="0" dy="1.2" stdDeviation="1.2" floodOpacity="0.35" />
      </filter>
      <linearGradient id={`${uid}-shimmer`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0" />
        <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.7" />
      </linearGradient>
    </>
  ),
  Background: () => (
    <>
      <RingCircles
        fill={(i) =>
          `color-mix(in oklab, ${ringColor(i)} ${5 + (3 - i) * 2}%, color-mix(in oklab, var(--color-card) 55%, transparent))`
        }
        stroke="color-mix(in oklab, var(--color-foreground) 18%, transparent)"
        width={0.6}
      />
      {RING_OUTER.map((r) => (
        <circle
          key={r}
          r={r - 2}
          fill="none"
          stroke="color-mix(in oklab, var(--color-card) 70%, transparent)"
          strokeWidth={1.5}
        />
      ))}
    </>
  ),
  Overlay: ({ uid }) => (
    <Rotating dur="24s">
      <path
        d={`M${R_MAX - 1},0 A${R_MAX - 1},${R_MAX - 1} 0 0 0 ${Math.cos(-1) * (R_MAX - 1)},${Math.sin(-1) * (R_MAX - 1)}`}
        fill="none"
        stroke={`url(#${uid}-shimmer)`}
        strokeWidth={3}
        strokeLinecap="round"
      />
    </Rotating>
  ),
  Blip: ({ uid, ring, r, active }) => (
    <circle
      r={r * 1.1}
      fill={`url(#${uid}-orb-${ring})`}
      filter={`url(#${uid}-shadow)`}
      stroke={active ? "var(--color-foreground)" : "none"}
      strokeWidth={active ? 1.5 : 0}
      className="radar-blip"
    />
  ),
  QuadrantLabel: ({ uid, index, angle, label, active, k = 1 }) => {
    const span = 0.6;
    const bottom = Math.sin(angle) > 0.1;
    const a0 = bottom ? angle + span : angle - span;
    const a1 = bottom ? angle - span : angle + span;
    const r = bottom ? LABEL_R + 8 : LABEL_R;
    const id = `${uid}-qarc-${index}`;
    const shown = fitLabel(label, r * span * 2, 6.8 * k);
    const d = `M${Math.cos(a0) * r},${Math.sin(a0) * r} A${r},${r} 0 0 ${bottom ? 0 : 1} ${Math.cos(a1) * r},${Math.sin(a1) * r}`;
    return (
      <g>
        <path id={id} d={d} fill="none" />
        <text
          className={`text-[11px] font-semibold tracking-wide ${active ? "underline" : ""}`}
          style={labelStyle(11, k, false)}
          fill="var(--color-foreground)"
        >
          {shown !== label && <title>{label}</title>}
          <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
            {shown}
          </textPath>
        </text>
      </g>
    );
  },
};
