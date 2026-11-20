import type { RadarStyleRenderer } from "./types";
import {
  ReactorBackground,
  ReactorBlip,
  ReactorDefs,
  ReactorLabel,
  ReactorOverlay,
} from "./reactor-parts";

/** Fusion Reactor: plasma core, containment fields, shockwaves and energy cells (drawing in reactor-parts). */
export const reactorStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "fx-ring-label sig-track",
  sectorLineOpacity: 0.45,
  Defs: (p) => <ReactorDefs {...p} />,
  Background: (p) => <ReactorBackground {...p} />,
  Overlay: (p) => <ReactorOverlay {...p} />,
  Blip: (p) => <ReactorBlip {...p} />,
  QuadrantLabel: (p) => <ReactorLabel {...p} />,
};
