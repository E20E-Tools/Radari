import { describe, expect, test } from "bun:test";
import type { RadarSettings } from "@/lib/radar-types";
import {
  applySiteLook,
  isDefaultSiteStyle,
  siteLookFrom,
  validateSiteLook,
  withDefaultSiteStyle,
} from "./site-look";

const stored = {
  title: "Tech Radar",
  size: 640,
  navMenu: [{ id: "x" }],
  colorTheme: "emerald",
  fontTheme: "hub",
  radarStyle: "neon",
} as unknown as RadarSettings;

describe("site look", () => {
  test("night mode saves independently from design, palette and Settings style", () => {
    const original = siteLookFrom(stored);
    const out = applySiteLook(stored, { ...original, siteMode: "dark" });
    expect(out.siteMode).toBe("dark");
    expect(out.colorTheme).toBe("emerald");
    expect(out.designTheme).toBe(original.designTheme);
    expect(out.settingsStyle).toBe(original.settingsStyle);
    expect(siteLookFrom(out).siteMode).toBe("dark");
    expect(withDefaultSiteStyle(siteLookFrom(out)).siteMode).toBe("auto");
  });
  test("Settings design saves with the site look and resets without changing its theme", () => {
    const look = {
      ...siteLookFrom(stored),
      settingsStyle: "ocean" as const,
      designTheme: "mission" as const,
    };
    const out = applySiteLook(stored, look);
    expect(out.settingsStyle).toBe("ocean");
    expect(out.designTheme).toBe("mission");
    expect(siteLookFrom(out).settingsStyle).toBe("ocean");
    expect(withDefaultSiteStyle(look).settingsStyle).toBe("classic");
  });
  test("Mission Control is persisted by the shared site Save", () => {
    const out = applySiteLook(stored, { ...siteLookFrom(stored), designTheme: "mission" });
    expect(out.designTheme).toBe("mission");
    expect(siteLookFrom(out).designTheme).toBe("mission");
    expect(withDefaultSiteStyle(siteLookFrom(out)).designTheme).toBe("classic");
  });
  test("one save writes palette, font, radar, details and brand together and keeps other keys", () => {
    const look = {
      ...siteLookFrom(stored),
      title: "  New name ",
      colorTheme: "rose" as const,
      fontTheme: "mono" as const,
      radarStyle: "glass" as const,
      detailStyle: "bento" as const,
    };
    const out = applySiteLook(stored, look) as RadarSettings & { size: number; navMenu: unknown };
    expect(out.title).toBe("New name");
    expect(out.colorTheme).toBe("rose");
    expect(out.fontTheme).toBe("mono");
    expect(out.radarStyle).toBe("glass");
    expect(out.detailStyle).toBe("bento");
    expect(out.size).toBe(640);
    expect(out.navMenu).toEqual([{ id: "x" }]);
  });

  test("English name and both footer names are required", () => {
    expect(validateSiteLook({ ...siteLookFrom(stored), title: "  " })).toBe(
      "English name and both footer names are required.",
    );
  });

  test("text fields are limited to 80 characters", () => {
    expect(validateSiteLook({ ...siteLookFrom(stored), titleAr: "a".repeat(81) })).toBe(
      "Maximum 80 characters per field.",
    );
  });

  test("footer links must be https or empty", () => {
    const look = siteLookFrom(stored);
    expect(validateSiteLook({ ...look, footerFirstUrl: "http://e20e.tools" })).toMatch(/https/);
    expect(validateSiteLook({ ...look, footerFirstUrl: "" })).toBeNull();
  });

  test("style reset puts palette, font and radar back but keeps the brand", () => {
    const reset = withDefaultSiteStyle({ ...siteLookFrom(stored), title: "Kept" });
    expect(reset.colorTheme).toBe("classic");
    expect(reset.fontTheme).toBe("modern");
    expect(reset.radarStyle).toBe("pulse");
    expect(reset.title).toBe("Kept");
    expect(isDefaultSiteStyle(reset)).toBe(true);
    expect(isDefaultSiteStyle(siteLookFrom(stored))).toBe(false);
  });
});
