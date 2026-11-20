import type { ComponentType, ReactNode } from "react";
import type { DesignThemeId } from "@/lib/design-theme";
import type { StageData, StageDecorProps } from "./stage-context";
import { StrataDecor } from "./StrataDecor";
import { WarpDecor, WarpOuter } from "./WarpDecor";
import { MissionDecor, MissionOuter } from "./MissionDecor";
import { GalacticDecor } from "./GalacticDecor";
import { CityDecor } from "./CityDecor";
import { ToBeDecor, ToBeOuter } from "./ToBeDecor";
import { ChronosDecor, ChronosOuter } from "./ChronosDecor";
import { MosaicDecor } from "./MosaicDecor";
import { ReactorDecor, ReactorOuter } from "./ReactorDecor";
import { FabricDecor } from "./FabricDecor";
import { DopplerDecor, DopplerOuter } from "./DopplerDecor";

/** Per-Signature-theme stage pieces. Decor = aligned with the SVG; Outer = layout around the chart. */
export interface StageEntry {
  Decor?: ComponentType<StageDecorProps>;
  Outer?: ComponentType<{ data: StageData | null; children: ReactNode }>;
  /** Strata, City: radar tilts in 3D (with a 3D/2D toggle). */
  tilt?: boolean;
}

export const STAGE_REGISTRY: Partial<Record<DesignThemeId, StageEntry>> = {
  strata: { Decor: StrataDecor, tilt: true },
  warp: { Decor: WarpDecor, Outer: WarpOuter },
  mission: { Decor: MissionDecor, Outer: MissionOuter },
  galactic: { Decor: GalacticDecor },
  city: { Decor: CityDecor, tilt: true },
  tobe: { Decor: ToBeDecor, Outer: ToBeOuter },
  chronos: { Decor: ChronosDecor, Outer: ChronosOuter },
  mosaic: { Decor: MosaicDecor },
  reactor: { Decor: ReactorDecor, Outer: ReactorOuter },
  fabric: { Decor: FabricDecor },
  doppler: { Decor: DopplerDecor, Outer: DopplerOuter },
};
