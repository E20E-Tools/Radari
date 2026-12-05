import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { RINGS, RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import { R_MAX, RING_OUTER } from "@/lib/radar-geometry";
import { LEVEL_FACTOR, useDesignPrefs } from "@/lib/design-theme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { jaggedPath, pickArc } from "@/lib/radar-energy";
import { fitLabel, labelRoom, labelStyle } from "./geometry";
import type { BlipShapeProps, QuadrantLabelProps, StyleLayerProps } from "./types";

const f = (n: number) => n.toFixed(2);
/** Shockwave timing on the shared SVG clock: one wave every 6 s, crossing the radar in ~1.6 s. */
const WAVE_S = 6;
const CROSS_S = 1.6;
const ringIdx = (r: RingId) => Math.max(0, RINGS.indexOf(r));
/** When the periodic shockwave reaches the middle of a ring (seconds into the cycle). */
const kickDelay = (i: number) => {
  const inner = i === 0 ? 0 : (RING_OUTER[i - 1] ?? 0);
  return (((inner + (RING_OUTER[i] ?? R_MAX)) / 2 / R_MAX) * CROSS_S).toFixed(2);
};
const MAX_ARCS = 3;

/** Opacity flash on the shared 6 s SVG clock, timed to when the shockwave passes. */
function Kick({ begin, peak }: { begin: string; peak: number }) {
  return (
    <animate
      attributeName="opacity"
      values={`0;${peak};0;0`}
      keyTimes="0;0.025;0.1;1"
      begin={`${begin}s`}
      dur={`${WAVE_S}s`}
      repeatCount="indefinite"
    />
  );
}

function hexPoints(r: number) {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (k * 60 * Math.PI) / 180;
    return `${f(Math.cos(a) * r)},${f(Math.sin(a) * r)}`;
  }).join(" ");
}

/** Swirling plasma: offset gradient blobs turning at different speeds around the core. */
const SWIRL = [
  { rx: 30, ry: 14, dx: 8, dur: 7, rev: false, o: 0.55 },
  { rx: 26, ry: 11, dx: -7, dur: 11, rev: true, o: 0.5 },
  { rx: 22, ry: 16, dx: 5, dur: 5, rev: false, o: 0.45 },
];

function useArcs(blips: StyleLayerProps["blips"]) {
  const prefs = useDesignPrefs();
  const reduced = useReducedMotion();
  const live = prefs.motion && !reduced;
  const factor = LEVEL_FACTOR[prefs.level] ?? 1;
  const [arcs, setArcs] = useState<{ id: number; d: string; life: number }[]>([]);
  const ref = useRef(blips);
  useEffect(() => {
    ref.current = blips;
  }, [blips]);
  useEffect(() => {
    if (!live) {
      setArcs([]);
      return;
    }
    let n = 0;
    let timer = 0;
    const kills: number[] = [];
    const schedule = () => {
      const wait = (2400 + Math.random() * 2600) / factor;
      timer = window.setTimeout(() => {
        if (!document.hidden) {
          const pair = pickArc(ref.current, Math.random);
          if (pair) {
            const id = ++n;
            const life = 200 + Math.random() * 200;
            const d = jaggedPath(pair[0], pair[1], Math.random, 9, 0.1);
            setArcs((a) => [...a.slice(-(MAX_ARCS - 1)), { id, d, life }]);
            kills.push(window.setTimeout(() => setArcs((a) => a.filter((x) => x.id !== id)), life));
          }
        }
        schedule();
      }, wait);
    };
    schedule();
    return () => {
      clearTimeout(timer);
      kills.forEach(clearTimeout);
    };
  }, [live, factor]);
  return { arcs, live };
}

/** Hover: a crackling arc from the core to the charged cell, re-drawn while hovered. */
function HoverArc({ x, y, live }: { x: number; y: number; live: boolean }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => !document.hidden && setTick((k) => k + 1), 140);
    return () => clearInterval(t);
  }, [live]);
  const d = useMemo(() => {
    void tick; // a new tick re-jitters the path
    // Pull the end back from the cell so the arc never covers its number.
    const d0 = Math.hypot(x, y) || 1;
    const end = { x: x - (x / d0) * 10, y: y - (y / d0) * 10 };
    return jaggedPath({ x: 0, y: 0 }, end, Math.random, 10, 0.08);
  }, [x, y, tick]);
  return (
    <g className="fx-hover-arc">
      <path d={d} fill="none" stroke="var(--fx-arc)" strokeWidth={3} strokeOpacity={0.25} />
      <path d={d} fill="none" stroke="var(--fx-arc-core)" strokeWidth={0.9} />
    </g>
  );
}

export function ReactorOverlay({ blips, hoverId }: StyleLayerProps) {
  const { arcs, live } = useArcs(blips);
  const hover = hoverId ? blips.find((b) => b.item.id === hoverId) : undefined;
  return (
    <g aria-hidden="true" className="pointer-events-none">
      {/* Periodic shockwave from the core (transform/opacity only). */}
      <g className="radar-animation motion-reduce:hidden print:hidden">
        <circle r={R_MAX} fill="none" stroke="var(--fx-wave)" strokeWidth={3} opacity={0}>
          <animateTransform
            attributeName="transform"
            type="scale"
            values="0.04;1.04;1.04"
            keyTimes={`0;${(CROSS_S / WAVE_S).toFixed(4)};1`}
            dur={`${WAVE_S}s`}
            repeatCount="indefinite"
          />
          <animate
            attributeName="opacity"
            values="0;0.9;0;0"
            keyTimes={`0;0.02;${(CROSS_S / WAVE_S).toFixed(4)};1`}
            dur={`${WAVE_S}s`}
            repeatCount="indefinite"
          />
        </circle>
      </g>
      {/* Ignition: one big first shockwave that reveals the blips. */}
      <circle
        r={R_MAX}
        fill="var(--fx-wave)"
        fillOpacity={0.08}
        stroke="var(--fx-wave)"
        strokeWidth={5}
        opacity={0}
        className="fx-ignite-wave print:hidden"
      />
      {hover && (
        <circle
          r={RING_OUTER[ringIdx(hover.item.ring)]}
          fill="none"
          stroke={RING_COLOR_VAR[hover.item.ring]}
          strokeWidth={2.4}
          className="fx-field-lit"
        />
      )}
      <g className="fx-arcs print:hidden">
        {arcs.map((a) => (
          <g key={a.id} className="fx-arc" style={{ "--life": `${a.life}ms` } as CSSProperties}>
            <path
              d={a.d}
              fill="none"
              stroke="var(--fx-arc)"
              strokeWidth={3.2}
              strokeOpacity={0.3}
            />
            <path d={a.d} fill="none" stroke="var(--fx-arc-core)" strokeWidth={0.9} />
          </g>
        ))}
        {hover && <HoverArc x={hover.x} y={hover.y} live={live} />}
      </g>
    </g>
  );
}

export function ReactorLabel({ x, y, anchor, label, active, k = 1 }: QuadrantLabelProps) {
  const room = labelRoom(x, anchor) - 4;
  // Spaced capitals only when the whole name fits; otherwise normal case keeps it readable.
  const caps = label.length * 9.4 * k <= room;
  const text = caps ? label.toUpperCase() : label;
  const shown = fitLabel(text, room, (caps ? 9.4 : 7.6) * k);
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      paintOrder="stroke"
      stroke="var(--color-background)"
      strokeWidth={3}
      strokeLinejoin="round"
      letterSpacing={caps ? "0.12em" : undefined}
      className={`${"fx-qlabel"} text-[10.5px] font-semibold ${active ? "underline" : ""}`}
      style={labelStyle(10.5, k, active)}
      fill="var(--color-foreground)"
    >
      {shown !== text && <title>{label}</title>}
      {shown}
    </text>
  );
}

export function ReactorDefs({ uid }: { uid: string }) {
  return (
    <>
      <radialGradient id={`${uid}-fx-core`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--fx-hot)" stopOpacity="1" />
        <stop offset="28%" stopColor="var(--fx-hot)" stopOpacity="0.85" />
        <stop offset="55%" stopColor="var(--fx-plasma)" stopOpacity="0.55" />
        <stop offset="80%" stopColor="var(--fx-energy)" stopOpacity="0.18" />
        <stop offset="100%" stopColor="var(--fx-energy)" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${uid}-fx-blob`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--fx-plasma)" stopOpacity="0.9" />
        <stop offset="100%" stopColor="var(--fx-energy)" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${uid}-fx-void`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--fx-plasma)" stopOpacity="var(--fx-void-alpha)" />
        <stop offset="100%" stopColor="var(--fx-plasma)" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${uid}-fx-cell`} cx="0.5" cy="0.45" r="0.55">
        <stop offset="0%" stopColor="white" stopOpacity="0.5" />
        <stop offset="70%" stopColor="white" stopOpacity="0" />
      </radialGradient>
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-fx-halo-${ring}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0.7" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </radialGradient>
      ))}
    </>
  );
}

export function ReactorBackground({ uid }: StyleLayerProps) {
  return (
    <>
      <circle r={R_MAX} fill={`url(#${uid}-fx-void)`} />
      {/* Containment fields: glow, crisp line and a turning electric shimmer. */}
      {[3, 2, 1, 0].map((i) => {
        const r = RING_OUTER[i] ?? R_MAX;
        const c = RING_COLOR_VAR[RINGS[i]!];
        return (
          <g
            key={i}
            fill="none"
            className="fx-field radar-intro-ring"
            style={{ "--ring-i": i } as CSSProperties}
          >
            <circle r={r} stroke={c} strokeWidth={6} strokeOpacity={0.12} />
            <circle r={r} stroke={c} strokeWidth={0.9} strokeOpacity={0.85} />
            {/* Refraction-like brightening as the shockwave crosses this field. */}
            <circle
              r={r}
              stroke="var(--fx-hot)"
              strokeWidth={2.2}
              opacity={0}
              className="radar-animation motion-reduce:hidden print:hidden"
            >
              <Kick begin={kickDelay(i)} peak={0.85} />
            </circle>
            <circle
              r={r}
              stroke="var(--fx-hot)"
              strokeWidth={1.1}
              strokeDasharray={`${2 + i} ${9 + i * 3} 0.6 ${6 + i}`}
              strokeLinecap="round"
              className="fx-shimmer"
              style={{ "--fx-dur": `${18 + i * 9}s` } as CSSProperties}
            />
          </g>
        );
      })}
      {/* Plasma core. */}
      <g className="fx-core">
        <circle r={46} fill={`url(#${uid}-fx-core)`} className="fx-core-pulse" />
        {SWIRL.map((s, i) => (
          <g
            key={i}
            className={`fx-swirl${s.rev ? " fx-rev" : ""}`}
            style={{ "--fx-dur": `${s.dur}s` } as CSSProperties}
          >
            <ellipse cx={s.dx} rx={s.rx} ry={s.ry} fill={`url(#${uid}-fx-blob)`} opacity={s.o} />
          </g>
        ))}
        <circle r={9} fill="var(--fx-hot)" opacity={0.9} className="fx-core-pulse" />
      </g>
    </>
  );
}

export function ReactorBlip({ uid, ring, r, active }: BlipShapeProps) {
  const c = RING_COLOR_VAR[ring];
  const i = ringIdx(ring);
  const s = r * 1.18;
  return (
    <g className={`radar-blip fx-cell${ring === "hold" ? " fx-unstable" : ""}`}>
      <circle
        r={r * (active ? 2.8 : 1.9)}
        fill={`url(#${uid}-fx-halo-${ring})`}
        className={`fx-cell-glow${active ? " fx-charged" : ""}`}
      />
      {/* Brightness kick as the shockwave passes this ring (behind the cell). */}
      <circle
        r={r * 2.2}
        fill={`url(#${uid}-fx-halo-${ring})`}
        opacity={0}
        className="radar-animation motion-reduce:hidden print:hidden"
      >
        <Kick begin={kickDelay(i)} peak={1} />
      </circle>
      <polygon
        points={hexPoints(s)}
        fill={c}
        stroke={`color-mix(in oklab, ${c} 50%, var(--fx-hot))`}
        strokeWidth={active ? 1.4 : 0.9}
        strokeLinejoin="round"
      />
      <polygon points={hexPoints(s)} fill={`url(#${uid}-fx-cell)`} />
    </g>
  );
}
