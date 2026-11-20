import { createContext, useContext, type ComponentType } from "react";
import type { Category } from "@/lib/radar-types";
import type { PlottedBlip } from "@/lib/radar-geometry";
import type { IndicatorKind } from "@/lib/radar-indicators";
import type { DesignThemeId } from "@/lib/design-theme";

/** What the chart reports to its stage (visual only). */
export interface StageData {
  blips: PlottedBlip[];
  hover: PlottedBlip | null;
  counts: Record<IndicatorKind, number>;
  categories: Category[];
  /** Visible indicator kinds per blip id (same rules as the blip markers). */
  kinds: ReadonlyMap<string, readonly IndicatorKind[]>;
}

/** Decor drawn in the chart's own box, aligned with the SVG (same viewBox maths). */
export interface StageDecorProps extends StageData {
  layer: "back" | "front";
}

export interface RadarStageValue {
  theme: DesignThemeId;
  Decor: ComponentType<StageDecorProps> | null;
  report: (d: StageData) => void;
  /** Mission: telemetry panels beside (true) or below (false) the radar. */
  wide: boolean;
  /** Motion allowed (switch on, no reduced-motion request). */
  motion: boolean;
}

export const RadarStageContext = createContext<RadarStageValue | null>(null);

/** Null outside a Signature stage (every radar except the home one, and Classic). */
export function useRadarStage() {
  return useContext(RadarStageContext);
}
