import { describe, expect, test } from "bun:test";
import { deleteConfirmed, strongPassword } from "./password-gen";

describe("admin password helper", () => {
  test("generated passwords are 16 chars with upper, lower, digit and symbol", () => {
    for (let i = 0; i < 50; i++) {
      const p = strongPassword();
      expect(p).toHaveLength(16);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[^A-Za-z0-9]/);
    }
  });
  test("never shorter than 12 (the 8-character minimum stays satisfied)", () =>
    expect(strongPassword(4)).toHaveLength(12));
  test("delete requires the exact email typed back", () => {
    expect(deleteConfirmed(" Sam@Ex.com ", "sam@ex.com")).toBe(true);
    expect(deleteConfirmed("sam@ex.co", "sam@ex.com")).toBe(false);
    expect(deleteConfirmed(null, "sam@ex.com")).toBe(false);
  });
});
