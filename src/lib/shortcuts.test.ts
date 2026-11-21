import { describe, expect, test } from "bun:test";
import { shortcutFor } from "./shortcuts";

describe("shortcutFor", () => {
  test("single keys", () => {
    expect(shortcutFor("?", null)).toEqual({ kind: "help" });
    expect(shortcutFor("/", null)).toEqual({ kind: "search" });
    expect(shortcutFor("n", null)?.kind).toBe("go");
  });
  test("g then a letter navigates", () => {
    expect(shortcutFor("t", "g")).toEqual({ kind: "go", to: "/technologies" });
    expect(shortcutFor("R", "g")).toEqual({ kind: "go", to: "/" });
  });
  test("unknown keys and lone letters do nothing", () => {
    expect(shortcutFor("t", null)).toBeNull();
    expect(shortcutFor("x", "g")).toBeNull();
    expect(shortcutFor("g", null)).toBeNull();
  });
});
