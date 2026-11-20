import { useMemo } from "react";
import { constellationLinks } from "./geometry";
import type { StyleLayerProps } from "./types";

const MAX_PULSES = 24;

/** Constellation links between nearby blips, with travelling pulses. */
export function Links({ uid, blips }: StyleLayerProps) {
  const links = useMemo(() => constellationLinks(blips), [blips]);
  return (
    <g aria-hidden="true" className="pointer-events-none">
      {links.map(([a, b]) => (
        <line
          key={`${a.item.id}-${b.item.id}`}
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="var(--color-primary)"
          strokeOpacity={0.35}
          strokeWidth={0.7}
        />
      ))}
      <g className="radar-fx print:hidden" filter={`url(#${uid}-glow)`}>
        {links.slice(0, MAX_PULSES).map(([a, b], i) => (
          <line
            key={`p-${a.item.id}-${b.item.id}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            pathLength={100}
            stroke="var(--color-primary)"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeDasharray="4 196"
            className="radar-fx-flow"
            style={{ animationDelay: `${(i * 0.73) % 6}s` }}
          />
        ))}
      </g>
    </g>
  );
}
