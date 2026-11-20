import { describe, expect, it } from "vitest";
import {
  RADAR_STYLES,
  SITE_RADAR_STYLES,
  parsePersonalRadarStyle,
  parseRadarStyle,
  resolveRadarStyle,
} from "./radar-style";
import { parsePrefs } from "./design-theme";

describe("radar style", () => {
  it("parses known ids and falls back to pulse", () => {
    expect(parseRadarStyle("neon")).toBe("neon");
    expect(parseRadarStyle("bogus")).toBe("pulse");
    expect(parseRadarStyle(undefined)).toBe("pulse");
  });
  it("personal choice wins, then site default, then pulse", () => {
    expect(resolveRadarStyle("glass", "neon")).toBe("glass");
    expect(resolveRadarStyle("site", "neon")).toBe("neon");
    expect(resolveRadarStyle("site", "bad")).toBe("pulse");
    expect(resolveRadarStyle(undefined, undefined)).toBe("pulse");
  });
  it("personal prefs default to site", () => {
    expect(parsePersonalRadarStyle("x")).toBe("site");
    expect(parsePrefs(null).radarStyle).toBe("site");
    expect(parsePrefs('{"radarStyle":"blueprint"}').radarStyle).toBe("blueprint");
    expect(parsePrefs('{"radarStyle":"nope","detailStyle":"<x>"}')).toMatchObject({
      radarStyle: "site",
      detailStyle: "site",
    });
  });
  it("a paired Signature theme style is used only when the personal choice is site", () => {
    expect(resolveRadarStyle("site", "neon", "mission")).toBe("mission");
    expect(resolveRadarStyle("glass", "neon", "mission")).toBe("glass");
    expect(resolveRadarStyle("site", "neon", null)).toBe("neon");
    expect(resolveRadarStyle("site", "neon", undefined)).toBe("neon");
  });
  it("site-wide choices exclude Signature styles; personal choices include them", () => {
    expect(SITE_RADAR_STYLES.map((s) => s.id)).toEqual([
      "pulse",
      "neon",
      "glass",
      "constellation",
      "blueprint",
    ]);
    expect(RADAR_STYLES.map((s) => s.id)).toContain("warp");
    expect(parsePersonalRadarStyle("strata")).toBe("strata");
    for (const id of [
      "galactic",
      "city",
      "tobe",
      "chronos",
      "mosaic",
      "reactor",
      "fabric",
      "doppler",
    ]) {
      expect(parsePersonalRadarStyle(id)).toBe(id);
      expect(SITE_RADAR_STYLES.map((s) => s.id)).not.toContain(id);
    }
  });
});
