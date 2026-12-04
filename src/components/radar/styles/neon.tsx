import { RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX } from "@/lib/radar-geometry";
import { RingCircles, Rotating } from "./shared";
import { fitLabel, labelRoom, labelStyle, wedge } from "./geometry";
import type { RadarStyleRenderer } from "./types";

const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);

function hexagon(r: number) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`;
  }).join(" ");
}

/** Neon HUD: glowing ring strokes, degree ticks, crosshair, hexagon blips. */
export const neonStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "font-mono uppercase tracking-wider",
  Defs: ({ uid }) => (
    <>
      <filter id={`${uid}-glow`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="1.8" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <linearGradient id={`${uid}-sweep`} x1="0" y1="1" x2="1" y2="0">
        <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0" />
        <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.22" />
      </linearGradient>
    </>
  ),
  Background: ({ uid }) => (
    <>
      <circle r={R_MAX} fill="color-mix(in oklab, var(--color-foreground) 7%, transparent)" />
      <RingCircles
        fill={() => "transparent"}
        stroke="color-mix(in oklab, var(--color-primary) 80%, transparent)"
        width={1.1}
        className="radar-ring-line radar-neon-ring"
      />
      <g filter={`url(#${uid}-glow)`} aria-hidden="true">
        {TICKS.map((d) => {
          const a = (d * Math.PI) / 180;
          const long = d % 30 === 0;
          const r2 = R_MAX + (long ? 10 : 5);
          return (
            <line
              key={d}
              x1={Math.cos(a) * R_MAX}
              y1={Math.sin(a) * R_MAX}
              x2={Math.cos(a) * r2}
              y2={Math.sin(a) * r2}
              stroke="var(--color-primary)"
              strokeWidth={long ? 1.2 : 0.6}
              opacity={long ? 0.9 : 0.6}
            />
          );
        })}
      </g>
      <g stroke="var(--color-primary)" strokeOpacity={0.45} strokeWidth={0.6} strokeDasharray="2 4">
        <line x1={-R_MAX} y1={0} x2={R_MAX} y2={0} />
        <line x1={0} y1={-R_MAX} x2={0} y2={R_MAX} />
      </g>
      <circle r={4} fill="none" stroke="var(--color-primary)" strokeWidth={1} />
    </>
  ),
  Overlay: ({ uid }) => (
    <Rotating className="radar-main-sweep">
      <path d={wedge(45)} fill={`url(#${uid}-sweep)`} />
      <line
        x1={0}
        y1={0}
        x2={R_MAX}
        y2={0}
        stroke="var(--color-primary)"
        strokeWidth={2}
        filter={`url(#${uid}-glow)`}
      />
    </Rotating>
  ),
  Blip: ({ uid, ring, r, active }) => (
    <polygon
      points={hexagon(r * 1.18)}
      fill={`color-mix(in oklab, ${RING_COLOR_VAR[ring]} 85%, var(--color-background))`}
      stroke={RING_COLOR_VAR[ring]}
      strokeWidth={active ? 2 : 1.2}
      filter={`url(#${uid}-glow)`}
      className="radar-blip"
    />
  ),
  QuadrantLabel: ({ x, y, anchor, label, active, k = 1 }) => {
    // Keep the bracketed label inside the radar at every width; full name stays in <title>.
    const shown = fitLabel(label, labelRoom(x, anchor) - 10 * k, 6.7 * k);
    const w = (shown.length * 6.7 + 10) * k;
    const x0 = anchor === "start" ? x - 5 * k : anchor === "end" ? x - w + 5 * k : x - w / 2;
    const y0 = y - 13 * k;
    const h = 18 * k;
    const c = 5;
    const d = `M${x0},${y0 + c} V${y0} H${x0 + c} M${x0 + w - c},${y0} H${x0 + w} V${y0 + c} M${x0 + w},${y0 + h - c} V${y0 + h} H${x0 + w - c} M${x0 + c},${y0 + h} H${x0} V${y0 + h - c}`;
    return (
      <g>
        <path d={d} fill="none" stroke="var(--color-primary)" strokeWidth={active ? 1.6 : 1} />
        <text
          x={x}
          y={y}
          textAnchor={anchor}
          className="font-mono text-[11px] font-semibold"
          style={labelStyle(11, k, false)}
          fill="var(--color-foreground)"
        >
          {shown !== label && <title>{label}</title>}
          {shown}
        </text>
      </g>
    );
  },
};
