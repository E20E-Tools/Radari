import { useDesignPrefs } from "@/lib/design-theme";
import { useRadarStore } from "@/lib/radar-store";
import { resolveDetailStyle } from "@/lib/detail-style";

/** Active details layout: personal choice → site default → Classic. Visual only. */
export function useDetailStyle() {
  const prefs = useDesignPrefs();
  const { settings } = useRadarStore();
  return resolveDetailStyle(prefs.detailStyle, settings.detailStyle);
}
