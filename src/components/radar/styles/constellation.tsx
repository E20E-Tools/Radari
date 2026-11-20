import { RING_COLOR_VAR } from "@/lib/radar-types";
import { VB } from "@/lib/radar-geometry";
import { PlainQuadrantLabel, RingCircles } from "./shared";
import { seeded } from "./geometry";
import type { RadarStyleRenderer } from "./types";
import { Links } from "./ConstellationLinks";

const STARS = (() => {
  const r = seeded(210, 11);
  return Array.from({ length: 70 }, (_, i) => ({
    x: VB.x + (r[i * 3] ?? 0) * VB.w,
    y: VB.y + (r[i * 3 + 1] ?? 0) * VB.h,
    s: 0.4 + (r[i * 3 + 2] ?? 0) * 0.8,
  }));
})();

/** Neural Constellation: star field, dotted orbits, linked glowing nodes. */
export const constellationStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "uppercase tracking-widest",
  Defs: ({ uid }) => (
    <filter id={`${uid}-glow`} x="-80%" y="-80%" width="260%" height="260%">
      <feGaussianBlur stdDeviation="2.2" />
    </filter>
  ),
  Background: () => (
    <>
      <g aria-hidden="true">
        {STARS.map((s, i) => (
          <circle
            key={i}
            cx={s.x}
            cy={s.y}
            r={s.s}
            fill="var(--color-foreground)"
            opacity={0.18 + s.s * 0.3}
          />
        ))}
      </g>
      <RingCircles
        fill={() => "transparent"}
        stroke="color-mix(in oklab, var(--color-foreground) 45%, transparent)"
        dash="0.1 5"
        width={1.6}
      />
    </>
  ),
  Overlay: (p) => <Links {...p} />,
  Blip: ({ uid, ring, r, active }) => (
    <>
      <circle r={r + 3} fill={RING_COLOR_VAR[ring]} opacity={0.45} filter={`url(#${uid}-glow)`} />
      <circle
        r={r}
        fill={RING_COLOR_VAR[ring]}
        stroke="var(--color-background)"
        strokeWidth={active ? 2 : 0.8}
        className="radar-blip"
      />
    </>
  ),
  QuadrantLabel: (p) => <PlainQuadrantLabel {...p} />,
};
