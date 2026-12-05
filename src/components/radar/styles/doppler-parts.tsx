import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart } from "@/lib/radar-geometry";
import {
  contourPath,
  densityGrid,
  heatColor,
  stormCell,
  type DensityGrid,
} from "@/lib/radar-doppler";
import { fitLabel, labelRoom, labelStyle } from "./geometry";
import type { BlipShapeProps, QuadrantLabelProps, StyleLayerProps } from "./types";
const REVEAL_SLICES = 36;
const GLOW_SLICES = 24;
const f = (n: number) => n.toFixed(2);

/** Wedge from angle a0 to a1 (degrees, SVG clockwise) out to radius r. */
function slice(a0: number, a1: number, r: number) {
  const p = (a: number) =>
    `${f(Math.cos((a * Math.PI) / 180) * r)},${f(Math.sin((a * Math.PI) / 180) * r)}`;
  return `M0,0 L${p(a0)} A${r},${r} 0 0 1 ${p(a1)} Z`;
}

/** Heatmap pixels: doppler colours with alpha rising with concentration. */
function heatImage(g: DensityGrid): string | null {
  if (typeof document === "undefined" || g.max <= 0) return null;
  const c = document.createElement("canvas");
  c.width = g.size;
  c.height = g.size;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(g.size, g.size);
  for (let k = 0; k < g.data.length; k++) {
    const t = g.data[k]! / g.max;
    if (t < 0.07) continue;
    const [r, gg, b] = heatColor(t);
    img.data[k * 4] = r;
    img.data[k * 4 + 1] = gg;
    img.data[k * 4 + 2] = b;
    img.data[k * 4 + 3] = Math.round(Math.min(1, (t - 0.07) / 0.45) * 220);
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

export function DopplerDefs({ uid }: { uid: string }) {
  return (
    <>
      <radialGradient id={`${uid}-dp-scope`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--dp-scope-in)" />
        <stop offset="100%" stopColor="var(--dp-scope-out)" />
      </radialGradient>
      <clipPath id={`${uid}-dp-clip`}>
        <circle r={R_MAX} />
      </clipPath>
      {/* Radar returns: bright just behind the sweep, decaying around the dial. */}
      <mask
        id={`${uid}-dp-reveal`}
        maskUnits="userSpaceOnUse"
        x={-R_MAX - 10}
        y={-R_MAX - 10}
        width={R_MAX * 2 + 20}
        height={R_MAX * 2 + 20}
      >
        <g>
          {Array.from({ length: REVEAL_SLICES }, (_, k) => (
            <path
              key={k}
              d={slice(-(k + 1) * 10 - 0.4, -k * 10, R_MAX + 8)}
              fill="white"
              fillOpacity={f(0.16 + 0.84 * Math.pow(1 - k / REVEAL_SLICES, 2.4))}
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
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-dp-bloom-${ring}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0.75" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </radialGradient>
      ))}
    </>
  );
}

const TICKS = (() => {
  const d: string[] = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const a = ((deg - 90) * Math.PI) / 180;
    const len = deg % 10 === 0 ? 6 : 3;
    d.push(
      `M${f(Math.cos(a) * R_MAX)},${f(Math.sin(a) * R_MAX)} L${f(Math.cos(a) * (R_MAX + len))},${f(Math.sin(a) * (R_MAX + len))}`,
    );
  }
  return d.join("");
})();

export function DopplerBackground({ uid, categories }: StyleLayerProps) {
  const n = Math.max(1, categories.length);
  // Degree numbers every 10°, except where they would collide with a quadrant name.
  const labelBearings = categories.map((_, i) => (sectorStart(i, n) + 180 / n + 90 + 360) % 360);
  const numbers = Array.from({ length: 36 }, (_, k) => k * 10).filter((deg) =>
    labelBearings.every((b) => Math.min(Math.abs(deg - b), 360 - Math.abs(deg - b)) > 14),
  );
  return (
    <>
      <circle r={R_MAX} fill={`url(#${uid}-dp-scope)`} />
      <g fill="none" stroke="var(--dp-grid)" strokeWidth={0.5} strokeOpacity={0.5}>
        <path d={`M0,${-R_MAX} V${R_MAX} M${-R_MAX},0 H${R_MAX}`} strokeDasharray="2 4" />
        {RINGS.map((_, i) => {
          const inner = i === 0 ? 0 : (RING_OUTER[i - 1] ?? 0);
          const mid = (inner + (RING_OUTER[i] ?? R_MAX)) / 2;
          return <circle key={i} r={mid} strokeDasharray="1 5" />;
        })}
      </g>
      {[3, 2, 1, 0].map((i) => (
        <g key={i} className="radar-intro-ring" style={{ "--ring-i": i } as CSSProperties}>
          <circle r={RING_OUTER[i]} fill="none" stroke="var(--dp-grid)" strokeWidth={1.1} />
          {/* Entrance: each range ring pings outward once. */}
          <circle
            r={RING_OUTER[i]}
            fill="none"
            stroke="var(--dp-phosphor)"
            strokeWidth={2}
            opacity={0}
            className="dp-ping print:hidden"
          />
        </g>
      ))}
      <path d={TICKS} stroke="var(--dp-grid)" strokeWidth={0.8} />
      <g className="dp-azimuth" fill="var(--color-foreground)" fillOpacity={0.6}>
        {numbers.map((deg) => {
          const a = ((deg - 90) * Math.PI) / 180;
          return (
            <text
              key={deg}
              x={f(Math.cos(a) * (R_MAX + 14))}
              y={f(Math.sin(a) * (R_MAX + 14) + 2.4)}
              textAnchor="middle"
              direction="ltr"
            >
              {String(deg).padStart(3, "0")}
            </text>
          );
        })}
      </g>
    </>
  );
}

/** Density heatmap revealed by the sweep, contour outlines and the phosphor sweep. */
export function DopplerOverlay({ uid, blips, kinds, hoverId }: StyleLayerProps) {
  const hover = hoverId ? blips.find((b) => b.item.id === hoverId) : undefined;
  const cell = hover ? stormCell(blips, hover.item.id) : null;
  const grid = useMemo(() => densityGrid(blips, kinds, 120), [blips, kinds]);
  const contours = useMemo(
    () => contourPath(densityGrid(blips, kinds, 64), [0.3, 0.55, 0.8]),
    [blips, kinds],
  );
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => setHref(heatImage(grid)), [grid]);
  const E = grid.extent;
  const image = href ? (
    <image href={href} x={-E} y={-E} width={E * 2} height={E * 2} preserveAspectRatio="none" />
  ) : null;
  return (
    <g aria-hidden="true" className="pointer-events-none">
      <g clipPath={`url(#${uid}-dp-clip)`} className="dp-heat">
        <g
          mask={`url(#${uid}-dp-reveal)`}
          className="dp-heat-live radar-animation motion-reduce:hidden print:hidden"
        >
          {image}
        </g>
        {/* Motion off / reduced / print: the whole map, calm. */}
        <g className="dp-heat-static">{image}</g>
        <path
          d={contours}
          fill="none"
          stroke="var(--dp-contour)"
          strokeWidth={0.8}
          strokeLinecap="round"
          className="dp-contours"
        />
      </g>
      {/* Hover: storm-cell outline and crosshair reticle (under blips and labels). */}
      {hover && (
        <g key={hover.item.id} className="dp-hover" fill="none" stroke="var(--dp-phosphor)">
          {cell && cell.ids.length > 1 && (
            <circle
              cx={cell.cx}
              cy={cell.cy}
              r={cell.r}
              strokeWidth={1.1}
              strokeDasharray="5 3"
              className="dp-cell"
            />
          )}
          <circle cx={hover.x} cy={hover.y} r={15} strokeWidth={1} />
          <path
            d={`M${hover.x - 26},${hover.y} H${hover.x - 16} M${hover.x + 16},${hover.y} H${hover.x + 26} M${hover.x},${hover.y - 26} V${hover.y - 16} M${hover.x},${hover.y + 16} V${hover.y + 26}`}
            strokeWidth={1.2}
          />
        </g>
      )}
      <g className="dp-sweep radar-animation motion-reduce:hidden print:hidden">
        <g>
          {Array.from({ length: GLOW_SLICES }, (_, k) => (
            <path
              key={k}
              d={slice(-(k + 1) * 4 - 0.3, -k * 4, R_MAX)}
              fill="var(--dp-phosphor)"
              fillOpacity={f(0.26 * Math.pow(1 - k / GLOW_SLICES, 2))}
            />
          ))}
          <line x1={0} y1={0} x2={R_MAX} y2={0} stroke="var(--dp-phosphor)" strokeWidth={1.4} />
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="0 0 0"
            to="360 0 0"
            dur="8s"
            repeatCount="indefinite"
          />
        </g>
      </g>
    </g>
  );
}

export function DopplerBlip({ uid, ring, r, active, echoBegin }: BlipShapeProps) {
  const c = RING_COLOR_VAR[ring];
  const s = r * 0.95;
  return (
    <g className="radar-blip dp-return">
      <circle r={r * (active ? 2.8 : 2)} fill={`url(#${uid}-dp-bloom-${ring})`} opacity={0.6} />
      {echoBegin && (
        <circle
          r={r * 2.8}
          fill={`url(#${uid}-dp-bloom-${ring})`}
          opacity={0}
          className="radar-animation motion-reduce:hidden print:hidden"
        >
          <animate
            attributeName="opacity"
            values="1;0.35;0;0"
            keyTimes="0;0.05;0.3;1"
            begin={echoBegin}
            dur="8s"
            repeatCount="indefinite"
          />
        </circle>
      )}
      <rect
        x={-s}
        y={-s}
        width={s * 2}
        height={s * 2}
        rx={1.6}
        fill={c}
        stroke="var(--dp-phosphor)"
        strokeWidth={active ? 1.6 : 0.8}
      />
    </g>
  );
}

export function DopplerLabel({ x, y, anchor, label, active, k = 1 }: QuadrantLabelProps) {
  const room = labelRoom(x, anchor) - 4;
  const caps = label.length * 7.4 * k <= room;
  const text = caps ? label.toUpperCase() : label;
  const shown = fitLabel(text, room, 7.4 * k);
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      paintOrder="stroke"
      stroke="var(--color-background)"
      strokeWidth={3}
      strokeLinejoin="round"
      letterSpacing={caps ? "0.08em" : undefined}
      className={`${"dp-qlabel"} text-[10.5px] font-semibold ${active ? "underline" : ""}`}
      style={labelStyle(10.5, k, active)}
      fill="var(--color-foreground)"
    >
      {shown !== text && <title>{label}</title>}
      {shown}
    </text>
  );
}
