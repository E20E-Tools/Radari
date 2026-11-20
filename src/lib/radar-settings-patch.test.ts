import { describe, expect, it } from "vitest";
import { withAppearance, withLayout } from "./radar-settings-patch";
import type { RadarSettings } from "./radar-types";

const stored: RadarSettings = {
  title: "Tech Radar",
  titleAr: "رادار التقنية",
  logo: "",
  size: 120,
  colorTheme: "classic",
  fontTheme: "modern",
  footerFirst: "E20E",
  ssoEnabled: true,
};

describe("withAppearance", () => {
  it("changes only the theme and font, keeping size and branding", () => {
    const next = withAppearance(stored, { colorTheme: "hub", fontTheme: "hub" });
    expect(next.colorTheme).toBe("hub");
    expect(next.fontTheme).toBe("hub");
    expect(next.size).toBe(120);
    expect(next.title).toBe("Tech Radar");
    expect(next.titleAr).toBe("رادار التقنية");
    expect(next.footerFirst).toBe("E20E");
    expect(next.ssoEnabled).toBe(true);
  });

  it("does not mutate the settings it was given", () => {
    withAppearance(stored, { colorTheme: "rose", fontTheme: "mono" });
    expect(stored.colorTheme).toBe("classic");
    expect(stored.fontTheme).toBe("modern");
  });
});

describe("withLayout", () => {
  it("changes the radar size and keeps the saved appearance", () => {
    const next = withLayout(stored, 90);
    expect(next.size).toBe(90);
    expect(next.colorTheme).toBe("classic");
    expect(next.fontTheme).toBe("modern");
    expect(next.title).toBe("Tech Radar");
  });
});
