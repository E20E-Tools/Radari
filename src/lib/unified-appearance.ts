import type { RadarSettings } from "./radar-types";
import type { Theme } from "./theme";
import { DEFAULT_PREFS, designThemeMeta, isDesignThemeId, type DesignPrefs } from "./design-theme";

/** The existing site palette determines its mode, identically for every audience. */
export function savedSiteMode(
  colorTheme: RadarSettings["colorTheme"],
  designTheme?: unknown,
  siteMode?: unknown,
): Theme {
  if (siteMode === "light" || siteMode === "dark") return siteMode;
  if (isDesignThemeId(designTheme) && designTheme !== "classic")
    return designThemeMeta(designTheme).bestIn === "light" || designTheme === "neural"
      ? "light"
      : "dark";
  return colorTheme === "hub" ? "light" : "dark";
}

export function savedSiteDesign(settings: Pick<RadarSettings, "designTheme">): DesignPrefs {
  return {
    ...DEFAULT_PREFS,
    theme: isDesignThemeId(settings.designTheme) ? settings.designTheme : "classic",
  };
}
