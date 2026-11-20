import { describe, expect, test } from "bun:test";
import { fitRadarHeight } from "./useFitRadarWidth";

describe("home radar fit", () => {
  test("is 10% smaller than the full height below the header when there is room", () => {
    // 1000 - 60 - 32 = 908 → 90% = 817.2
    expect(
      fitRadarHeight({ viewportH: 1000, headerH: 60, cardTop: 0, chrome: 0, scale: 1 }),
    ).toBeCloseTo(817.2);
  });
  test("never taller than the room below the filters, so no scrolling is needed", () => {
    // room = 900 - 170 - 16 - 50 = 664 < 90% of (900-60-32)=727.2
    expect(
      fitRadarHeight({ viewportH: 900, headerH: 60, cardTop: 170, chrome: 50, scale: 1 }),
    ).toBe(664);
  });
  test("admin size percentage still scales the fit", () => {
    expect(
      fitRadarHeight({ viewportH: 900, headerH: 60, cardTop: 170, chrome: 50, scale: 0.5 }),
    ).toBe(332);
  });
});
