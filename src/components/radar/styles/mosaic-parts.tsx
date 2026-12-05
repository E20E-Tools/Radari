import type { CSSProperties } from "react";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart } from "@/lib/radar-geometry";
import { fitLabel, labelRoom, labelStyle } from "./geometry";
import type { BlipShapeProps, QuadrantLabelProps, StyleLayerProps } from "./types";

const f = (n: number) => n.toFixed(2);
const pt = (deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r];
};
/** Jewel tones per quadrant (emerald, lapis, turquoise, amber), from theme tokens. */
const JEWEL = [1, 2, 3, 4].map((k) => `var(--dq-${k}, var(--color-primary))`);
/** Tile size per ring band: the khatam pattern gets denser towards the centre. */
const TILE = [15, 19, 24, 29];
const SQ2 = Math.SQRT2;

/** One khatam (8-point star) tile centred on the tile origin, with interlace links to the edges. */
function khatam(s: number) {
  const a = s * 0.3;
  const b = a * SQ2;
  const h = s / 2;
  const sq1 = `M${f(-a)},${f(-a)} H${f(a)} V${f(a)} H${f(-a)} Z`;
  const sq2 = `M0,${f(-b)} L${f(b)},0 L0,${f(b)} L${f(-b)},0 Z`;
  const links = [
    `M${f(b)},0 H${h}`,
    `M${f(-b)},0 H${-h}`,
    `M0,${f(b)} V${h}`,
    `M0,${f(-b)} V${-h}`,
    `M${f(a)},${f(a)} L${h},${h}`,
    `M${f(-a)},${f(a)} L${-h},${h}`,
    `M${f(a)},${f(-a)} L${h},${-h}`,
    `M${f(-a)},${f(-a)} L${-h},${-h}`,
  ].join(" ");
  return { stars: `${sq1} ${sq2}`, links };
}

/** 8-point star outline (union of two squares, inradius `a`). */
function starPoints(a: number) {
  const out: string[] = [];
  for (let k = 0; k < 8; k++) {
    const [x0, y0] = pt(k * 45 - 90, a * SQ2);
    const [x1, y1] = pt(k * 45 - 90 + 22.5, a * 1.0824);
    out.push(`${f(x0)},${f(y0)}`, `${f(x1)},${f(y1)}`);
  }
  return out.join(" ");
}

function annulus(i: number) {
  const ro = RING_OUTER[i] ?? R_MAX;
  const ri = i === 0 ? 0 : (RING_OUTER[i - 1] ?? 0);
  const outer = `M${ro},0 A${ro},${ro} 0 1 1 ${-ro},0 A${ro},${ro} 0 1 1 ${ro},0 Z`;
  if (!ri) return outer;
  return `${outer} M${ri},0 A${ri},${ri} 0 1 0 ${-ri},0 A${ri},${ri} 0 1 0 ${ri},0 Z`;
}

function sectorPath(i: number, n: number) {
  if (n === 1) return annulus(3).split(" M")[0]!;
  const a0 = sectorStart(i, n);
  const [x0, y0] = pt(a0, R_MAX);
  const [x1, y1] = pt(a0 + 360 / n, R_MAX);
  return `M0,0 L${f(x0)},${f(y0)} A${R_MAX},${R_MAX} 0 ${360 / n > 180 ? 1 : 0} 1 ${f(x1)},${f(y1)} Z`;
}

/** Shamsa: a 16-point rosette with an inner interlaced star. */
const ROSETTE_R = 26;
const ROSETTE = (() => {
  const outer: string[] = [];
  for (let k = 0; k < 32; k++) {
    const [x, y] = pt(k * 11.25 - 90, k % 2 ? ROSETTE_R * 0.66 : ROSETTE_R);
    outer.push(`${f(x)},${f(y)}`);
  }
  const inner: string[] = [];
  for (let k = 0; k < 16; k++) {
    const [x0, y0] = pt(k * 22.5 - 90, ROSETTE_R * 0.6);
    const [x1, y1] = pt((k + 5) * 22.5 - 90, ROSETTE_R * 0.6);
    inner.push(`M${f(x0)},${f(y0)} L${f(x1)},${f(y1)}`);
  }
  return { outer: `M${outer.join(" L")} Z`, inner: inner.join(" ") };
})();

/** Diamond beads every 15° on each ring separator. */
const BEADS = RINGS.map((_, i) => {
  const R = RING_OUTER[i] ?? R_MAX;
  return Array.from({ length: 24 }, (_, k) => {
    const deg = k * 15 + 7.5;
    const [x, y] = pt(deg, R);
    const [dx, dy] = pt(deg, 2.2);
    const [px, py] = pt(deg + 90, 1.3);
    return `M${f(x - dx)},${f(y - dy)} L${f(x + px)},${f(y + py)} L${f(x + dx)},${f(y + dy)} L${f(x - px)},${f(y - py)} Z`;
  }).join(" ");
}).join(" ");

function Bands({ uid, kind }: { uid: string; kind: "base" | "lit" }) {
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d={annulus(i)}
          fillRule="evenodd"
          fill={`url(#${uid}-vm-${kind}-${i})`}
          className={kind === "base" ? "vm-band" : undefined}
          style={kind === "base" ? ({ "--ring-i": i } as CSSProperties) : undefined}
        />
      ))}
    </>
  );
}

export function OrnateLabel({ x, y, anchor, label, active, k = 1 }: QuadrantLabelProps) {
  const shown = fitLabel(label, labelRoom(x, anchor) - 22, 6.9 * k);
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      paintOrder="stroke"
      stroke="var(--color-background)"
      strokeWidth={3}
      strokeLinejoin="round"
      className={`vm-qlabel ${""} text-[12px] font-semibold ${active ? "underline" : ""}`}
      style={labelStyle(12, k, active)}
      fill="var(--color-foreground)"
    >
      {shown !== label && <title>{label}</title>}
      <tspan fill="var(--vm-gold)" fontSize="7" dy="-1">
        {"◆ "}
      </tspan>
      <tspan dy="1">{shown}</tspan>
      <tspan fill="var(--vm-gold)" fontSize="7" dy="-1">
        {" ◆"}
      </tspan>
    </text>
  );
}

/** Vision Mosaic: girih line-work bands, a turning shamsa and 8-point star blips. */

export function MosaicDefs({ uid }: { uid: string }) {
  return (
    <>
      {TILE.map((s, i) => {
        const k = khatam(s);
        return (
          <g key={i}>
            <pattern
              id={`${uid}-vm-base-${i}`}
              width={s}
              height={s}
              x={-s / 2}
              y={-s / 2}
              patternUnits="userSpaceOnUse"
            >
              <g transform={`translate(${s / 2} ${s / 2})`}>
                <path d={k.stars} fill="var(--vm-gold)" fillOpacity={0.07} stroke="none" />
                <path
                  d={`${k.stars} ${k.links}`}
                  fill="none"
                  stroke="var(--vm-gold)"
                  strokeOpacity="var(--vm-line-alpha)"
                  strokeWidth={0.5}
                />
              </g>
            </pattern>
            <pattern
              id={`${uid}-vm-lit-${i}`}
              width={s}
              height={s}
              x={-s / 2}
              y={-s / 2}
              patternUnits="userSpaceOnUse"
            >
              <g transform={`translate(${s / 2} ${s / 2})`}>
                <path
                  d={`${k.stars} ${k.links}`}
                  fill="none"
                  stroke="var(--vm-gold-bright)"
                  strokeWidth={0.9}
                />
              </g>
            </pattern>
          </g>
        );
      })}
      <radialGradient id={`${uid}-vm-glass`} gradientUnits="userSpaceOnUse" cx={0} cy={0} r={R_MAX}>
        <stop offset="0%" stopColor="white" stopOpacity="0.18" />
        <stop offset="55%" stopColor="white" stopOpacity="0.04" />
        <stop offset="100%" stopColor="white" stopOpacity="0" />
      </radialGradient>
      {JEWEL.map((c, i) => (
        <radialGradient
          key={i}
          id={`${uid}-vm-jewel-${i}`}
          gradientUnits="userSpaceOnUse"
          cx={0}
          cy={0}
          r={R_MAX}
        >
          <stop offset="0%" stopColor={c} stopOpacity="0.08" />
          <stop offset="100%" stopColor={c} stopOpacity="var(--vm-jewel-alpha)" />
        </radialGradient>
      ))}
      <radialGradient id={`${uid}-vm-core`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--vm-gold-bright)" stopOpacity="0.55" />
        <stop offset="100%" stopColor="var(--vm-gold-bright)" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${uid}-vm-sheen`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="white" stopOpacity="0" />
        <stop offset="50%" stopColor="var(--vm-gold-bright)" stopOpacity="0.16" />
        <stop offset="100%" stopColor="white" stopOpacity="0" />
      </linearGradient>
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-vm-halo-${ring}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="var(--vm-gold-bright)" stopOpacity="0.55" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </radialGradient>
      ))}
      {/* Travelling light: a soft wedge on the sweep clock reveals the bright line-work. */}
      <mask
        id={`${uid}-vm-shimmer`}
        maskUnits="userSpaceOnUse"
        x={-R_MAX - 6}
        y={-R_MAX - 6}
        width={R_MAX * 2 + 12}
        height={R_MAX * 2 + 12}
      >
        <g>
          {Array.from({ length: 8 }, (_, k) => {
            const [x0, y0] = pt(-(k + 1) * 4, R_MAX + 4);
            const [x1, y1] = pt(-k * 4 + 0.3, R_MAX + 4);
            return (
              <path
                key={k}
                d={`M0,0 L${f(x0)},${f(y0)} A${R_MAX + 4},${R_MAX + 4} 0 0 1 ${f(x1)},${f(y1)} Z`}
                fill="white"
                fillOpacity={Math.pow(1 - k / 8, 1.6)}
              />
            );
          })}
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
      <clipPath id={`${uid}-vm-disc`}>
        <circle r={R_MAX} />
      </clipPath>
    </>
  );
}

export function MosaicBackground({ uid, categories }: StyleLayerProps) {
  const n = Math.max(1, categories.length);
  return (
    <>
      <circle r={R_MAX} fill="var(--vm-ground)" />
      {/* Stained glass: jewel tones brighten towards the rim like light through glass. */}
      {categories.map((c, i) => (
        <path key={c.id} d={sectorPath(i, n)} fill={`url(#${uid}-vm-jewel-${i % 4})`} />
      ))}
      <Bands uid={uid} kind="base" />
      {/* Double gold separators with diamond beads. */}
      <g fill="none" stroke="var(--vm-gold)" strokeWidth={0.6} className="vm-seps">
        {[3, 2, 1, 0].map((i) => (
          <g key={i} className="radar-intro-ring" style={{ "--ring-i": i } as CSSProperties}>
            <circle r={(RING_OUTER[i] ?? R_MAX) - 1.6} />
            <circle r={(RING_OUTER[i] ?? R_MAX) + 1.6} />
          </g>
        ))}
      </g>
      <path d={BEADS} fill="var(--vm-gold)" className="vm-beads" />
      {/* Shamsa at the Adopt core. */}
      <circle r={ROSETTE_R * 1.9} fill={`url(#${uid}-vm-core)`} className="vm-core-glow" />
      <g className="vm-rosette" fill="none" stroke="var(--vm-gold)">
        <path
          d={ROSETTE.outer}
          fill="var(--vm-gold)"
          fillOpacity={0.14}
          strokeWidth={0.8}
          pathLength={1}
          className="vm-draw"
        />
        <path d={ROSETTE.inner} strokeWidth={0.55} pathLength={1} className="vm-draw vm-draw-2" />
        <circle
          r={ROSETTE_R * 0.32}
          strokeWidth={0.7}
          pathLength={1}
          className="vm-draw vm-draw-3"
        />
        <circle r={ROSETTE_R + 3} strokeWidth={0.4} strokeDasharray="0.8 2" />
      </g>
    </>
  );
}

export function MosaicOverlay({ uid }: StyleLayerProps) {
  return (
    <g aria-hidden="true" className="pointer-events-none">
      <circle r={R_MAX} fill={`url(#${uid}-vm-glass)`} />
      <g
        mask={`url(#${uid}-vm-shimmer)`}
        className="vm-shimmer radar-animation motion-reduce:hidden print:hidden"
      >
        <Bands uid={uid} kind="lit" />
      </g>
      <g
        clipPath={`url(#${uid}-vm-disc)`}
        className="radar-animation motion-reduce:hidden print:hidden"
      >
        <rect
          x={-R_MAX * 0.5}
          y={-R_MAX}
          width={R_MAX * 0.5}
          height={R_MAX * 2}
          fill={`url(#${uid}-vm-sheen)`}
          className="vm-sheen"
        />
      </g>
    </g>
  );
}

export function MosaicBlip({ uid, ring, r, active }: BlipShapeProps) {
  const c = ring === "adopt" ? "var(--vm-gold-fill)" : RING_COLOR_VAR[ring];
  const a = r * 0.95;
  return (
    <g className="radar-blip vm-blip">
      {active && (
        <>
          <circle r={r * 2.5} fill={`url(#${uid}-vm-halo-${ring})`} />
          <g className="vm-frame" fill="none" stroke="var(--vm-gold)">
            <circle r={r * 1.95} strokeWidth={0.6} strokeDasharray="0.8 1.8" />
            {Array.from({ length: 8 }, (_, k) => {
              const [x, y] = pt(k * 45, r * 1.95);
              return (
                <ellipse
                  key={k}
                  cx={f(x)}
                  cy={f(y)}
                  rx={1.9}
                  ry={0.9}
                  transform={`rotate(${k * 45 + 90} ${f(x)} ${f(y)})`}
                  fill="var(--vm-gold)"
                  stroke="none"
                />
              );
            })}
          </g>
        </>
      )}
      <polygon
        points={starPoints(a)}
        fill={c}
        stroke="var(--vm-gold)"
        strokeWidth={active ? 1.3 : 1}
        strokeLinejoin="round"
        className="vm-star"
      />
    </g>
  );
}
