import { describe, expect, test } from "bun:test";
import {
  DESIGN_THEMES,
  PRE_PAINT_SCRIPT,
  SIGNATURE_THEME_IDS,
  hasStage3d,
  isSignatureTheme,
  pairedRadarStyle,
  parsePrefs,
} from "./design-theme";
import { RADAR_STYLE_IDS } from "./radar-style";

describe("design theme preferences", () => {
  test("defaults to Classic with animations on at medium", () => {
    expect(parsePrefs(null)).toEqual({
      theme: "classic",
      motion: true,
      level: "medium",
      radarStyle: "site",
      detailStyle: "site",
      stage3d: true,
    });
  });
  test("invalid stored theme falls back to Classic", () => {
    expect(parsePrefs('{"theme":"evil"}').theme).toBe("classic");
    expect(parsePrefs("not json").theme).toBe("classic");
  });
  test("invalid intensity falls back to medium", () => {
    expect(parsePrefs('{"level":"extreme"}').level).toBe("medium");
  });
  test("keeps a valid saved choice", () => {
    expect(parsePrefs('{"theme":"orbit","motion":false,"level":"high"}')).toEqual({
      theme: "orbit",
      motion: false,
      level: "high",
      radarStyle: "site",
      detailStyle: "site",
      stage3d: true,
    });
  });
  test("keeps Classic and the five original themes, then adds Signature themes", () => {
    expect(DESIGN_THEMES.map((t) => t.id)).toEqual([
      "classic",
      "quantum",
      "circuit",
      "holo",
      "neural",
      "orbit",
      "strata",
      "warp",
      "mission",
      "galactic",
      "city",
      "tobe",
      "chronos",
      "mosaic",
      "reactor",
      "fabric",
      "doppler",
    ]);
    expect(PRE_PAINT_SCRIPT).toContain("data-design-theme");
  });
  test("only the Signature themes are flagged Signature", () => {
    expect(SIGNATURE_THEME_IDS).toEqual([
      "strata",
      "warp",
      "mission",
      "galactic",
      "city",
      "tobe",
      "chronos",
      "mosaic",
      "reactor",
      "fabric",
      "doppler",
    ]);
    expect(isSignatureTheme("chronos")).toBe(true);
    expect(isSignatureTheme("mosaic")).toBe(true);
    expect(isSignatureTheme("reactor")).toBe(true);
    expect(isSignatureTheme("galactic")).toBe(true);
    expect(isSignatureTheme("tobe")).toBe(true);
    expect(isSignatureTheme("orbit")).toBe(false);
    expect(isSignatureTheme("classic")).toBe(false);
    expect(isSignatureTheme("warp")).toBe(true);
  });
  test("each Signature theme pairs with its own registered radar style", () => {
    expect(pairedRadarStyle("strata")).toBe("strata");
    expect(pairedRadarStyle("warp")).toBe("warp");
    expect(pairedRadarStyle("mission")).toBe("mission");
    expect(pairedRadarStyle("galactic")).toBe("galactic");
    expect(pairedRadarStyle("city")).toBe("city");
    expect(pairedRadarStyle("tobe")).toBe("tobe");
    expect(pairedRadarStyle("chronos")).toBe("chronos");
    expect(pairedRadarStyle("mosaic")).toBe("mosaic");
    expect(pairedRadarStyle("reactor")).toBe("reactor");
    expect(pairedRadarStyle("fabric")).toBe("fabric");
    expect(pairedRadarStyle("doppler")).toBe("doppler");
    expect(pairedRadarStyle("quantum")).toBeNull();
    for (const id of SIGNATURE_THEME_IDS) {
      expect(RADAR_STYLE_IDS).toContain(pairedRadarStyle(id)!);
    }
  });
  test("legacy Signature themes still parse, but pre-paint follows the shared site look", () => {
    expect(parsePrefs('{"theme":"mission"}').theme).toBe("mission");
    expect(parsePrefs('{"theme":"strata","stage3d":false}').stage3d).toBe(false);
    expect(parsePrefs('{"stage3d":"yes"}').stage3d).toBe(true);
    expect(PRE_PAINT_SCRIPT).toContain("data-design-signature");
  });
  test("unknown or retired theme ids fall back to Classic", () => {
    expect(parsePrefs('{"theme":"galaxy"}').theme).toBe("classic");
    expect(parsePrefs('{"theme":"transform"}').theme).toBe("classic");
    expect(parsePrefs('{"theme":42}').theme).toBe("classic");
    expect(parsePrefs("not json").theme).toBe("classic");
    expect(parsePrefs('{"theme":"city"}').theme).toBe("city");
    expect(parsePrefs('{"theme":"chrono"}').theme).toBe("classic");
    expect(parsePrefs('{"theme":"fusion"}').theme).toBe("classic");
    expect(parsePrefs('{"theme":"weather"}').theme).toBe("classic");
    expect(parsePrefs('{"theme":"Fabric"}').theme).toBe("classic");
    for (const id of ["chronos", "mosaic", "reactor", "fabric", "doppler"]) {
      expect(parsePrefs(`{"theme":"${id}"}`).theme).toBe(id);
    }
  });
  test("only Strata and City tilt the radar in 3D", () => {
    expect(DESIGN_THEMES.filter((t) => hasStage3d(t.id)).map((t) => t.id)).toEqual([
      "strata",
      "city",
    ]);
  });
  test("every theme has an English name and description", () => {
    for (const t of DESIGN_THEMES) {
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(0);
    }
  });
  test("every Signature theme has a metaphor and a best-mode hint", () => {
    for (const t of DESIGN_THEMES.filter((m) => m.signature)) {
      expect(t.metaphor?.length).toBeGreaterThan(0);
      expect(["dark", "light", "both"]).toContain(t.bestIn);
    }
  });
});
