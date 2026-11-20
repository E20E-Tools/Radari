import { useMemo, type CSSProperties } from "react";
import { VB } from "@/lib/radar-geometry";
import type { RingId } from "@/lib/radar-types";
import { blipIntroDelays } from "@/lib/radar-motion";
import type { StageDecorProps } from "./stage-context";

/** Tower height (in stage units) by ring: Adopt towers stand tallest in the centre. */
const HEIGHT: Record<RingId, number> = { adopt: 10, trial: 7, assess: 4.6, hold: 3 };
const MAX_TOWERS = 140;

const pctX = (x: number) => `${(((x - VB.x) / VB.w) * 100).toFixed(3)}%`;
const pctY = (y: number) => `${(((y - VB.y) / VB.h) * 100).toFixed(3)}%`;

/**
 * Digital Twin City: light towers rising out of the tilted radar (3D only, back
 * layer inside the tilt wrap so they share its perspective; hidden when flat)
 * and a holographic beam under the hovered building (front layer, transient,
 * between the building and its info tag). Click-through throughout.
 */
export function CityDecor({ layer, blips, hover, kinds }: StageDecorProps) {
  const delays = useMemo(() => blipIntroDelays(blips), [blips]);
  if (layer === "front") {
    // Holographic beam under the hovered building, pointing to the floating info tag.
    if (!hover) return null;
    return (
      <svg
        viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}
        className="radar-stage-decor sig-svg city-holo"
        aria-hidden="true"
      >
        <g key={hover.item.id} transform={`translate(${hover.x} ${hover.y})`}>
          <path d="M-6,-10 L-3.5,-19 H3.5 L6,-10 Z" className="city-holo-beam" />
        </g>
      </svg>
    );
  }
  return (
    <div className="radar-stage-decor city-towers" aria-hidden="true">
      {blips.slice(0, MAX_TOWERS).map((b) => {
        const k = kinds.get(b.item.id) ?? [];
        const state = k.includes("new")
          ? " city-tower-new"
          : k.includes("moved-in")
            ? " city-tower-up"
            : k.includes("moved-out")
              ? " city-tower-out"
              : "";
        const lit = hover?.item.id === b.item.id ? " city-tower-lit" : "";
        return (
          <span
            key={b.item.id}
            className={`city-tower city-tower-${b.item.ring}${state}${lit}`}
            style={
              {
                left: pctX(b.x),
                top: pctY(b.y),
                "--h": HEIGHT[b.item.ring],
                "--tc": `var(--ring-${b.item.ring})`,
                "--intro-delay": `${delays.get(b.item.id) ?? 0}ms`,
              } as CSSProperties
            }
          >
            <span className="city-tower-beam">
              <span className="city-tower-roof" />
            </span>
          </span>
        );
      })}
    </div>
  );
}
