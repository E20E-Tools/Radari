import type { CSSProperties } from "react";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart } from "@/lib/radar-geometry";
import { fitLabel, labelRoom } from "./geometry";
import type { QuadrantLabelProps, RadarStyleRenderer } from "./types";

/** Nebula hue per quadrant (teal, magenta, amber, azure), falling back to theme tokens. */
const NEBULA = [1, 2, 3, 4].map((k) => `var(--dq-${k}, var(--color-primary))`);
/** Star-dust belts: Keplerian feel — the inner belt turns fastest. */
const BELTS = [
  { dur: 46, dash: "0.4 3.6", w: 1.7 },
  { dur: 74, dash: "0.4 4.6", w: 1.6 },
  { dur: 112, dash: "0.4 5.6", w: 1.5 },
  { dur: 170, dash: "0.4 6.8", w: 1.4 },
];
/** Star size, spike length and spike opacity by ring (Adopt brightest → Hold dimmest). */
const STAR = [
  { core: 1.12, spike: 2.8, glow: 1 },
  { core: 1, spike: 2.35, glow: 0.85 },
  { core: 0.94, spike: 2, glow: 0.7 },
  { core: 0.88, spike: 1.65, glow: 0.5 },
];

const polar = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`;
};

function sectorPath(i: number, n: number) {
  if (n === 1)
    return `M${R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${-R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${R_MAX},0 Z`;
  const a0 = sectorStart(i, n);
  const a1 = a0 + 360 / n;
  return `M0,0 L${polar(a0, R_MAX)} A${R_MAX},${R_MAX} 0 ${360 / n > 180 ? 1 : 0} 1 ${polar(a1, R_MAX)} Z`;
}

function ConstellationLabel({ x, y, anchor, label, active }: QuadrantLabelProps) {
  const room = labelRoom(x, anchor) - 12;
  // Spaced capitals when they fit; otherwise normal case so the full name stays readable.
  // Letter-spacing only for Latin script: spacing breaks Arabic letter joining.
  const caps = label.length * 8.6 <= room;
  const text = caps ? label.toUpperCase() : label;
  const shown = fitLabel(text, room, caps ? 8.6 : 7.2);
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      paintOrder="stroke"
      stroke="var(--color-background)"
      strokeWidth={3}
      strokeLinejoin="round"
      letterSpacing={caps ? "0.2em" : undefined}
      className={`text-[10.5px] font-semibold ${active ? "underline" : ""}`}
      style={active ? { textUnderlineOffset: 4 } : undefined}
      fill="var(--color-foreground)"
    >
      {shown !== text && <title>{label}</title>}
      <tspan fill="var(--ring-adopt)" stroke="none">
        ✦{" "}
      </tspan>
      {shown}
    </text>
  );
}

/** Galactic Core: star-dust orbital belts, nebula quadrants, spiral arms and star blips. */
export const galacticStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "sig-track",
  sectorLineOpacity: 0.35,
  Defs: ({ uid }) => (
    <>
      <radialGradient id={`${uid}-gx-nucleus`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--gx-core)" stopOpacity="0.95" />
        <stop offset="18%" stopColor="var(--gx-nucleus)" stopOpacity="0.6" />
        <stop offset="55%" stopColor="var(--gx-nucleus)" stopOpacity="0.14" />
        <stop offset="100%" stopColor="var(--gx-nucleus)" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${uid}-gx-bang`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--gx-core)" stopOpacity="1" />
        <stop offset="40%" stopColor="var(--gx-nucleus)" stopOpacity="0.45" />
        <stop offset="100%" stopColor="var(--gx-nucleus)" stopOpacity="0" />
      </radialGradient>
      {NEBULA.map((c, k) => (
        <radialGradient key={k} id={`${uid}-gx-neb-${k}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={c} stopOpacity="0.55" />
          <stop offset="45%" stopColor={c} stopOpacity="0.22" />
          <stop offset="100%" stopColor={c} stopOpacity="0" />
        </radialGradient>
      ))}
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-gx-halo-${ring}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0.7" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </radialGradient>
      ))}
    </>
  ),
  Background: ({ uid, categories }) => {
    const n = Math.max(1, categories.length);
    return (
      <>
        {/* Nebula clouds: layered radial gradients that drift slowly inside each quadrant. */}
        <g style={{ opacity: "var(--gx-neb-alpha, 0.5)" }} aria-hidden="true">
          {categories.map((c, i) => {
            const mid = sectorStart(i, n) + 180 / n;
            const fill = `url(#${uid}-gx-neb-${i % 4})`;
            return (
              <g key={c.id}>
                <clipPath id={`${uid}-gx-q${i}`}>
                  <path d={sectorPath(i, n)} />
                </clipPath>
                <g
                  clipPath={`url(#${uid}-gx-q${i})`}
                  className="radar-intro-q"
                  style={{ "--q-i": i } as CSSProperties}
                >
                  {[
                    { d: -12, r: 0.62, s: 0.62, dur: 38 },
                    { d: 14, r: 0.36, s: 0.42, dur: 52 },
                    { d: 2, r: 0.86, s: 0.5, dur: 44 },
                  ].map((b, k) => {
                    const [x, y] = polar(mid + b.d, R_MAX * b.r)
                      .split(",")
                      .map(Number);
                    return (
                      <circle
                        key={k}
                        cx={x}
                        cy={y}
                        r={R_MAX * b.s}
                        fill={fill}
                        className="gx-drift"
                        style={
                          {
                            "--gx-dx": `${(k - 1) * 9}px`,
                            "--gx-dy": `${(1 - k) * 7}px`,
                            "--gx-dur": `${b.dur}s`,
                          } as CSSProperties
                        }
                      />
                    );
                  })}
                </g>
              </g>
            );
          })}
        </g>
        {/* Spiral-arm glow trailing into each divider (decorative; the straight divider stays). */}
        <g fill="none" stroke="var(--gx-arm)" strokeLinecap="round" aria-hidden="true">
          {categories.map((c, i) => {
            const a = sectorStart(i, n);
            const d = `M${polar(a - 46, 14)} Q${polar(a - 16, R_MAX * 0.5)} ${polar(a, R_MAX)}`;
            return (
              <g key={c.id}>
                <path d={d} strokeWidth={5} strokeOpacity={0.05} />
                <path d={d} strokeWidth={0.8} strokeOpacity={0.4} strokeDasharray="1 3" />
              </g>
            );
          })}
        </g>
        {/* Luminous orbital belts of star dust: only the dust turns, blips stay fixed. */}
        {[3, 2, 1, 0].map((i) => {
          const r = RING_OUTER[i] ?? R_MAX;
          const b = BELTS[i]!;
          return (
            <g key={i} className="gx-belt-in" style={{ "--ring-i": i } as CSSProperties}>
              <circle r={r} fill="none" stroke="var(--gx-orbit)" strokeWidth={0.8} />
              <g
                className="gx-belt"
                style={{ "--gx-belt-dur": `${b.dur}s` } as CSSProperties}
                aria-hidden="true"
              >
                <circle
                  r={r}
                  fill="none"
                  stroke="var(--gx-dust)"
                  strokeWidth={b.w}
                  strokeDasharray={b.dash}
                  strokeLinecap="round"
                  strokeOpacity={0.9}
                />
                <circle
                  r={r - 2.6}
                  fill="none"
                  stroke="var(--gx-dust)"
                  strokeWidth={b.w * 0.7}
                  strokeDasharray="0.3 9 0.3 3"
                  strokeLinecap="round"
                  strokeOpacity={0.5}
                />
                <circle
                  r={r + 2.2}
                  fill="none"
                  stroke="var(--ring-adopt)"
                  strokeWidth={b.w * 0.8}
                  strokeDasharray="0.3 23"
                  strokeLinecap="round"
                  strokeOpacity={0.55}
                />
              </g>
            </g>
          );
        })}
        {/* Glowing galactic nucleus with a gentle breathing pulse. */}
        <circle r={38} fill={`url(#${uid}-gx-nucleus)`} className="gx-nucleus" />
        <circle r={3.2} fill="var(--gx-core)" />
      </>
    );
  },
  Overlay: ({ uid }) => (
    // Big-bang flash: visible only during the entrance.
    <circle
      r={R_MAX}
      fill={`url(#${uid}-gx-bang)`}
      opacity={0}
      className="gx-bang pointer-events-none print:hidden"
      aria-hidden="true"
    />
  ),
  Blip: ({ uid, ring, r, active }) => {
    const k = Math.max(0, RINGS.indexOf(ring));
    const s = STAR[k]!;
    const c = RING_COLOR_VAR[ring];
    const core = r * s.core;
    const spike = r * s.spike * (active ? 1.45 : 1);
    const w = r * 0.22;
    return (
      <g className="radar-blip gx-star">
        <circle
          r={core * (active ? 3 : 2.3)}
          fill={`url(#${uid}-gx-halo-${ring})`}
          opacity={s.glow}
          className="gx-halo"
        />
        <g className="gx-spikes" opacity={active ? 1 : s.glow}>
          <polygon points={`0,${-spike} ${w},0 0,${spike} ${-w},0`} fill={c} />
          <polygon points={`${-spike},0 0,${w} ${spike},0 0,${-w}`} fill={c} />
        </g>
        <circle r={core} fill={c} />
        <circle
          r={core}
          fill="none"
          stroke={active ? "var(--color-foreground)" : "var(--gx-star-edge)"}
          strokeWidth={active ? 1.4 : 0.6}
        />
      </g>
    );
  },
  QuadrantLabel: (p) => <ConstellationLabel {...p} />,
};
