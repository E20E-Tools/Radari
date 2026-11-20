import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import type { PlottedBlip } from "@/lib/radar-geometry";
import type { Category } from "@/lib/radar-types";
import type { IndicatorKind } from "@/lib/radar-indicators";
import { azimuthDeg, stormWatch } from "@/lib/radar-doppler";
import { useRadarStage, type StageData, type StageDecorProps } from "./stage-context";

/**
 * Doppler console: concentration legend, storm-watch quadrant and the live
 * range/azimuth readout of the hovered technology (decorative, aria-hidden).
 * The reticle and storm cell are drawn by the radar style under the labels.
 */
function Console({
  blips,
  kinds,
  categories,
  hover,
  inline,
}: {
  blips: PlottedBlip[];
  kinds: ReadonlyMap<string, readonly IndicatorKind[]>;
  categories: Category[];
  hover: PlottedBlip | null;
  inline?: boolean;
}) {
  const { t } = useI18n();
  const q = stormWatch(
    blips,
    kinds,
    categories.map((c) => c.id),
  );
  const cat = categories.find((c) => c.id === q);
  const name = cat ? cat.name : null;
  const az = hover ? String(azimuthDeg(hover.x, hover.y)).padStart(3, "0") : "---";
  const ring = hover ? t(`ring.${hover.item.ring}` as never) : "—";
  return (
    <div
      className={`radar-stage-decor dp-legend${inline ? " dp-legend-inline" : ""}`}
      aria-hidden="true"
    >
      <span className={`dp-readout${hover ? " dp-readout-on" : ""}`} dir="ltr">
        {`RING: ${ring} · AZ ${az}°`}
      </span>
      <span className="dp-legend-k">{"Concentration"}</span>
      <span className="dp-legend-bar" />
      <span className="dp-legend-ends">
        <span>{"Low"}</span>
        <span>{"High"}</span>
      </span>
      {name && (
        <span className="dp-watch">
          <span className="dp-watch-k">{"Storm watch"}</span>
          <span className="dp-watch-v">{name}</span>
        </span>
      )}
    </div>
  );
}

/** Wide stages: console in the chart's free bottom corner. */
export function DopplerDecor({ layer, hover, blips, kinds, categories }: StageDecorProps) {
  const stage = useRadarStage();
  if (layer !== "front" || !stage?.wide || blips.length === 0) return null;
  return <Console blips={blips} kinds={kinds} categories={categories} hover={hover} />;
}

/** Narrow stages: console below the radar. */
export function DopplerOuter({ data, children }: { data: StageData | null; children: ReactNode }) {
  const stage = useRadarStage();
  return (
    <>
      {children}
      {!stage?.wide && data && data.blips.length > 0 && (
        <Console
          blips={data.blips}
          kinds={data.kinds}
          categories={data.categories}
          hover={data.hover}
          inline
        />
      )}
    </>
  );
}
