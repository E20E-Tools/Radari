import type { RadarStyleId } from "@/lib/radar-style";
import { pulseStyle } from "./pulse";
import { neonStyle } from "./neon";
import { glassStyle } from "./glass";
import { constellationStyle } from "./constellation";
import { blueprintStyle } from "./blueprint";
import { strataStyle } from "./strata";
import { warpStyle } from "./warp";
import { missionStyle } from "./mission";
import { galacticStyle } from "./galactic";
import { cityStyle } from "./city";
import { tobeStyle } from "./tobe";
import { chronosStyle } from "./chronos";
import { mosaicStyle } from "./mosaic";
import { reactorStyle } from "./reactor";
import { fabricStyle } from "./fabric";
import { dopplerStyle } from "./doppler";
import type { RadarStyleRenderer } from "./types";

export const RADAR_STYLE_RENDERERS: Record<RadarStyleId, RadarStyleRenderer> = {
  pulse: pulseStyle,
  neon: neonStyle,
  glass: glassStyle,
  constellation: constellationStyle,
  blueprint: blueprintStyle,
  strata: strataStyle,
  warp: warpStyle,
  mission: missionStyle,
  galactic: galacticStyle,
  city: cityStyle,
  tobe: tobeStyle,
  chronos: chronosStyle,
  mosaic: mosaicStyle,
  reactor: reactorStyle,
  fabric: fabricStyle,
  doppler: dopplerStyle,
};
export type { RadarStyleRenderer } from "./types";
