import type { RadarStyleRenderer } from "./types";
import {
  FabricBackground,
  FabricBlip,
  FabricDefs,
  FabricLabel,
  FabricOverlay,
} from "./fabric-parts";

/** Data Fabric: woven thread bands, a node mesh with data packets and loom-shuttle nodes. */
export const fabricStyle: RadarStyleRenderer = {
  echo: false,
  ringLabelClass: "fb-ring-label sig-track",
  sectorLineOpacity: 0.25,
  Defs: (p) => <FabricDefs {...p} />,
  Background: (p) => <FabricBackground {...p} />,
  Overlay: (p) => <FabricOverlay {...p} />,
  Blip: (p) => <FabricBlip {...p} />,
  QuadrantLabel: (p) => <FabricLabel {...p} />,
};
