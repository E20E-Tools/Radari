import { useMemo, type CSSProperties } from "react";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart } from "@/lib/radar-geometry";
import { fabricMesh, filamentPath } from "@/lib/radar-fabric";
import { fitLabel, labelRoom, labelStyle, seeded } from "./geometry";
import type { BlipShapeProps, QuadrantLabelProps, StyleLayerProps } from "./types";
const THREADS = 40;
const MAX_PACKETS = 110;

/**
 * Static woven threads (SVG): spirals from the rim to the centre. They carry
 * the look in previews, print and reduced motion; on the home stage the live
 * canvas thread field (FabricDecor) flows behind them.
 */
const THREAD_PATHS = (() => {
  const rnd = seeded(THREADS * 2, 23);
  return Array.from({ length: THREADS }, (_, k) => {
    const th0 = (k / THREADS) * Math.PI * 2 + rnd[k]! * 0.12;
    const swirl = 0.75 + rnd[k + THREADS]! * 0.5;
    const pts: string[] = [];
    for (let r = R_MAX + 4; r >= 6; r -= 7) {
      const th = th0 + swirl * (1 - r / R_MAX) + 0.07 * Math.sin(r * 0.05 + k);
      pts.push(`${(Math.cos(th) * r).toFixed(1)},${(Math.sin(th) * r).toFixed(1)}`);
    }
    return `M${pts.join(" L")}`;
  });
})();

export function FabricDefs({ uid }: { uid: string }) {
  return (
    <>
      {/* Journey colour by radius: value (centre) ← flow ← fabric (rim). */}
      <radialGradient
        id={`${uid}-fb-thread`}
        gradientUnits="userSpaceOnUse"
        cx={0}
        cy={0}
        r={R_MAX}
      >
        <stop offset="0%" stopColor="var(--fb-c)" />
        <stop offset="50%" stopColor="var(--fb-b)" />
        <stop offset="100%" stopColor="var(--fb-a)" />
      </radialGradient>
      <radialGradient id={`${uid}-fb-value`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stopColor="var(--fb-c)" stopOpacity="0.55" />
        <stop offset="100%" stopColor="var(--fb-c)" stopOpacity="0" />
      </radialGradient>
      {RINGS.map((ring) => (
        <radialGradient key={ring} id={`${uid}-fb-halo-${ring}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0.6" />
          <stop offset="100%" stopColor={RING_COLOR_VAR[ring]} stopOpacity="0" />
        </radialGradient>
      ))}
    </>
  );
}

export function FabricBackground({ uid, categories }: StyleLayerProps) {
  const n = Math.max(1, categories.length);
  return (
    <>
      <circle r={R_MAX} fill="var(--fb-b)" fillOpacity="var(--fb-disc-alpha)" />
      <g
        fill="none"
        stroke={`url(#${uid}-fb-thread)`}
        strokeWidth={0.7}
        strokeLinecap="round"
        className="fb-threads"
      >
        {THREAD_PATHS.map((d, k) => (
          <path
            key={k}
            d={d}
            strokeDasharray="5 9"
            className="fb-thread"
            style={{ "--d": `${-((k * 0.31) % 2.4)}s` } as CSSProperties}
          />
        ))}
      </g>
      {/* Woven ring bands: three interlaced strands per boundary. */}
      {[3, 2, 1, 0].map((i) => {
        const r = RING_OUTER[i] ?? R_MAX;
        return (
          <g
            key={i}
            fill="none"
            className="fb-band radar-intro-ring"
            style={{ "--ring-i": i } as CSSProperties}
          >
            <circle r={r} stroke={RING_COLOR_VAR[RINGS[i]!]} strokeOpacity={0.2} strokeWidth={7} />
            <circle r={r - 2.6} stroke="var(--fb-a)" strokeWidth={0.7} strokeDasharray="7 3" />
            <circle
              r={r}
              stroke={RING_COLOR_VAR[RINGS[i]!]}
              strokeWidth={1}
              strokeDasharray="3 2"
              strokeOpacity={0.9}
            />
            <circle
              r={r + 2.6}
              stroke="var(--fb-b)"
              strokeWidth={0.7}
              strokeDasharray="3 7"
              strokeDashoffset={5}
            />
          </g>
        );
      })}
      {/* Seams: stitched sector boundaries where the threads change hue. */}
      <g stroke="var(--fb-seam)" strokeWidth={1.2} strokeDasharray="1.4 3.6" strokeLinecap="round">
        {categories.map((c, i) => {
          const a = (sectorStart(i, n) * Math.PI) / 180;
          return (
            <line
              key={c.id}
              x1={Math.cos(a) * 14}
              y1={Math.sin(a) * 14}
              x2={Math.cos(a) * R_MAX}
              y2={Math.sin(a) * R_MAX}
            />
          );
        })}
      </g>
      <circle r={34} fill={`url(#${uid}-fb-value)`} className="fb-value" />
    </>
  );
}

/** Mesh filaments between nearby nodes, with data packets flowing toward the centre. */
export function FabricOverlay({ blips, hoverId }: StyleLayerProps) {
  const edges = useMemo(
    () =>
      fabricMesh(blips).map(([a, b]) => {
        // Packets travel toward value: from the outer node to the inner one.
        const [from, to] = Math.hypot(a.x, a.y) >= Math.hypot(b.x, b.y) ? [a, b] : [b, a];
        return { key: `${from.item.id}|${to.item.id}`, from, to, d: filamentPath(from, to) };
      }),
    [blips],
  );
  const step = Math.max(1, Math.ceil(edges.length / MAX_PACKETS));
  const hot = hoverId
    ? edges.filter((e) => e.from.item.id === hoverId || e.to.item.id === hoverId)
    : [];
  return (
    <g aria-hidden="true" className="pointer-events-none">
      <g fill="none" stroke="var(--fb-b)" strokeWidth={0.7} strokeOpacity={0.5} className="fb-mesh">
        {edges.map((e, i) => (
          <path
            key={e.key}
            d={e.d}
            pathLength={1}
            className="fb-filament"
            style={{ "--i": i % 24 } as CSSProperties}
          />
        ))}
      </g>
      <g
        fill="var(--fb-c)"
        className="fb-packets radar-animation motion-reduce:hidden print:hidden"
      >
        {edges.map((e, i) =>
          i % step ? null : (
            <circle key={e.key} r={1.3}>
              <animateMotion
                dur={`${(2.6 + (i % 5) * 0.45).toFixed(2)}s`}
                begin={`${-((i * 0.53) % 2.6).toFixed(2)}s`}
                repeatCount="indefinite"
                path={e.d}
              />
            </circle>
          ),
        )}
      </g>
      {hot.length > 0 && (
        <g key={hoverId} className="fb-hot">
          {hot.map((e) => {
            const other = e.from.item.id === hoverId ? e.to : e.from;
            const self = e.from.item.id === hoverId ? e.from : e.to;
            const toward = filamentPath(other, self);
            return (
              <g key={e.key}>
                <path
                  d={e.d}
                  fill="none"
                  stroke="var(--fb-c)"
                  strokeWidth={3.2}
                  strokeOpacity={0.22}
                />
                <path d={e.d} fill="none" stroke="var(--fb-c)" strokeWidth={1.1} />
                {/* Packets accelerate toward the hovered node. */}
                <g className="radar-animation motion-reduce:hidden print:hidden" fill="var(--fb-c)">
                  {[0, 0.3, 0.6].map((o) => (
                    <circle key={o} r={1.7}>
                      <animateMotion
                        dur="0.9s"
                        begin={`${-o}s`}
                        repeatCount="indefinite"
                        path={toward}
                      />
                    </circle>
                  ))}
                </g>
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
}

export function FabricBlip({ uid, ring, r, active }: BlipShapeProps) {
  const c = RING_COLOR_VAR[ring];
  return (
    <g className="radar-blip fb-node">
      <circle r={r * (active ? 2.6 : 2)} fill={`url(#${uid}-fb-halo-${ring})`} />
      {/* Loom shuttle: a dashed ring turning around the node. */}
      <circle
        r={r * 1.45}
        fill="none"
        stroke={active ? "var(--fb-c)" : c}
        strokeWidth={active ? 1.3 : 0.9}
        strokeDasharray="2.4 2"
        className={`fb-shuttle${active ? " fb-shuttle-hot" : ""}`}
      />
      <circle r={r} fill={c} stroke="var(--fb-rim)" strokeWidth={active ? 1.4 : 0.8} />
    </g>
  );
}

export function FabricLabel({ x, y, anchor, label, active, k = 1 }: QuadrantLabelProps) {
  const room = labelRoom(x, anchor) - 4;
  const shown = fitLabel(label, room, 7.2 * k);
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
      className={`${"fb-qlabel"} text-[11px] font-semibold ${active ? "underline" : ""}`}
      style={labelStyle(11, k, active)}
      fill="var(--color-foreground)"
    >
      {shown !== label && <title>{label}</title>}
      {shown}
    </text>
  );
}
