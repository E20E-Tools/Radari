import type { RadarSettings } from "@/lib/radar-types";

export interface AboutInfo {
  version: string;
  developers: string;
  updates: string;
}

export const ABOUT_LIMITS = { version: 40, developers: 500, updates: 3000 } as const;
export const ABOUT_UPDATES = [
  "AI placement suggestions use technology details and compare with AI Suggest.",
  "Human review reminders and visible AI attempt results.",
  "Updated Settings, technology details and the English Help booklet.",
].join("\n");

export function aboutInfo(settings: RadarSettings): AboutInfo {
  const source = settings.about;
  const text = (key: keyof AboutInfo, fallback: string) =>
    typeof source?.[key] === "string" ? source[key].trim().slice(0, ABOUT_LIMITS[key]) : fallback;
  return {
    version: text("version", ""),
    developers: text(
      "developers",
      `${settings.footerFirst || "E20E.Tools"} & ${settings.footerSecond || "DT.Guide"}`,
    ),
    updates: text("updates", ABOUT_UPDATES),
  };
}

export function validateAbout(info: AboutInfo): string | null {
  for (const key of Object.keys(ABOUT_LIMITS) as (keyof AboutInfo)[]) {
    if (info[key].length > ABOUT_LIMITS[key])
      return `${key[0]?.toUpperCase()}${key.slice(1)}: maximum ${ABOUT_LIMITS[key]} characters.`;
  }
  return null;
}

/** Preserve all unrelated settings; only explicit Save commits the About draft. */
export function withAbout(settings: RadarSettings, info: AboutInfo): RadarSettings {
  return {
    ...settings,
    about: {
      version: info.version.trim(),
      developers: info.developers.trim(),
      updates: info.updates.trim(),
    },
  };
}
