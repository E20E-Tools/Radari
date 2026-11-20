import { pairedRadarStyle, useDesignPrefs } from "@/lib/design-theme";
import { useRadarStore } from "@/lib/radar-store";
import { parseIndicatorSettings, type IndicatorSettings } from "@/lib/radar-indicators";
import { resolveRadarStyle, type RadarStyleId } from "@/lib/radar-style";

/** Active radar style: personal choice → Signature theme pairing → site default → Pulse. Visual only. */
export function useRadarStyle(): RadarStyleId {
  const prefs = useDesignPrefs();
  const { settings } = useRadarStore();
  return resolveRadarStyle(prefs.radarStyle, settings.radarStyle, pairedRadarStyle(prefs.theme));
}

export function useSiteIndicators(): IndicatorSettings {
  const { settings } = useRadarStore();
  return parseIndicatorSettings(settings.radarIndicators);
}
