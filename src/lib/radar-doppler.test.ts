import { describe, expect, test } from "bun:test";
import {
  azimuthDeg,
  contourPath,
  densityGrid,
  heatColor,
  heatWeight,
  stormCell,
  stormWatch,
} from "./radar-doppler";

const b = (id: string, quadrant: string, x: number, y: number) => ({
  x,
  y,
  item: { id, quadrant, ring: "trial" },
});

describe("Tech Doppler rules", () => {
  test("azimuth is a compass bearing: north 0°, east 90°, south 180°, west 270°", () => {
    expect(azimuthDeg(0, -10)).toBe(0);
    expect(azimuthDeg(10, 0)).toBe(90);
    expect(azimuthDeg(0, 10)).toBe(180);
    expect(azimuthDeg(-10, 0)).toBe(270);
  });
  test("new or moved technologies add turbulence (weight 1.7), others weigh 1", () => {
    expect(heatWeight(["new"])).toBe(1.7);
    expect(heatWeight(["moved-out"])).toBe(1.7);
    expect(heatWeight([])).toBe(1);
    expect(heatWeight(undefined)).toBe(1);
  });
  test("density peaks where technologies cluster", () => {
    const g = densityGrid(
      [b("a", "q", 100, 0), b("b", "q", 104, 0), b("c", "q", -100, 0)],
      undefined,
      62,
    );
    const at = (x: number) =>
      g.data[
        Math.floor(g.size / 2) * g.size + Math.floor(((x + g.extent) / (g.extent * 2)) * g.size)
      ]!;
    expect(at(102)).toBeGreaterThan(at(-100));
    expect(g.max).toBeGreaterThan(0);
    expect(contourPath(g, [0.5])).toContain("M");
  });
  test("the colour ramp runs blue → red", () => {
    expect(heatColor(0)).toEqual([30, 64, 175]);
    expect(heatColor(1)).toEqual([220, 38, 38]);
  });
  test("a storm cell chains same-quadrant neighbours and excludes other quadrants", () => {
    const blips = [
      b("a", "q1", 0, 0),
      b("b", "q1", 40, 0),
      b("c", "q1", 80, 0),
      b("d", "q2", 10, 0),
      b("e", "q1", 300, 0),
    ];
    expect(stormCell(blips, "a")!.ids.sort()).toEqual(["a", "b", "c"]);
    expect(stormCell(blips, "missing")).toBeNull();
  });
  test("storm watch names the quadrant with the highest weighted concentration", () => {
    const blips = [b("a", "q1", 0, 0), b("b", "q1", 0, 0), b("c", "q2", 0, 0), b("d", "q2", 0, 0)];
    expect(stormWatch(blips, undefined, ["q1", "q2"])).toBe("q1");
    expect(stormWatch(blips, new Map([["c", ["new"]]]), ["q1", "q2"])).toBe("q2");
    expect(stormWatch([], undefined, ["q1"])).toBeNull();
  });
});
