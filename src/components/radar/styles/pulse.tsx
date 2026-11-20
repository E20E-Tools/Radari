import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX } from "@/lib/radar-geometry";
import { PlainQuadrantLabel, RingCircles, Rotating } from "./shared";
import { ringColor, wedge } from "./geometry";
import type { RadarStyleRenderer } from "./types";

/** Pulse (default): soft ring gradients, one sweep with a fading trail, blip echoes. */
export const pulseStyle: RadarStyleRenderer = {
  echo: true,
  ringLabelClass: "uppercase tracking-widest",
  Defs: ({ uid }) => (
    <>
      <radialGradient id={`${uid}-sweep`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.35" />
        <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
      </radialGradient>
      {RINGS.map((ring, i) => (
        <radialGradient key={ring} id={`${uid}-ring-${i}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="55%" stopColor={RING_COLOR_VAR[ring]} stopOpacity={0.04 + (3 - i) * 0.03} />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity={0.1 + (3 - i) * 0.05} />
        </radialGradient>
      ))}
    </>
  ),
  Background: ({ uid }) => (
    <>
      <RingCircles
        fill={(i) => `color-mix(in oklab, ${ringColor(i)} ${6 + (3 - i) * 3}%, transparent)`}
      />
      <RingCircles fill={(i) => `url(#${uid}-ring-${i})`} stroke="none" className="" />
    </>
  ),
  Overlay: ({ uid }) => (
    <Rotating className="radar-main-sweep">
      <path d={wedge(60)} fill={`url(#${uid}-sweep)`} opacity={0.6} />
      <path d={wedge(22)} fill={`url(#${uid}-sweep)`} />
      <line
        x1={0}
        y1={0}
        x2={R_MAX}
        y2={0}
        stroke="var(--color-primary)"
        strokeWidth={1.5}
        opacity={0.6}
      />
    </Rotating>
  ),
  Blip: ({ ring, r, active }) => (
    <circle
      r={r}
      fill={RING_COLOR_VAR[ring]}
      className="radar-blip"
      stroke="var(--color-background)"
      strokeWidth={active ? 2 : 1}
    />
  ),
  QuadrantLabel: (p) => <PlainQuadrantLabel {...p} />,
};
