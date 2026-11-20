import { describe, expect, test } from "bun:test";
import { applySiteLook, parseHiddenThemes, siteLookFrom } from "./site-look";
import type { RadarSettings } from "./radar-types";

describe("hidden design themes", () => {
  test("keeps valid unique ids and never hides Classic", () => {
    expect(parseHiddenThemes(["orbit", "orbit", "classic", "nope", 3])).toEqual(["orbit"]);
    expect(parseHiddenThemes(undefined)).toEqual([]);
  });

  test("saving drops the active theme from the removed list", () => {
    const settings = { title: "Radar", logo: "", designTheme: "orbit" } as RadarSettings;
    const look = { ...siteLookFrom(settings), hiddenDesignThemes: ["orbit", "warp"] as const };
    const saved = applySiteLook(settings, {
      ...look,
      hiddenDesignThemes: [...look.hiddenDesignThemes],
    });
    expect(saved.hiddenDesignThemes).toEqual(["warp"]);
    expect(siteLookFrom(saved).hiddenDesignThemes).toEqual(["warp"]);
  });
});
