import type { CSSProperties, ReactNode } from "react";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, RING_OUTER } from "@/lib/radar-geometry";
import { PlainQuadrantLabel, Rotating } from "./shared";
import type { RadarStyleRenderer } from "./types";
import { DIMENSIONS, TICKS, TRAIL_SLICES, slice } from "./tobe-geometry";
import { Gem, Realised } from "./tobe-parts";

/** As-Is → To-Be: blueprint drafting re-rendered in colour wherever the sweep passes. */
export const tobeStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "font-mono sig-track",
  sectorLineOpacity: 0.6,
  Defs: ({ uid }) => (
    <>
      <linearGradient
        id={`${uid}-tobe-grad`}
        gradientUnits="userSpaceOnUse"
        x1={-R_MAX}
        y1={-R_MAX}
        x2={R_MAX}
        y2={R_MAX}
      >
        <stop offset="0%" stopColor="var(--tobe-a)" />
        <stop offset="50%" stopColor="var(--tobe-b)" />
        <stop offset="100%" stopColor="var(--tobe-c)" />
      </linearGradient>
      <pattern id={`${uid}-tobe-grid`} width={12} height={12} patternUnits="userSpaceOnUse">
        <path
          d="M12,0 H0 V12"
          fill="none"
          stroke="var(--tobe-ink)"
          strokeOpacity={0.12}
          strokeWidth={0.4}
        />
      </pattern>
      <marker
        id={`${uid}-tobe-arrow`}
        viewBox="0 0 8 8"
        refX={7.5}
        refY={4}
        markerWidth={5}
        markerHeight={5}
        orient="auto-start-reverse"
      >
        <path d="M0,1 L8,4 L0,7 Z" fill="var(--tobe-ink)" />
      </marker>
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-tobe-halo-${ring}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0.65" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </radialGradient>
      ))}
      {/* Rotating trail mask: full colour at the sweep edge fading to blueprint ~120° behind. */}
      <mask
        id={`${uid}-tobe-mask`}
        maskUnits="userSpaceOnUse"
        x={-R_MAX - 10}
        y={-R_MAX - 10}
        width={R_MAX * 2 + 20}
        height={R_MAX * 2 + 20}
      >
        <g>
          {Array.from({ length: TRAIL_SLICES }, (_, k) => (
            <path
              key={k}
              d={slice(-(k + 1) * 5 - 0.3, -k * 5, R_MAX + 8)}
              fill="white"
              fillOpacity={Math.pow(1 - k / TRAIL_SLICES, 1.35)}
            />
          ))}
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="0 0 0"
            to="360 0 0"
            dur="8s"
            repeatCount="indefinite"
          />
        </g>
      </mask>
    </>
  ),
  Background: ({ uid }) => (
    <>
      <circle r={R_MAX} fill="var(--tobe-paper)" />
      <circle r={R_MAX} fill={`url(#${uid}-tobe-grid)`} />
      {/* Dashed construction circles midway through each ring. */}
      <g
        fill="none"
        stroke="var(--tobe-ink)"
        strokeOpacity={0.32}
        strokeWidth={0.5}
        className="tobe-construct"
      >
        {DIMENSIONS.map((d, i) => (
          <circle key={i} r={d.mid} strokeDasharray="7 4 1.5 4" />
        ))}
      </g>
      {/* Drafted ring lines (plotted during the entrance). */}
      {[3, 2, 1, 0].map((i) => (
        <circle
          key={i}
          r={RING_OUTER[i]}
          fill="none"
          stroke="var(--tobe-ink)"
          strokeOpacity={0.85}
          strokeWidth={0.9}
          className="radar-intro-ring"
          style={{ "--ring-i": i } as CSSProperties}
        />
      ))}
      <path
        d={TICKS}
        stroke="var(--tobe-ink)"
        strokeOpacity={0.6}
        strokeWidth={0.6}
        className="tobe-construct"
      />
      <g stroke="var(--tobe-ink)" strokeWidth={0.6} fill="none" className="tobe-construct">
        <path d="M-14,0 H14 M0,-14 V14" strokeOpacity={0.7} />
        <circle r={4} strokeOpacity={0.7} />
        {DIMENSIONS.map((d, i) => (
          <g key={i} strokeOpacity={0.75}>
            <path d={`M-6,${-d.outer} H6`} />
            <path
              d={`M0,${-(d.first ? d.inner + 6 : d.inner)} V${-(d.mid - 9)}`}
              markerStart={d.first ? undefined : `url(#${uid}-tobe-arrow)`}
            />
            <path d={`M0,${-(d.mid + 9)} V${-d.outer}`} markerEnd={`url(#${uid}-tobe-arrow)`} />
          </g>
        ))}
      </g>
    </>
  ),
  Overlay: ({ uid, categories }) => (
    <>
      <g
        mask={`url(#${uid}-tobe-mask)`}
        aria-hidden="true"
        className="tobe-live radar-animation pointer-events-none motion-reduce:hidden print:hidden"
      >
        <Realised uid={uid} categories={categories} />
      </g>
      {/* Motion off / reduced: a calm, partly realised radar instead of the moving sweep. */}
      <g
        aria-hidden="true"
        className="tobe-colour-static pointer-events-none print:hidden"
        opacity={0.45}
      >
        <Realised uid={uid} categories={categories} />
      </g>
      {/* Transformation front. */}
      <Rotating dur="8s" className="tobe-front">
        <line
          x1={0}
          y1={0}
          x2={R_MAX + 6}
          y2={0}
          stroke={`url(#${uid}-tobe-grad)`}
          strokeWidth={2}
        />
        <line x1={0} y1={0} x2={R_MAX + 6} y2={0} stroke="var(--tobe-ink)" strokeWidth={0.6} />
      </Rotating>
      {/* Entrance: one dramatic clockwise pass that paints the whole radar in colour. */}
      <circle
        r={R_MAX / 2}
        fill="none"
        stroke={`url(#${uid}-tobe-grad)`}
        strokeWidth={R_MAX}
        pathLength={1}
        transform="rotate(-90)"
        opacity={0}
        className="tobe-intro-pie pointer-events-none print:hidden"
        aria-hidden="true"
      />
    </>
  ),
  Blip: ({ uid, ring, r, active, angle, echoBegin }) => {
    const c = RING_COLOR_VAR[ring];
    const side = Math.cos(angle ?? 0) >= 0 ? 1 : -1;
    // Entrance: each blip turns to a gem as the first pass reaches it (clockwise from the top).
    const fromTop = ((((angle ?? 0) * 180) / Math.PI + 90 + 360) % 360) / 360;
    const gem: ReactNode = <Gem uid={uid} ring={ring} r={r} />;
    return (
      <g className="radar-blip tobe-blip">
        {/* As-Is: hollow drafted circle with crosshair ticks outside the number. */}
        <circle
          r={r}
          fill="var(--tobe-paper-solid)"
          stroke={`color-mix(in oklab, ${c} 50%, var(--tobe-ink))`}
          strokeWidth={1}
          pathLength={1}
          className="tobe-asis"
        />
        <path
          d={`M${-r * 1.65},0 H${-r * 1.12} M${r * 1.12},0 H${r * 1.65} M0,${-r * 1.65} V${-r * 1.12} M0,${r * 1.12} V${r * 1.65}`}
          stroke="var(--tobe-ink)"
          strokeWidth={0.6}
          strokeOpacity={0.75}
        />
        {active ? (
          <>
            {gem}
            {/* Drafting leader line to the label. */}
            <path
              d={`M${side * r * 0.78},${r * 0.78} L${side * 10.5},6.5 H${side * 40}`}
              fill="none"
              stroke="var(--tobe-b)"
              strokeWidth={0.9}
              className="tobe-leader"
            />
          </>
        ) : (
          <>
            {echoBegin && (
              <g
                opacity={0}
                className="radar-animation pointer-events-none motion-reduce:hidden print:hidden"
                aria-hidden="true"
              >
                {gem}
                <animate
                  attributeName="opacity"
                  values="1;1;0;0"
                  keyTimes="0;0.03;0.34;1"
                  begin={echoBegin}
                  dur="8s"
                  repeatCount="indefinite"
                />
              </g>
            )}
            <g className="tobe-gem-static" aria-hidden="true">
              {gem}
            </g>
            <g
              className="tobe-gem-intro pointer-events-none"
              opacity={0}
              style={{ "--tobe-d": `${Math.round(1250 + fromTop * 900)}ms` } as CSSProperties}
              aria-hidden="true"
            >
              {gem}
            </g>
          </>
        )}
      </g>
    );
  },
  QuadrantLabel: (p) => <PlainQuadrantLabel {...p} mono />,
};
