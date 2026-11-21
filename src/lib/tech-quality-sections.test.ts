import { expect, test } from "bun:test";
import { completenessBySection } from "./tech-quality";

test("groups by section, sorts least complete first and counts key gaps", () => {
  const rows = completenessBySection([
    {
      quadrant: "tools",
      techChampion: "Ana",
      license: "MIT",
      nextReviewDate: "2027-01-01",
      securityStatus: "Approved",
    },
    { quadrant: "tools", license: "MIT" },
    { quadrant: "data" },
  ]);
  expect(rows.map((r) => r.id)).toEqual(["data", "tools"]);
  const tools = rows.find((r) => r.id === "tools")!;
  expect(tools.count).toBe(2);
  expect(tools.missing).toEqual({ owner: 1, licence: 0, review: 1, security: 1 });
  expect(rows[0]!.percent).toBe(0);
});
