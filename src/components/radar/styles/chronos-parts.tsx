import type { CSSProperties } from "react";
import { RINGS, RING_COLOR_VAR, type Category } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart, type PlottedBlip } from "@/lib/radar-geometry";
import type { IndicatorKind } from "@/lib/radar-indicators";
import { momentumTrail, trailOriginRing, type MoveKind } from "@/lib/radar-momentum";
import { fitLabel, labelRoom, labelStyle } from "./geometry";
import { Rotating } from "./shared";
import type { BlipShapeProps, QuadrantLabelProps, StyleLayerProps } from "./types";

const f = (n: number) => n.toFixed(2);
const pt = (deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r];
};
const NUMERALS = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
const MAX_TRAILS = 60;
const SEGMENTS = 12; // each dial's ticks are drawn in 12 arcs of 5 minutes (entrance)

/** Minute ticks on each ring (every 6°, long every 30°), split into 12 arcs per dial. */
const DIALS = RINGS.map((_, i) => {
  const R = RING_OUTER[i] ?? R_MAX;
  return Array.from({ length: SEGMENTS }, (_, s) =>
    Array.from({ length: 5 }, (_, k) => {
      const m = s * 5 + k;
      const long = m % 5 === 0;
      const [x0, y0] = pt(m * 6 - 90, R - 0.6);
      const [x1, y1] = pt(m * 6 - 90, R - (long ? 6 : 3));
      return `M${f(x0)},${f(y0)} L${f(x1)},${f(y1)}`;
    }).join(" "),
  );
});

/** Clock numeral for a boundary angle (0° = east, clockwise; XII = north). */
function numeral(deg: number) {
  const h = Math.round(((((deg + 90) % 360) + 360) % 360) / 30) % 12;
  return NUMERALS[h]!;
}

/** Concentric astrolabe arcs at the centre, each turning at its own speed. */
const ASTRO = [
  { r: 5, arc: 300, dur: 9, rev: false },
  { r: 9, arc: 220, dur: 16, rev: true },
  { r: 13.5, arc: 140, dur: 26, rev: false },
  { r: 18, arc: 250, dur: 40, rev: true },
];
function arcPath(r: number, deg: number) {
  const [x0, y0] = pt(-90, r);
  const [x1, y1] = pt(-90 + deg, r);
  return `M${f(x0)},${f(y0)} A${r},${r} 0 ${deg > 180 ? 1 : 0} 1 ${f(x1)},${f(y1)}`;
}

function Trails({
  uid,
  blips,
  kinds,
  hoverId,
}: {
  uid: string;
  blips: PlottedBlip[];
  kinds: ReadonlyMap<string, readonly IndicatorKind[]> | undefined;
  hoverId: string | null | undefined;
}) {
  if (!kinds) return null;
  const trails: {
    id: string;
    move: MoveKind;
    d: string;
    t: NonNullable<ReturnType<typeof momentumTrail>>;
  }[] = [];
  const ripples: PlottedBlip[] = [];
  for (const b of blips) {
    const k = kinds.get(b.item.id);
    if (!k?.length) continue;
    if (k.includes("new")) ripples.push(b);
    const move: MoveKind | null = k.includes("moved-in")
      ? "moved-in"
      : k.includes("moved-out")
        ? "moved-out"
        : null;
    if (!move || trails.length >= MAX_TRAILS) continue;
    const origin = trailOriginRing(b.item, move);
    if (!origin) continue;
    const bend = (b.index % 2 ? 1 : -1) * 0.16;
    const t = momentumTrail(b.x, b.y, origin, bend);
    if (!t) continue;
    trails.push({
      id: b.item.id,
      move,
      t,
      d: `M${f(t.x0)},${f(t.y0)} Q${f(t.cx)},${f(t.cy)} ${f(t.x1)},${f(t.y1)}`,
    });
  }
  return (
    <g aria-hidden="true" className="ch-trails pointer-events-none">
      <defs>
        {trails.map(({ id, move, t }, i) => (
          <linearGradient
            key={id}
            id={`${uid}-ch-tr-${i}`}
            gradientUnits="userSpaceOnUse"
            x1={f(t.x0)}
            y1={f(t.y0)}
            x2={f(t.x1)}
            y2={f(t.y1)}
          >
            <stop
              offset="0%"
              stopColor={`var(--ch-${move === "moved-in" ? "in" : "out"})`}
              stopOpacity={0}
            />
            <stop
              offset="100%"
              stopColor={`var(--ch-${move === "moved-in" ? "in" : "out"})`}
              stopOpacity={0.95}
            />
          </linearGradient>
        ))}
      </defs>
      {trails.map(({ id, move, d, t }, i) => (
        <g
          key={id}
          className={`ch-trail ch-trail-${move === "moved-in" ? "in" : "out"}${hoverId === id ? " ch-trail-hot" : ""}`}
          style={{ "--i": i } as CSSProperties}
        >
          <path
            d={d}
            fill="none"
            stroke={`url(#${uid}-ch-tr-${i})`}
            strokeWidth={7}
            strokeOpacity={0.3}
            strokeLinecap="round"
          />
          <path
            d={d}
            fill="none"
            stroke={`url(#${uid}-ch-tr-${i})`}
            strokeWidth={2.4}
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray="1 1"
            className="ch-comet"
          />
          <path
            d={d}
            fill="none"
            stroke={`var(--ch-${move === "moved-in" ? "in" : "out"})`}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeDasharray="0.1 5"
            className="ch-flow radar-animation motion-reduce:hidden print:hidden"
          />
          <circle
            cx={f(t.x1)}
            cy={f(t.y1)}
            r={1.8}
            fill={`var(--ch-${move === "moved-in" ? "in" : "out"})`}
          />
        </g>
      ))}
      {ripples.slice(0, MAX_TRAILS).map((b, i) => (
        <g key={b.item.id} transform={`translate(${b.x} ${b.y})`}>
          <circle
            r={9}
            fill="none"
            stroke="var(--ch-hand)"
            strokeWidth={1}
            className="ch-ripple radar-animation motion-reduce:hidden print:hidden"
            style={{ "--d": `${-((i * 0.83) % 3.6)}s` } as CSSProperties}
          />
        </g>
      ))}
    </g>
  );
}

export function DialLabel({ x, y, anchor, label, active, k = 1 }: QuadrantLabelProps) {
  const shown = fitLabel(label, labelRoom(x, anchor) - 4, 6.6 * k);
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
      className={`ch-qlabel text-[11px] font-semibold ${active ? "underline" : ""}`}
      style={labelStyle(11, k, active)}
      fill="var(--color-foreground)"
    >
      {shown !== label && <title>{label}</title>}
      {shown}
    </text>
  );
}

function Numerals({ categories }: { categories: Category[] }) {
  const n = Math.max(1, categories.length);
  const angles = n === 1 ? [-90, 0, 90, 180] : categories.map((_, i) => sectorStart(i, n));
  return (
    <g className="ch-numerals" aria-hidden="true">
      {angles.map((deg) => {
        const [x, y] = pt(deg, R_MAX + 10);
        return (
          <text
            key={deg}
            x={f(x)}
            y={f(y)}
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--ch-tick)"
            className="ch-numeral"
          >
            {numeral(deg)}
          </text>
        );
      })}
    </g>
  );
}

export function ChronosOverlay({ uid, blips, kinds, hoverId }: StyleLayerProps) {
  return (
    <>
      <Trails uid={uid} blips={blips} kinds={kinds} hoverId={hoverId} />
      {/* Slim gold second hand on the 8 s sweep clock, with a soft trailing glow. */}
      <g className="ch-hand-intro" aria-hidden="true">
        <Rotating dur="8s" className="ch-hand">
          <path
            d={`M0,0 L${R_MAX},0 A${R_MAX},${R_MAX} 0 0 0 ${f(pt(-26, R_MAX)[0])},${f(pt(-26, R_MAX)[1])} Z`}
            fill={`url(#${uid}-ch-glow)`}
          />
          <line x1={-14} y1={0} x2={R_MAX + 3} y2={0} stroke="var(--ch-hand)" strokeWidth={1.2} />
          <circle r={3.2} fill="var(--ch-hand)" />
          <circle cx={-14} r={2.2} fill="none" stroke="var(--ch-hand)" strokeWidth={0.9} />
        </Rotating>
      </g>
    </>
  );
}

/** Chronos Evolution: precision clock dials, a gold second hand and momentum trails. */

export function ChronosDefs({ uid }: { uid: string }) {
  return (
    <>
      <radialGradient id={`${uid}-ch-face`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--ch-face-1)" />
        <stop offset="100%" stopColor="var(--ch-face-2)" />
      </radialGradient>
      <linearGradient id={`${uid}-ch-glow`} x1="0" y1="1" x2="0.35" y2="0">
        <stop offset="0%" stopColor="var(--ch-hand)" stopOpacity="0.32" />
        <stop offset="100%" stopColor="var(--ch-hand)" stopOpacity="0" />
      </linearGradient>
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-ch-halo-${ring}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0.6" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </radialGradient>
      ))}
    </>
  );
}

export function ChronosBackground({ uid, categories }: StyleLayerProps) {
  return (
    <>
      <circle r={R_MAX} fill={`url(#${uid}-ch-face)`} />
      {/* Alternating subtle dial bands. */}
      {[3, 2, 1, 0].map((i) => (
        <circle
          key={`band-${i}`}
          r={RING_OUTER[i]}
          fill={i % 2 ? "var(--ch-band)" : "transparent"}
          stroke="var(--ch-tick)"
          strokeOpacity={0.55}
          strokeWidth={0.8}
          className="radar-intro-ring"
          style={{ "--ring-i": i } as CSSProperties}
        />
      ))}
      {DIALS.map((segs, i) => (
        <g key={`dial-${i}`} stroke="var(--ch-tick)" strokeWidth={0.6} strokeOpacity={0.7}>
          {segs.map((d, s) => (
            <path
              key={s}
              d={d}
              className="ch-tick"
              style={{ "--tick-d": `${i * 140 + s * 34}ms` } as CSSProperties}
            />
          ))}
        </g>
      ))}
      {/* Outer bezel with hour marks just outside the radar. */}
      <circle
        r={R_MAX + 2.5}
        fill="none"
        stroke="var(--ch-tick)"
        strokeOpacity={0.4}
        strokeWidth={0.6}
      />
      <Numerals categories={categories} />
      {/* Centre astrolabe: concentric arcs turning at different speeds. */}
      <g
        aria-hidden="true"
        className="ch-astro"
        fill="none"
        stroke="var(--ch-hand)"
        strokeWidth={0.8}
      >
        {ASTRO.map((a, i) => (
          <path
            key={i}
            d={arcPath(a.r, a.arc)}
            strokeOpacity={0.85 - i * 0.12}
            className={`ch-astro-arc${a.rev ? " ch-rev" : ""}`}
            style={{ "--ch-dur": `${a.dur}s` } as CSSProperties}
          />
        ))}
        <circle r={1.6} fill="var(--ch-hand)" stroke="none" />
        <circle r={22} strokeOpacity={0.25} strokeDasharray="0.6 2.3" />
      </g>
    </>
  );
}

export function ChronosBlip({ uid, ring, r, active }: BlipShapeProps) {
  const c = RING_COLOR_VAR[ring];
  const b = r + 2.3;
  return (
    <g className="radar-blip ch-blip">
      {active && <circle r={r * 2.4} fill={`url(#${uid}-ch-halo-${ring})`} />}
      {/* Thin bezel with four notches, like a watch jewel setting. */}
      <circle r={b} fill="none" stroke="var(--ch-bezel)" strokeWidth={active ? 1.2 : 0.9} />
      <path
        d={`M0,${-b - 1.6} V${-b + 0.6} M0,${b - 0.6} V${b + 1.6} M${-b - 1.6},0 H${-b + 0.6} M${b - 0.6},0 H${b + 1.6}`}
        stroke="var(--ch-bezel)"
        strokeWidth={0.9}
        className="ch-notches"
      />
      <circle r={r} fill={c} />
      <path
        d={`M${f(pt(200, r * 0.72)[0])},${f(pt(200, r * 0.72)[1])} A${r * 0.72},${r * 0.72} 0 0 1 ${f(pt(290, r * 0.72)[0])},${f(pt(290, r * 0.72)[1])}`}
        fill="none"
        stroke="white"
        strokeOpacity={0.5}
        strokeWidth={0.9}
        strokeLinecap="round"
      />
    </g>
  );
}
