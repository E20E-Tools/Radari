import type { RadarSettings } from "@/lib/radar-types";

type ColorTheme = NonNullable<RadarSettings["colorTheme"]>;
type FontTheme = NonNullable<RadarSettings["fontTheme"]>;

/**
 * Appearance picks (colour theme + font) are saved from the top of the settings
 * screen. Only those two keys change — size, branding, footer and sign-in
 * settings keep whatever is currently stored.
 */
export function withAppearance(
  settings: RadarSettings,
  appearance: { colorTheme: ColorTheme; fontTheme: FontTheme },
): RadarSettings {
  return { ...settings, colorTheme: appearance.colorTheme, fontTheme: appearance.fontTheme };
}

/**
 * Layout edits (radar size, quadrants) keep the saved appearance untouched.
 */
export function withLayout(settings: RadarSettings, size: number): RadarSettings {
  return { ...settings, size };
}

/** Radar style + indicator defaults; every other stored key is preserved. */
export function withRadarLook(
  settings: RadarSettings,
  look: Pick<RadarSettings, "radarStyle" | "radarIndicators"> &
    Partial<Pick<RadarSettings, "detailStyle">>,
): RadarSettings {
  return {
    ...settings,
    radarStyle: look.radarStyle,
    radarIndicators: look.radarIndicators,
    ...(look.detailStyle ? { detailStyle: look.detailStyle } : {}),
  };
}
