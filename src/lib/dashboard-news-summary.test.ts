import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Rule (Khaled, 2026-10-31): the "Changed since edition" option is hidden from the
// team dashboard, while the general news summary stays exactly as it is.
describe("dashboard hides 'Changed since edition', news summary kept", () => {
  const dashboard = readFileSync("src/routes/_authenticated/dashboard_.technologies.tsx", "utf8");
  const home = readFileSync("src/routes/index.tsx", "utf8");

  it("dashboard filter panel offers no 'Changed since edition' option", () => {
    expect(dashboard).not.toContain('check("changedEdition"');
    expect(dashboard).not.toContain("Changed since edition");
  });

  it("dashboard keeps every other filter option", () => {
    for (const key of ["unassigned", "overdue", "newlyAdded", "archived"]) {
      expect(dashboard).toContain(`check("${key}"`);
    }
  });

  it("home page still shows the general news summary", () => {
    expect(home).toContain("RadarChangeBanner");
    expect(home).toContain("<RadarChangeBanner />");
  });
});
