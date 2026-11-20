import { describe, expect, test } from "bun:test";
import { savedSiteDesign, savedSiteMode } from "./unified-appearance";
import { DEFAULT_PREFS, PRE_PAINT_SCRIPT } from "./design-theme";

describe("saved site appearance for everyone", () => {
  test("night mode overrides light designs without changing the selected theme", () => {
    expect(savedSiteMode("hub", "tobe", "dark")).toBe("dark");
    expect(savedSiteDesign({ designTheme: "tobe" }).theme).toBe("tobe");
  });
  test("light mode overrides dark designs and automatic mode preserves the current look", () => {
    expect(savedSiteMode("hub", "mission", "light")).toBe("light");
    expect(savedSiteMode("hub", "classic", "auto")).toBe("light");
    expect(savedSiteMode("hub", "classic", "invalid")).toBe("light");
  });
  test("saved Mission Control applies for accounts and guests with its dark mode", () => {
    expect(savedSiteDesign({ designTheme: "mission" }).theme).toBe("mission");
    expect(savedSiteMode("hub", "mission")).toBe("dark");
    expect(savedSiteMode("hub", "tobe")).toBe("light");
  });
  test("E20E Hub uses the same light mode for all accounts and visitors", () => {
    expect(savedSiteMode("hub")).toBe("light");
    expect(savedSiteMode("emerald")).toBe("dark");
  });
  test("old browser themes cannot override the saved site look before paint", () => {
    const attrs = new Map<string, string>();
    const document = {
      documentElement: {
        setAttribute: (key: string, value: string) => attrs.set(key, value),
        removeAttribute: (key: string) => attrs.delete(key),
      },
    };
    const localStorage = { getItem: () => '{"theme":"mission","motion":false}' };
    new Function("document", "localStorage", PRE_PAINT_SCRIPT)(document, localStorage);
    expect(attrs.get("data-design-theme")).toBe("classic");
    expect(attrs.has("data-design-signature")).toBe(false);
    expect(DEFAULT_PREFS.radarStyle).toBe("site");
    expect(DEFAULT_PREFS.detailStyle).toBe("site");
  });
  test("the pre-paint script runs once per page load, so client navigation keeps the site theme", () => {
    const attrs = new Map<string, string>();
    const document = {
      documentElement: {
        setAttribute: (key: string, value: string) => attrs.set(key, value),
        removeAttribute: (key: string) => attrs.delete(key),
      },
    };
    const window = {} as Record<string, unknown>;
    const run = () => new Function("document", "window", PRE_PAINT_SCRIPT)(document, window);
    run();
    expect(attrs.get("data-design-theme")).toBe("classic");
    attrs.set("data-design-theme", "mission"); // the saved site theme, applied after hydration
    run(); // head scripts re-rendered on navigation
    expect(attrs.get("data-design-theme")).toBe("mission");
  });
});
