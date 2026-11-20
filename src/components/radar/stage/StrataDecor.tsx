import { VB } from "@/lib/radar-geometry";
import type { StageDecorProps } from "./stage-context";

/** Business on top (right under the radar) down to Technology at the base. */
const LAYERS = [
  { en: "Business", hue: "var(--strata-l1)" },
  { en: "Data", hue: "var(--strata-l2)" },
  { en: "Application", hue: "var(--strata-l3)" },
  { en: "Technology", hue: "var(--strata-l4)" },
];
const MAX_BEAMS = 40;

const pctX = (x: number) => `${(((x - VB.x) / VB.w) * 100).toFixed(3)}%`;
const pctY = (y: number) => `${(((y - VB.y) / VB.h) * 100).toFixed(3)}%`;

/**
 * Architecture Strata: four translucent layer discs stacked beneath the tilted
 * radar, with light beams from each Adopt blip down through the layers.
 * Lives inside the 3D wrap so it shares the radar's perspective.
 */
export function StrataDecor({ layer, blips }: StageDecorProps) {
  if (layer !== "back") return null;
  const adopt = blips.filter((b) => b.item.ring === "adopt").slice(0, MAX_BEAMS);
  return (
    <div className="radar-stage-decor strata-layers" aria-hidden="true">
      {LAYERS.map((l, k) => (
        <div
          key={l.en}
          className="strata-disc"
          style={
            {
              "--k": k + 1,
              "--hue": l.hue,
              width: `${(76.19 * (0.95 - k * 0.075)).toFixed(2)}%`,
            } as React.CSSProperties
          }
        >
          <div className="strata-disc-spin" />
          <span className="strata-disc-label" lang={"en"}>
            {l.en}
          </span>
        </div>
      ))}
      {adopt.map((b) => (
        <span key={b.item.id} className="strata-beam" style={{ left: pctX(b.x), top: pctY(b.y) }} />
      ))}
    </div>
  );
}
