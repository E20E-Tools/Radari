import { RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, RING_OUTER } from "@/lib/radar-geometry";
import { Rotating } from "./shared";
import { fitLabel, labelRoom, labelStyle, wedge } from "./geometry";
import type { RadarStyleRenderer } from "./types";

const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);
/** Afterglow behind the beam: stacked slices fading away (a cheap conic gradient). */
const GLOW = [0.34, 0.22, 0.15, 0.1, 0.06, 0.035];

/** Mission Control: phosphor HUD rings, 5° ticks, strong sweep that lights each blip. */
export const missionStyle: RadarStyleRenderer = {
  echo: true,
  ringLabelClass: "font-mono uppercase tracking-wider",
  Defs: ({ uid }) => (
    <>
      <filter id={`${uid}-hud-glow`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="1.6" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <radialGradient id={`${uid}-hud-vignette`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="70%" stopColor="var(--color-background)" stopOpacity="0" />
        <stop offset="100%" stopColor="var(--color-background)" stopOpacity="0.32" />
      </radialGradient>
      <pattern id={`${uid}-hud-scan`} width="4" height="3" patternUnits="userSpaceOnUse">
        <rect width="4" height="1" fill="var(--color-foreground)" opacity="0.07" />
      </pattern>
      <clipPath id={`${uid}-hud-clip`}>
        <circle r={R_MAX} />
      </clipPath>
    </>
  ),
  Background: ({ uid }) => (
    <>
      <circle r={R_MAX} fill="color-mix(in oklab, var(--color-primary) 6%, transparent)" />
      {/* Faint alert tint marks the Hold band (red is reserved for Hold). */}
      <circle
        r={(R_MAX + (RING_OUTER[2] ?? 182)) / 2}
        fill="none"
        stroke="color-mix(in oklab, var(--ring-hold) 7%, transparent)"
        strokeWidth={R_MAX - (RING_OUTER[2] ?? 182)}
      />
      {[3, 2, 1, 0].map((i) => (
        <circle
          key={i}
          r={RING_OUTER[i]}
          fill="none"
          stroke="color-mix(in oklab, var(--color-primary) 62%, transparent)"
          strokeWidth={i === 3 ? 1.4 : 0.9}
          className="radar-intro-ring"
          style={{ "--ring-i": i } as React.CSSProperties}
        />
      ))}
      <g filter={`url(#${uid}-hud-glow)`} aria-hidden="true">
        {TICKS.map((d) => {
          const a = (d * Math.PI) / 180;
          const long = d % 30 === 0;
          const mid = d % 15 === 0;
          const r1 = R_MAX - (long ? 12 : mid ? 8 : 5);
          return (
            <line
              key={d}
              x1={Math.cos(a) * r1}
              y1={Math.sin(a) * r1}
              x2={Math.cos(a) * R_MAX}
              y2={Math.sin(a) * R_MAX}
              stroke={long ? "var(--ring-assess)" : "var(--color-primary)"}
              strokeWidth={long ? 1.3 : 0.7}
              opacity={long ? 0.95 : 0.6}
            />
          );
        })}
      </g>
      <g stroke="var(--color-primary)" strokeOpacity={0.4} strokeWidth={0.6} strokeDasharray="1 3">
        <line x1={-R_MAX} y1={0} x2={R_MAX} y2={0} />
        <line x1={0} y1={-R_MAX} x2={0} y2={R_MAX} />
      </g>
      <circle r={5} fill="none" stroke="var(--color-primary)" strokeWidth={1} />
    </>
  ),
  Overlay: ({ uid }) => (
    <>
      <Rotating className="radar-main-sweep">
        {GLOW.map((o, k) => (
          <path
            key={k}
            d={wedge(10, R_MAX)}
            transform={`rotate(${-k * 10})`}
            fill="var(--color-primary)"
            opacity={o}
          />
        ))}
        <line
          x1={0}
          y1={0}
          x2={R_MAX}
          y2={0}
          stroke="var(--color-primary)"
          strokeWidth={2.4}
          filter={`url(#${uid}-hud-glow)`}
        />
      </Rotating>
      <g
        aria-hidden="true"
        className="pointer-events-none print:hidden"
        clipPath={`url(#${uid}-hud-clip)`}
      >
        <rect
          x={-R_MAX}
          y={-R_MAX}
          width={R_MAX * 2}
          height={R_MAX * 2}
          fill={`url(#${uid}-hud-scan)`}
        />
        <circle r={R_MAX} fill={`url(#${uid}-hud-vignette)`} />
      </g>
    </>
  ),
  Blip: ({ ring, r, active, echoBegin }) => (
    <g className="radar-blip">
      <circle
        r={r}
        fill={`color-mix(in oklab, ${RING_COLOR_VAR[ring]} 80%, var(--color-background))`}
        stroke={RING_COLOR_VAR[ring]}
        strokeWidth={active ? 2 : 1.2}
      />
      {/* Dims after the sweep passes; hidden (fully bright) when motion is off or reduced. */}
      {!active && echoBegin && (
        <circle
          r={r + 1}
          fill="var(--color-background)"
          opacity={0}
          className="radar-animation pointer-events-none motion-reduce:hidden print:hidden"
          aria-hidden="true"
        >
          <animate
            attributeName="opacity"
            values="0;0;0.5;0.5"
            keyTimes="0;0.06;0.45;1"
            begin={echoBegin}
            dur="8s"
            repeatCount="indefinite"
          />
        </circle>
      )}
    </g>
  ),
  QuadrantLabel: ({ x, y, anchor, label, active, k = 1 }) => {
    const shown = fitLabel(label, labelRoom(x, anchor), 6.7 * k);
    return (
      <text
        x={x}
        y={y}
        textAnchor={anchor}
        paintOrder="stroke"
        stroke="var(--color-background)"
        strokeWidth={3}
        strokeLinejoin="round"
        className={`font-mono text-[11px] font-semibold uppercase ${active ? "underline" : ""}`}
        style={labelStyle(11, k, active)}
        fill="var(--color-foreground)"
      >
        {shown !== label && <title>{label}</title>}
        {shown}
      </text>
    );
  },
};
