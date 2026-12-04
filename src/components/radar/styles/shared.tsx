import { RING_OUTER } from "@/lib/radar-geometry";
import type { QuadrantLabelProps } from "./types";
import { labelRoom, labelStyle, wrapLabel } from "./geometry";

export function PlainQuadrantLabel({
  x,
  y,
  anchor,
  label,
  active,
  mono,
  k = 1,
}: QuadrantLabelProps & { mono?: boolean }) {
  const lines = wrapLabel(label, labelRoom(x, anchor), (mono ? 6.7 : 6.2) * k);
  // Two lines grow away from the radar: upward for labels above the centre, downward below it.
  const LINE = 13 * k;
  const startY = lines.length > 1 && y < 0 ? y - LINE : y;
  return (
    <text
      x={x}
      y={startY}
      textAnchor={anchor}
      className={`text-[11px] font-semibold ${mono ? "font-mono" : ""} ${active ? "underline" : ""}`}
      style={labelStyle(11, k, active)}
      fill="var(--color-foreground)"
    >
      {lines.join(" ") !== label && <title>{label}</title>}
      {lines.map((line, i) => (
        <tspan key={i} x={x} dy={i === 0 ? 0 : LINE}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

export function RingCircles({
  fill,
  stroke = "var(--color-border)",
  dash,
  width = 1,
  className = "radar-ring-line",
}: {
  fill: (i: number) => string;
  stroke?: string;
  dash?: string;
  width?: number;
  className?: string;
}) {
  return (
    <>
      {[3, 2, 1, 0].map((i) => (
        <circle
          key={i}
          r={RING_OUTER[i]}
          fill={fill(i)}
          stroke={stroke}
          strokeWidth={width}
          strokeDasharray={dash}
          strokeLinecap="round"
          className={`${className} radar-intro-ring`}
          style={{ "--ring-i": i } as React.CSSProperties}
        />
      ))}
    </>
  );
}

/** Rotating group via SMIL so all styles share the 8s sweep clock. */
export function Rotating({
  dur = "8s",
  children,
  className = "",
}: {
  dur?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <g
      aria-hidden="true"
      className={`radar-animation pointer-events-none motion-reduce:hidden print:hidden ${className}`}
    >
      {children}
      <animateTransform
        attributeName="transform"
        type="rotate"
        from="0 0 0"
        to="360 0 0"
        dur={dur}
        repeatCount="indefinite"
      />
    </g>
  );
}
