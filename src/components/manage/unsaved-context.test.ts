import { describe, expect, test } from "bun:test";
import { keepsFormsMounted, saveControlsState as state } from "./unsaved-context";

const at = (section: string, tab?: string) => ({
  pathname: "/manage",
  search: tab ? { section, tab } : { section },
});
describe("Settings leave guard", () => {
  test("same section and tab keeps forms mounted", () => {
    expect(keepsFormsMounted(at("ai", "budget"), at("ai", "budget"))).toBe(true);
  });
  test("a tab change in the same section unmounts the dirty form", () => {
    expect(keepsFormsMounted(at("ai", "budget"), at("ai", "usage"))).toBe(false);
  });
  test("a section change is guarded", () => {
    expect(keepsFormsMounted(at("sign-in"), at("teams"))).toBe(false);
  });
  test("leaving Settings is guarded", () => {
    expect(keepsFormsMounted(at("sign-in"), { pathname: "/", search: {} })).toBe(false);
  });
});

describe("section Save/Discard controls", () => {
  const f = (dirty: boolean, guardOnly = false, busy = false) => ({
    dirty,
    guardOnly,
    busy,
    save: async () => true,
    discard: () => {},
  });
  test("hidden without savable forms", () => {
    expect(state([]).show).toBe(false);
    expect(state([f(true, true)]).show).toBe(false);
  });
  test("shown but disabled when nothing changed", () => {
    expect(state([f(false)])).toEqual({ show: true, dirty: false, busy: false });
  });
  test("enabled when a savable form differs; guard-only edits don't enable Save", () => {
    expect(state([f(true)]).dirty).toBe(true);
    expect(state([f(false), f(true, true)]).dirty).toBe(false);
  });
  test("busy while a dirty form saves", () => {
    expect(state([f(true, false, true)]).busy).toBe(true);
  });
});
