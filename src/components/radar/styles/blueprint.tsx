import { RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, VB } from "@/lib/radar-geometry";
import { PlainQuadrantLabel, RingCircles } from "./shared";
import type { RadarStyleRenderer } from "./types";
import { RingShape } from "./RingShape";

/** Blueprint: fine grid, dashed rings, monospace labels, ring-coded shapes. */
export const blueprintStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "font-mono uppercase tracking-wider",
  Defs: ({ uid }) => (
    <>
      <pattern id={`${uid}-grid`} width="10" height="10" patternUnits="userSpaceOnUse">
        <path
          d="M10 0H0V10"
          fill="none"
          stroke="var(--color-primary)"
          strokeOpacity="0.12"
          strokeWidth="0.5"
        />
      </pattern>
      <pattern id={`${uid}-grid-major`} width="50" height="50" patternUnits="userSpaceOnUse">
        <rect width="50" height="50" fill={`url(#${uid}-grid)`} />
        <path
          d="M50 0H0V50"
          fill="none"
          stroke="var(--color-primary)"
          strokeOpacity="0.25"
          strokeWidth="0.7"
        />
      </pattern>
    </>
  ),
  Background: ({ uid }) => (
    <>
      <rect
        x={VB.x}
        y={VB.y}
        width={VB.w}
        height={VB.h}
        fill={`url(#${uid}-grid-major)`}
        aria-hidden="true"
      />
      <RingCircles
        fill={() => "transparent"}
        stroke="color-mix(in oklab, var(--color-foreground) 60%, transparent)"
        dash="6 4"
        width={0.9}
      />
      <g stroke="color-mix(in oklab, var(--color-foreground) 45%, transparent)" strokeWidth={0.6}>
        <line x1={-R_MAX - 6} y1={0} x2={R_MAX + 6} y2={0} />
        <line x1={0} y1={-R_MAX - 6} x2={0} y2={R_MAX + 6} />
      </g>
    </>
  ),
  Overlay: () => null,
  Blip: ({ ring, r, active }) => (
    <RingShape
      ring={ring}
      r={r}
      fill={RING_COLOR_VAR[ring]}
      stroke="var(--color-foreground)"
      strokeWidth={active ? 1.8 : 0.8}
      className="radar-blip"
    />
  ),
  QuadrantLabel: (p) => <PlainQuadrantLabel {...p} mono />,
};
