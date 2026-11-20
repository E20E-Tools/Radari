import { expect, test } from "bun:test";
import { isLoginStyle, resolveLoginStyle } from "./login-style";
import { applySiteLook, siteLookFrom, validateSiteLook, withDefaultSiteStyle } from "./site-look";
import type { RadarSettings } from "./radar-types";

for (const style of ["radar", "split", "glass", "minimal", "blueprint", "orbit"] as const) {
  test(`accepts and saves ${style} as a shared display setting`, () => {
    expect(isLoginStyle(style)).toBe(true);
    expect(resolveLoginStyle(style)).toBe(style);
    const settings: RadarSettings = { title: "Radar", titleAr: "", logo: "", ssoEnforced: true };
    const saved = applySiteLook(settings, { ...siteLookFrom(settings), loginStyle: style });
    expect(saved.loginStyle).toBe(style);
    expect(saved.ssoEnforced).toBe(true);
    expect(withDefaultSiteStyle(siteLookFrom(saved)).loginStyle).toBe("radar");
  });
}
test("unknown and missing login styles resolve to the unchanged radar default", () => {
  for (const value of [undefined, null, "unknown", "RADAR", {}, 3]) {
    expect(isLoginStyle(value)).toBe(false);
    expect(resolveLoginStyle(value)).toBe("radar");
  }
});
test("invalid draft style cannot be saved", () => {
  const draft = siteLookFrom({ title: "Radar", titleAr: "", logo: "" });
  expect(
    validateSiteLook({ ...draft, loginStyle: "invalid" as typeof draft.loginStyle }),
  ).not.toBeNull();
});
