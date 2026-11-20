import { describe, expect, test } from "bun:test";
import { DESIGN_THEMES, SIGNATURE_THEME_IDS, hasStage3d } from "@/lib/design-theme";
import { RADAR_STYLE_IDS } from "@/lib/radar-style";
import { RADAR_STYLE_RENDERERS } from "@/components/radar/styles";
import { STAGE_REGISTRY } from "./registry";
import { coreOutput } from "@/lib/radar-energy";

describe("Signature theme registries", () => {
  test("every radar style id has a renderer with all five layers", () => {
    for (const id of RADAR_STYLE_IDS) {
      const r = RADAR_STYLE_RENDERERS[id];
      expect(r).toBeDefined();
      for (const k of ["Defs", "Background", "Overlay", "Blip", "QuadrantLabel"] as const) {
        expect(typeof r[k]).toBe("function");
      }
    }
  });
  test("every Signature theme has stage decor and a paired renderer", () => {
    for (const id of SIGNATURE_THEME_IDS) {
      expect(STAGE_REGISTRY[id]?.Decor).toBeDefined();
      const meta = DESIGN_THEMES.find((t) => t.id === id)!;
      expect(meta.radarStyle).toBeDefined();
      expect(RADAR_STYLE_RENDERERS[meta.radarStyle!]).toBeDefined();
    }
  });
  test("the stage tilts exactly for the themes marked 3D", () => {
    for (const id of SIGNATURE_THEME_IDS) {
      expect(Boolean(STAGE_REGISTRY[id]?.tilt)).toBe(hasStage3d(id));
    }
  });
  test("Fusion core output is the whole-percent Adopt + Trial share", () => {
    const b = (ring: string) => ({ item: { ring } }) as never;
    expect(coreOutput([])).toBe(0);
    expect(coreOutput([b("adopt"), b("trial"), b("assess")])).toBe(67);
    expect(coreOutput([b("hold"), b("assess")])).toBe(0);
  });
});
