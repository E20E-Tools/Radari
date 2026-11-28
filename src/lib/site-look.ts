import {
  parseGovcomLayout,
  parseTechPageLayout,
  type GovcomLayout,
  type TechPageLayout,
} from "@/lib/page-layouts";
import {
  DEFAULT_REQUESTS_LAYOUT,
  parseRequestsLayout,
  type RequestsLayout,
} from "./requests-layout";
import { DEFAULT_GOVCOM_PARTS, parseGovcomParts, type GovcomParts } from "./govcom-parts";
import { DEFAULT_REPORTS_VIEWS, parseReportsViews, type ReportsViews } from "./reports-views";
import { FOOTER_DEFAULTS, safeFooterUrl } from "@/lib/footer-links";
import { aboutInfo, validateAbout, withAbout, type AboutInfo } from "@/lib/about-app";
import { withAppearance, withRadarLook } from "@/lib/radar-settings-patch";
import { DEFAULT_RADAR_STYLE, parseRadarStyle, type RadarStyleId } from "@/lib/radar-style";
import { DEFAULT_DETAIL_STYLE, parseSiteDetailStyle, type DetailStyleId } from "@/lib/detail-style";
import {
  DEFAULT_INDICATORS,
  parseIndicatorSettings,
  type IndicatorSettings,
} from "@/lib/radar-indicators";
import type { RadarSettings } from "@/lib/radar-types";
import { isDesignThemeId, type DesignThemeId } from "./design-theme";
import { parseSettingsStyle, type SettingsStyleId } from "./settings-style";
import { isLoginStyle, resolveLoginStyle, type LoginStyle } from "./login-style";

/**
 * Site-wide look (admin, stored in settings): identity, footer, About, colour
 * palette, font, default radar/details styles and indicators. One draft and one
 * write so the parts never overwrite each other.
 */
export type ColorTheme = NonNullable<RadarSettings["colorTheme"]>;
export type FontTheme = NonNullable<RadarSettings["fontTheme"]>;

export const DEFAULT_COLOR_THEME: ColorTheme = "classic";
export const DEFAULT_FONT_THEME: FontTheme = "modern";
export const SITE_TEXT_MAX = 80;
export const SITE_URL_MAX = 300;

export const COLOR_THEMES: { id: ColorTheme; name: string; description: string }[] = [
  {
    id: "classic",
    name: "Classic",
    description: "Original blue-grey surfaces with neutral accents and multicolour rings.",
  },
  { id: "emerald", name: "Emerald", description: "Emerald accents on subtly green surfaces." },
  { id: "rose", name: "Rose", description: "Rose accents on subtly pink surfaces." },
  { id: "graphite", name: "Graphite", description: "Neutral grey with monochrome accents." },
  {
    id: "hub",
    name: "E20E Hub",
    description: "Warm cream surfaces with near-black accents.",
  },
];

/** `sample` is the heading family, used only to draw the picker sample. */
export const FONT_THEMES: { id: FontTheme; name: string; description: string; sample: string }[] = [
  {
    id: "modern",
    name: "Modern",
    description: "Space Grotesk headings, DM Sans body.",
    sample: '"Space Grotesk", ui-sans-serif',
  },
  {
    id: "classic",
    name: "Classic",
    description: "Georgia serif headings, system body.",
    sample: 'Georgia, "Times New Roman", serif',
  },
  {
    id: "rounded",
    name: "Rounded",
    description: "Nunito throughout — soft and friendly.",
    sample: '"Nunito", ui-sans-serif',
  },
  {
    id: "mono",
    name: "Mono",
    description: "IBM Plex Mono — technical typewriter feel.",
    sample: '"IBM Plex Mono", ui-monospace',
  },
  {
    id: "elegant",
    name: "Elegant",
    description: "Playfair Display headings, DM Sans body.",
    sample: '"Playfair Display", Georgia, serif',
  },
  {
    id: "hub",
    name: "E20E Hub",
    description: "Alexandria headings with Geist body — rounded and open.",
    sample: '"Alexandria", "Geist", ui-sans-serif',
  },
];

export interface SiteLook {
  loginStyle: LoginStyle;
  title: string;
  titleAr: string;
  logo: string;
  arabicEnabled: boolean;
  footerPrefix: string;
  footerFirst: string;
  footerSecond: string;
  footerFirstUrl: string;
  footerSecondUrl: string;
  about: AboutInfo;
  colorTheme: ColorTheme;
  designTheme: DesignThemeId;
  hiddenDesignThemes: DesignThemeId[];
  siteMode: "auto" | "light" | "dark";
  settingsStyle: SettingsStyleId;
  fontTheme: FontTheme;
  radarStyle: RadarStyleId;
  detailStyle: DetailStyleId;
  techPageLayout: TechPageLayout;
  govcomLayout: GovcomLayout;
  requestsLayout: RequestsLayout;
  govcomParts: GovcomParts;
  reportsViews: ReportsViews;
  indicators: IndicatorSettings;
}

/** Valid, unique theme ids; Classic is the fallback theme and can never be removed. */
export function parseHiddenThemes(v: unknown): DesignThemeId[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter(isDesignThemeId))].filter((id) => id !== "classic");
}

export function siteLookFrom(s: RadarSettings): SiteLook {
  return {
    loginStyle: resolveLoginStyle(s.loginStyle),
    title: s.title ?? "",
    titleAr: s.titleAr ?? "",
    logo: s.logo ?? "",
    arabicEnabled: s.arabicEnabled !== false,
    footerPrefix: s.footerPrefix ?? FOOTER_DEFAULTS.prefix,
    footerFirst: s.footerFirst ?? "E20E.Tools",
    footerSecond: s.footerSecond ?? "DT.Guide",
    footerFirstUrl: s.footerFirstUrl ?? FOOTER_DEFAULTS.firstUrl,
    footerSecondUrl: s.footerSecondUrl ?? FOOTER_DEFAULTS.secondUrl,
    about: aboutInfo(s),
    colorTheme: s.colorTheme ?? DEFAULT_COLOR_THEME,
    designTheme: isDesignThemeId(s.designTheme) ? s.designTheme : "classic",
    hiddenDesignThemes: parseHiddenThemes(s.hiddenDesignThemes),
    siteMode: s.siteMode === "light" || s.siteMode === "dark" ? s.siteMode : "auto",
    settingsStyle: parseSettingsStyle(s.settingsStyle),
    fontTheme: s.fontTheme ?? DEFAULT_FONT_THEME,
    radarStyle: parseRadarStyle(s.radarStyle),
    detailStyle: parseSiteDetailStyle(s.detailStyle),
    techPageLayout: parseTechPageLayout(s.techPageLayout),
    govcomLayout: parseGovcomLayout(s.govcomLayout),
    requestsLayout: parseRequestsLayout(s.requestsLayout),
    govcomParts: parseGovcomParts(s.govcomParts),
    reportsViews: parseReportsViews(s.reportsViews),
    indicators: parseIndicatorSettings(s.radarIndicators),
  };
}

const TEXT_KEYS = ["title", "titleAr", "footerPrefix", "footerFirst", "footerSecond"] as const;
const URL_KEYS = ["footerFirstUrl", "footerSecondUrl"] as const;

function trimmed(l: SiteLook): SiteLook {
  const out = { ...l };
  for (const k of [...TEXT_KEYS, ...URL_KEYS]) out[k] = l[k].trim();
  return out;
}

/** First problem that blocks saving, or null. */
export function validateSiteLook(look: SiteLook): string | null {
  if (!isLoginStyle(look.loginStyle)) return "Choose a valid sign-in screen design.";
  const l = trimmed(look);
  if (!l.title || !l.footerFirst || !l.footerSecond)
    return "English name and both footer names are required.";
  if (TEXT_KEYS.some((k) => l[k].length > SITE_TEXT_MAX))
    return `Maximum ${SITE_TEXT_MAX} characters per field.`;
  if (URL_KEYS.some((k) => l[k] !== "" && (l[k].length > SITE_URL_MAX || !safeFooterUrl(l[k]))))
    return "Footer links must be full https:// addresses (or left empty for no link).";
  return validateAbout(l.about);
}

/** Writes every site look key into settings; all other stored keys are kept. */
export function applySiteLook(settings: RadarSettings, look: SiteLook): RadarSettings {
  const l = trimmed(look);
  const base: RadarSettings = {
    ...settings,
    loginStyle: resolveLoginStyle(l.loginStyle),
    title: l.title,
    titleAr: l.titleAr,
    logo: l.logo,
    arabicEnabled: l.arabicEnabled,
    designTheme: l.designTheme,
    hiddenDesignThemes: parseHiddenThemes(l.hiddenDesignThemes).filter(
      (id) => id !== l.designTheme,
    ),
    siteMode: l.siteMode,
    settingsStyle: l.settingsStyle,
    footerPrefix: l.footerPrefix,
    footerFirst: l.footerFirst,
    footerSecond: l.footerSecond,
    footerFirstUrl: l.footerFirstUrl,
    footerSecondUrl: l.footerSecondUrl,
    techPageLayout: l.techPageLayout,
    govcomLayout: l.govcomLayout,
    requestsLayout: parseRequestsLayout(l.requestsLayout),
    govcomParts: parseGovcomParts(l.govcomParts),
    reportsViews: parseReportsViews(l.reportsViews),
  };
  return withRadarLook(
    withAppearance(withAbout(base, l.about), { colorTheme: l.colorTheme, fontTheme: l.fontTheme }),
    { radarStyle: l.radarStyle, radarIndicators: l.indicators, detailStyle: l.detailStyle },
  );
}

/** Style defaults (palette, font, radar, details, indicators); brand and About untouched. */
export function withDefaultSiteStyle(l: SiteLook): SiteLook {
  return {
    ...l,
    loginStyle: "radar",
    colorTheme: DEFAULT_COLOR_THEME,
    designTheme: "classic",
    siteMode: "auto",
    settingsStyle: "classic",
    fontTheme: DEFAULT_FONT_THEME,
    radarStyle: DEFAULT_RADAR_STYLE,
    detailStyle: DEFAULT_DETAIL_STYLE,
    techPageLayout: "classic",
    govcomLayout: "classic",
    requestsLayout: { ...DEFAULT_REQUESTS_LAYOUT },
    govcomParts: { ...DEFAULT_GOVCOM_PARTS },
    reportsViews: { ...DEFAULT_REPORTS_VIEWS },
    indicators: { ...DEFAULT_INDICATORS },
  };
}

export function isDefaultSiteStyle(l: SiteLook): boolean {
  return JSON.stringify(withDefaultSiteStyle(l)) === JSON.stringify(l);
}
