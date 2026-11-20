import { VB } from "@/lib/radar-geometry";
import type { StageDecorProps } from "./stage-context";

const MAX_LINKS = 6;

/**
 * Galactic Core: when a star is hovered or focused, draw its orbit through the
 * ring and faint constellation lines to the nearest stars of the same quadrant.
 * Back layer only, so lines never cover blips or labels.
 */
export function GalacticDecor({ layer, hover, blips }: StageDecorProps) {
  if (layer !== "back" || !hover) return null;
  const orbit = Math.hypot(hover.x, hover.y);
  const mates = blips
    .filter((b) => b.item.quadrant === hover.item.quadrant && b.item.id !== hover.item.id)
    .map((b) => ({ b, d: Math.hypot(b.x - hover.x, b.y - hover.y) }))
    .sort((p, q) => p.d - q.d)
    .slice(0, MAX_LINKS);
  return (
    <svg
      viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}
      className="radar-stage-decor sig-svg"
      aria-hidden="true"
    >
      <g key={hover.item.id} className="gx-hover">
        <circle
          r={orbit}
          fill="none"
          stroke="var(--gx-dust)"
          strokeOpacity={0.75}
          strokeWidth={0.9}
          strokeDasharray="1.2 3.2"
          strokeLinecap="round"
          className="gx-orbit"
        />
        {mates.map(({ b }) => (
          <line
            key={b.item.id}
            x1={hover.x}
            y1={hover.y}
            x2={b.x}
            y2={b.y}
            stroke="var(--ring-adopt)"
            strokeOpacity={0.6}
            strokeWidth={0.8}
            className="gx-const-line"
          />
        ))}
      </g>
    </svg>
  );
}
