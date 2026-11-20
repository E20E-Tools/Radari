import { describe, expect, test } from "bun:test";
import { canEnterHome, isGuestEntryEnabled } from "./guest-access";

describe("guest entry", () => {
  test("preserves guest entry for settings saved before the switch existed", () => {
    expect(isGuestEntryEnabled(undefined)).toBe(true);
    expect(isGuestEntryEnabled(true)).toBe(true);
  });
  test("disabling guest entry blocks an already-entered guest", () => {
    expect(isGuestEntryEnabled(false)).toBe(false);
    expect(canEnterHome(false, true, false)).toBe(false);
    expect(canEnterHome(false, true, true)).toBe(true);
  });
  test("signed-in users can enter regardless of guest entry", () => {
    expect(canEnterHome(true, false, false)).toBe(true);
  });
});
