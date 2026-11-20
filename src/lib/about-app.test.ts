import { describe, expect, test } from "bun:test";
import { aboutInfo, validateAbout, withAbout } from "./about-app";
import type { RadarSettings } from "./radar-types";

const settings: RadarSettings = {
  title: "Radar",
  titleAr: "",
  logo: "/brand/logo-abcdefgh.png",
  ssoDomain: "private.invalid",
};
describe("About settings", () => {
  test("never invents an application release number", () => {
    expect(aboutInfo(settings).version).toBe("");
  });
  test("uses configured developer attribution", () => {
    expect(
      aboutInfo({ ...settings, footerFirst: "Team A", footerSecond: "Team B" }).developers,
    ).toBe("Team A & Team B");
  });
  test("explicit empty updates override defaults", () => {
    expect(
      aboutInfo({ ...settings, about: { version: "1.2", developers: "Team", updates: "" } })
        .updates,
    ).toBe("");
  });
  test("About save preserves logo, private settings and input object", () => {
    const result = withAbout(settings, {
      version: " 1.2 ",
      developers: " Team ",
      updates: " One\nTwo ",
    });
    expect(result.about).toEqual({ version: "1.2", developers: "Team", updates: "One\nTwo" });
    expect(result.logo).toBe(settings.logo);
    expect(result.ssoDomain).toBe("private.invalid");
    expect(settings.about).toBeUndefined();
  });
  test("rejects oversized draft values instead of silently saving truncated data", () => {
    expect(validateAbout({ version: "x".repeat(41), developers: "", updates: "" })).not.toBeNull();
    expect(
      validateAbout({ version: "1.2", developers: "x".repeat(501), updates: "" }),
    ).not.toBeNull();
    expect(
      validateAbout({ version: "1.2", developers: "Team", updates: "x".repeat(3001) }),
    ).not.toBeNull();
    expect(validateAbout({ version: "1.2", developers: "Team", updates: "Update" })).toBeNull();
  });
});
