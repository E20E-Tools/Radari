import { useEffect, useReducer, useRef } from "react";
import type { RadarStyleId } from "@/lib/radar-style";
import { pulseStyle } from "./pulse";
import type { RadarStyleRenderer } from "./types";

/**
 * Radar styles for RadarChart, loaded on demand so the start-up bundle carries only the default
 * (Pulse). The saved style is known only after the settings load, so the server and the first
 * client render both draw Pulse anyway; the chosen style follows once its file arrives. The
 * Appearance picker and the registry test keep the synchronous `RADAR_STYLE_RENDERERS`.
 */
const LOADERS: Record<RadarStyleId, () => Promise<RadarStyleRenderer>> = {
  pulse: () => Promise.resolve(pulseStyle),
  neon: () => import("./neon").then((m) => m.neonStyle),
  glass: () => import("./glass").then((m) => m.glassStyle),
  constellation: () => import("./constellation").then((m) => m.constellationStyle),
  blueprint: () => import("./blueprint").then((m) => m.blueprintStyle),
  strata: () => import("./strata").then((m) => m.strataStyle),
  warp: () => import("./warp").then((m) => m.warpStyle),
  mission: () => import("./mission").then((m) => m.missionStyle),
  galactic: () => import("./galactic").then((m) => m.galacticStyle),
  city: () => import("./city").then((m) => m.cityStyle),
  tobe: () => import("./tobe").then((m) => m.tobeStyle),
  chronos: () => import("./chronos").then((m) => m.chronosStyle),
  mosaic: () => import("./mosaic").then((m) => m.mosaicStyle),
  reactor: () => import("./reactor").then((m) => m.reactorStyle),
  fabric: () => import("./fabric").then((m) => m.fabricStyle),
  doppler: () => import("./doppler").then((m) => m.dopplerStyle),
};

const loaded = new Map<RadarStyleId, RadarStyleRenderer>([["pulse", pulseStyle]]);

export function loadRadarStyle(id: RadarStyleId): Promise<RadarStyleRenderer> {
  const ready = loaded.get(id);
  if (ready) return Promise.resolve(ready);
  return LOADERS[id]().then((style) => {
    loaded.set(id, style);
    return style;
  });
}

/**
 * The renderer for `id`. While its file loads, the chart keeps drawing the style it showed
 * before (Pulse on first load), so the radar never disappears or flashes empty.
 */
export function useRadarStyleRenderer(id: RadarStyleId): RadarStyleRenderer {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const ready = loaded.get(id);
  const shown = useRef<RadarStyleRenderer>(ready ?? pulseStyle);
  if (ready) shown.current = ready;
  useEffect(() => {
    if (loaded.has(id)) return;
    let live = true;
    loadRadarStyle(id).then(
      () => live && rerender(),
      // Offline or a stale build: keep the style already on screen.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [id]);
  return shown.current;
}
