import type { RadarStyleRenderer } from "./types";
import {
  ChronosBackground,
  ChronosBlip,
  ChronosDefs,
  ChronosOverlay,
  DialLabel,
} from "./chronos-parts";

/** Chronos Evolution: precision clock dials, a gold second hand and momentum trails (drawing in chronos-parts). */
export const chronosStyle: RadarStyleRenderer = {
  echo: true,
  ringLabelClass: "ch-ring-label sig-track",
  sectorLineOpacity: 0.5,
  Defs: (p) => <ChronosDefs {...p} />,
  Background: (p) => <ChronosBackground {...p} />,
  Overlay: (p) => <ChronosOverlay {...p} />,
  Blip: (p) => <ChronosBlip {...p} />,
  QuadrantLabel: (p) => <DialLabel {...p} />,
};
