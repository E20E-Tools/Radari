import { expect, test } from "bun:test";
import { effectiveMode, parsePersonalMode } from "./personal-mode";

test("every visitor can explicitly turn night mode on and off", () => {
  expect(effectiveMode("light", "dark")).toBe("dark");
  expect(effectiveMode("dark", "light")).toBe("light");
});
test("absent or invalid personal choices keep the saved site mode", () => {
  expect(effectiveMode("dark", null)).toBe("dark");
  expect(effectiveMode("light", "legacy-theme")).toBe("light");
  expect(parsePersonalMode('{"theme":"dark"}')).toBeNull();
});
