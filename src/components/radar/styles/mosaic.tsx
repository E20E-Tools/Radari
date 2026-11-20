import type { RadarStyleRenderer } from "./types";
import {
  MosaicBackground,
  MosaicBlip,
  MosaicDefs,
  MosaicOverlay,
  OrnateLabel,
} from "./mosaic-parts";

/** Vision Mosaic: girih line-work bands, a turning shamsa and 8-point star blips (drawing in mosaic-parts). */
export const mosaicStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "vm-ring-label",
  sectorLineOpacity: 0.55,
  Defs: (p) => <MosaicDefs {...p} />,
  Background: (p) => <MosaicBackground {...p} />,
  Overlay: (p) => <MosaicOverlay {...p} />,
  Blip: (p) => <MosaicBlip {...p} />,
  QuadrantLabel: (p) => <OrnateLabel {...p} />,
};
