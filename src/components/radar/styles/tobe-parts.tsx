import { RINGS, RING_COLOR_VAR, type Category, type RingId } from "@/lib/radar-types";
import { R_MAX, RING_OUTER } from "@/lib/radar-geometry";
import { f, pt, sectorPath } from "./tobe-geometry";

/** The vivid To-Be layer: quadrant gradients and solid glowing rings. */
export function Realised({ uid, categories }: { uid: string; categories: Category[] }) {
  const n = Math.max(1, categories.length);
  return (
    <>
      <circle r={R_MAX} fill={`url(#${uid}-tobe-grad)`} opacity={0.16} />
      {categories.map((c, i) => (
        <path
          key={c.id}
          d={sectorPath(i, n)}
          fill={`var(--dq-${(i % 4) + 1}, var(--color-primary))`}
          opacity={0.34}
        />
      ))}
      {[3, 2, 1, 0].map((i) => (
        <g key={i} fill="none">
          <circle
            r={RING_OUTER[i]}
            stroke={RING_COLOR_VAR[RINGS[i]!]}
            strokeWidth={6}
            strokeOpacity={0.22}
          />
          <circle r={RING_OUTER[i]} stroke={RING_COLOR_VAR[RINGS[i]!]} strokeWidth={2} />
        </g>
      ))}
    </>
  );
}

export function Gem({ uid, ring, r }: { uid: string; ring: RingId; r: number }) {
  const c = RING_COLOR_VAR[ring];
  const s = r * 1.1;
  const oct = Array.from({ length: 8 }, (_, k) =>
    pt(22.5 + k * 45, s)
      .map(f)
      .join(","),
  ).join(" ");
  return (
    <>
      <circle r={r * 2.1} fill={`url(#${uid}-tobe-halo-${ring})`} />
      <polygon
        points={oct}
        fill={c}
        stroke={`color-mix(in oklab, ${c} 55%, white)`}
        strokeWidth={0.7}
      />
      {/* Top facet highlight. */}
      <polygon
        points={`${f(-s * 0.38)},${f(-s * 0.92)} ${f(s * 0.38)},${f(-s * 0.92)} ${f(s * 0.55)},${f(-s * 0.58)} ${f(-s * 0.55)},${f(-s * 0.58)}`}
        fill="white"
        opacity={0.22}
      />
    </>
  );
}
