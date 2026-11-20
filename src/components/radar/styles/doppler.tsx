import type { RadarStyleRenderer } from "./types";
import {
  DopplerBackground,
  DopplerBlip,
  DopplerDefs,
  DopplerLabel,
  DopplerOverlay,
} from "./doppler-parts";

/** Tech Doppler: weather-radar scope, sweep-revealed density heatmap and radar-return blips. */
export const dopplerStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "dp-ring-label sig-track",
  sectorLineOpacity: 0.35,
  Defs: (p) => <DopplerDefs {...p} />,
  Background: (p) => <DopplerBackground {...p} />,
  Overlay: (p) => <DopplerOverlay {...p} />,
  Blip: (p) => <DopplerBlip {...p} />,
  QuadrantLabel: (p) => <DopplerLabel {...p} />,
};
