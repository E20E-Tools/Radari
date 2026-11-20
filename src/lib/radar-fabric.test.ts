import { describe, expect, test } from "bun:test";
import { fabricMesh, flowSpeed, journey, ripplePush, threadCount } from "./radar-fabric";

const b = (id: string, quadrant: string, x: number, y: number) => ({
  x,
  y,
  item: { id, quadrant },
});

describe("Data Fabric rules", () => {
  test("thread budget is 400 / 900 / 1600 by intensity and phones always use 400", () => {
    expect(threadCount("low", false)).toBe(400);
    expect(threadCount("medium", false)).toBe(900);
    expect(threadCount("high", false)).toBe(1600);
    expect(threadCount("high", true)).toBe(400);
  });
  test("threads slow down on ring boundaries so rings read as denser bands", () => {
    expect(flowSpeed(125)).toBeCloseTo(0.3, 5);
    expect(flowSpeed(97)).toBe(1);
    expect(flowSpeed(125)).toBeLessThan(flowSpeed(110));
  });
  test("the journey runs from the outer rim (1) to the centre (0)", () => {
    expect(journey(0)).toBe(0);
    expect(journey(240)).toBe(1);
    expect(journey(400)).toBe(1);
  });
  test("the hover ripple fades out and never reaches far threads", () => {
    expect(Math.abs(ripplePush(10, 50))).toBeGreaterThan(0);
    expect(ripplePush(10, 2000)).toBe(0);
    expect(ripplePush(120, 50)).toBe(0);
  });
  test("each node links to its two nearest neighbours in the same quadrant only", () => {
    const blips = [
      b("a", "q1", 0, 0),
      b("b", "q1", 10, 0),
      b("c", "q1", 20, 0),
      b("d", "q1", 200, 0),
      b("e", "q2", 5, 0),
    ];
    const keys = fabricMesh(blips).map(([p, q]) => [p.item.id, q.item.id].sort().join(""));
    expect(keys).toContain("ab");
    expect(keys).toContain("bc");
    expect(keys.some((k) => k.includes("e"))).toBe(false);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
