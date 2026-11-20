import type { CSSProperties } from "react";
import { RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart } from "@/lib/radar-geometry";
import { fitLabel, labelRoom, wedge } from "./geometry";
import { Rotating } from "./shared";
import type { QuadrantLabelProps, RadarStyleRenderer } from "./types";

/** Traffic per ring-road: inner roads are busier (shorter gaps) and faster. */
const TRAFFIC = [
  { gap: 6, dur: 24 },
  { gap: 9, dur: 38 },
  { gap: 13, dur: 56 },
  { gap: 18, dur: 80 },
];

const pt = (deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r];
};

function sectorPath(i: number, n: number) {
  if (n === 1)
    return `M${R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${-R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${R_MAX},0 Z`;
  const a0 = sectorStart(i, n);
  const [x0, y0] = pt(a0, R_MAX);
  const [x1, y1] = pt(a0 + 360 / n, R_MAX);
  return `M0,0 L${x0},${y0} A${R_MAX},${R_MAX} 0 ${360 / n > 180 ? 1 : 0} 1 ${x1},${y1} Z`;
}

function DistrictLabel({ x, y, anchor, label, active }: QuadrantLabelProps) {
  const shown = fitLabel(label, labelRoom(x, anchor), 7.2);
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      paintOrder="stroke"
      stroke="var(--color-background)"
      strokeWidth={3}
      strokeLinejoin="round"
      letterSpacing={"0.06em"}
      className={`text-[11px] font-semibold ${active ? "underline" : ""}`}
      style={active ? { textUnderlineOffset: 4 } : undefined}
      fill="var(--color-foreground)"
    >
      {shown !== label && <title>{label}</title>}
      {shown}
    </text>
  );
}

/** Digital Twin City: district plates, glowing ring-roads with traffic, building blips. */
export const cityStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "sig-track",
  Defs: ({ uid }) => (
    <>
      <radialGradient
        id={`${uid}-city-search`}
        gradientUnits="userSpaceOnUse"
        cx="0"
        cy="0"
        r={R_MAX}
      >
        <stop offset="0%" stopColor="var(--city-lane)" stopOpacity="0.28" />
        <stop offset="100%" stopColor="var(--city-lane)" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${uid}-city-plaza`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--city-window)" stopOpacity="0.55" />
        <stop offset="100%" stopColor="var(--city-window)" stopOpacity="0" />
      </radialGradient>
    </>
  ),
  Background: ({ uid, categories }) => {
    const n = Math.max(1, categories.length);
    return (
      <>
        <circle r={R_MAX} fill="var(--city-ground)" />
        {/* District ground plates: a city-block grid in each district's colour. */}
        <g className="city-blocks" aria-hidden="true">
          {categories.map((c, i) => {
            const col = `var(--dq-${(i % 4) + 1}, var(--color-primary))`;
            const mid = sectorStart(i, n) + 180 / n;
            return (
              <g key={c.id}>
                <pattern
                  id={`${uid}-city-blk-${i}`}
                  width={15}
                  height={15}
                  patternUnits="userSpaceOnUse"
                  patternTransform={`rotate(${(mid + 45).toFixed(1)})`}
                >
                  <rect
                    x={1.6}
                    y={1.6}
                    width={11.8}
                    height={11.8}
                    rx={1.6}
                    fill={col}
                    fillOpacity={0.14}
                    stroke={col}
                    strokeOpacity={0.45}
                    strokeWidth={0.5}
                  />
                </pattern>
                <path
                  d={sectorPath(i, n)}
                  fill={`url(#${uid}-city-blk-${i})`}
                  style={{ opacity: "var(--city-blocks-alpha, 0.55)" }}
                />
              </g>
            );
          })}
        </g>
        {/* Avenues along the district boundaries. */}
        <g aria-hidden="true">
          {categories.map((c, i) => {
            const [x, y] = pt(sectorStart(i, n), R_MAX);
            const [x0, y0] = pt(sectorStart(i, n), 10);
            return (
              <g key={c.id}>
                <line x1={x0} y1={y0} x2={x} y2={y} stroke="var(--city-road)" strokeWidth={5} />
                <line
                  x1={x0}
                  y1={y0}
                  x2={x}
                  y2={y}
                  stroke="var(--city-lane)"
                  strokeOpacity={0.55}
                  strokeWidth={0.6}
                  strokeDasharray="4 4"
                />
              </g>
            );
          })}
        </g>
        {/* Ring-roads: asphalt, soft glow and a bright centre lane. */}
        {[3, 2, 1, 0].map((i) => {
          const r = RING_OUTER[i] ?? R_MAX;
          return (
            <g key={i}>
              <circle r={r} fill="none" stroke="var(--city-road)" strokeWidth={6} />
              <circle
                r={r}
                fill="none"
                stroke="var(--city-lane)"
                strokeOpacity={0.18}
                strokeWidth={4}
              />
              <circle
                r={r}
                fill="none"
                stroke="var(--city-lane)"
                strokeWidth={1}
                className="radar-intro-ring"
                style={{ "--ring-i": i } as CSSProperties}
              />
            </g>
          );
        })}
        <circle r={16} fill={`url(#${uid}-city-plaza)`} />
        <circle r={5} fill="none" stroke="var(--city-lane)" strokeWidth={1} />
      </>
    );
  },
  Overlay: ({ uid }) => (
    <>
      {/* Searchlight: the radar sweep as a soft beam over the city. */}
      <Rotating dur="8s" className="city-search">
        <path d={wedge(16)} fill={`url(#${uid}-city-search)`} />
      </Rotating>
      {/* Light-trail traffic on every ring-road, in both directions. */}
      <g
        aria-hidden="true"
        className="radar-animation pointer-events-none motion-reduce:hidden print:hidden"
      >
        {[0, 1, 2, 3].map((i) => {
          const r = RING_OUTER[i] ?? R_MAX;
          const t = TRAFFIC[i]!;
          return (
            <g key={i}>
              <circle
                r={r - 1.4}
                fill="none"
                stroke="var(--city-window)"
                strokeWidth={1.3}
                strokeLinecap="round"
                strokeDasharray={`2.4 ${t.gap}`}
                className="city-traffic"
                style={{ "--traffic-dur": `${t.dur}s` } as CSSProperties}
              />
              <circle
                r={r + 1.4}
                fill="none"
                stroke="var(--city-tail)"
                strokeWidth={1.1}
                strokeLinecap="round"
                strokeDasharray={`2 ${t.gap * 1.3}`}
                className="city-traffic city-traffic-rev"
                style={{ "--traffic-dur": `${t.dur * 1.2}s` } as CSSProperties}
              />
            </g>
          );
        })}
      </g>
    </>
  ),
  Blip: ({ ring, r, active, kinds }) => {
    const c = RING_COLOR_VAR[ring];
    const s = r * 1.02;
    const isNew = kinds?.includes("new") ?? false;
    const out = kinds?.includes("moved-out") ?? false;
    const up = kinds?.includes("moved-in") ?? false;
    return (
      <g className="radar-blip city-bldg">
        {/* Soft model shadow. */}
        <rect
          x={-s + 1.3}
          y={-s + 2.2}
          width={s * 2}
          height={s * 2}
          rx={s * 0.34}
          fill="var(--city-shadow)"
        />
        <rect
          x={-s}
          y={-s}
          width={s * 2}
          height={s * 2}
          rx={s * 0.34}
          fill={c}
          stroke={
            active
              ? "var(--color-foreground)"
              : `color-mix(in oklab, ${c} 55%, var(--color-foreground))`
          }
          strokeWidth={active ? 1.6 : 0.7}
        />
        {/* Roof light: brighter when moving in, dimmed when moving out. */}
        <circle
          cx={s * 0.6}
          cy={-s * 0.6}
          r={active || up ? 2 : 1.45}
          fill="var(--city-window)"
          stroke="var(--city-road)"
          strokeWidth={0.4}
          opacity={out ? 0.4 : 1}
          className={out ? "city-roof-dim" : up ? "city-roof-up" : undefined}
        />
        {isNew && (
          <>
            {/* Under construction: scaffold outline and a blinking crane light. */}
            <rect
              x={-s - 2.6}
              y={-s - 2.6}
              width={s * 2 + 5.2}
              height={s * 2 + 5.2}
              rx={s * 0.4}
              fill="none"
              stroke="var(--city-window)"
              strokeWidth={0.8}
              strokeDasharray="2 1.6"
            />
            <circle
              cx={-s - 2.6}
              cy={-s - 2.6}
              r={1.5}
              fill="var(--city-crane)"
              className="city-crane"
            />
          </>
        )}
      </g>
    );
  },
  QuadrantLabel: (p) => <DistrictLabel {...p} />,
};
