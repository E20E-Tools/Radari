import { describe, expect, test } from "bun:test";
import { SETTINGS_STYLES, SETTINGS_STYLE_IDS, parseSettingsStyle } from "./settings-style";

describe("Settings style", () => {
  test("offers exactly six styles, Classic Neutral first and default", () => {
    expect(SETTINGS_STYLE_IDS.length).toBe(6);
    expect(SETTINGS_STYLES.map((s) => s.id)).toEqual([...SETTINGS_STYLE_IDS]);
    expect(parseSettingsStyle(undefined)).toBe("classic");
  });
  test("unknown stored values fall back to the default", () => {
    expect(parseSettingsStyle("ocean")).toBe("ocean");
    expect(parseSettingsStyle("neon")).toBe("classic");
  });
});
