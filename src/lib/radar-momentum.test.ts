import { describe, expect, test } from "bun:test";
import { momentumTrail, ringJourney, ringMid, trailOriginRing } from "./radar-momentum";
import { jaggedPath, pickArc } from "./radar-energy";

const h = (date: string, ring: "adopt" | "trial" | "assess" | "hold") => ({
  date,
  ring,
  note: "",
  noteAr: "",
});

describe("Chronos momentum helpers", () => {
  test("moved in uses the real previous outer ring from history", () => {
    const item = {
      ring: "adopt" as const,
      history: [h("2025-01-01", "assess"), h("2026-01-01", "adopt")],
    };
    expect(trailOriginRing(item, "moved-in")).toBe("assess");
  });
  test("falls back to the adjacent ring without matching history", () => {
    expect(trailOriginRing({ ring: "trial" }, "moved-in")).toBe("assess");
    expect(trailOriginRing({ ring: "trial" }, "moved-out")).toBe("adopt");
    // History that contradicts the direction is ignored.
    const odd = { ring: "trial" as const, history: [h("2025-01-01", "adopt")] };
    expect(trailOriginRing(odd, "moved-in")).toBe("assess");
  });
  test("no origin past the radar edges", () => {
    expect(trailOriginRing({ ring: "hold" }, "moved-in")).toBeNull();
    expect(trailOriginRing({ ring: "adopt" }, "moved-out")).toBeNull();
  });
  test("journey merges repeats and ends at the current ring", () => {
    const item = {
      ring: "adopt" as const,
      history: [h("2026-02-01", "trial"), h("2024-01-01", "hold"), h("2025-01-01", "trial")],
    };
    expect(ringJourney(item).map((s) => s.ring)).toEqual(["hold", "trial", "adopt"]);
    expect(ringJourney({ ring: "assess" }).map((s) => s.ring)).toEqual(["assess"]);
  });
  test("trail starts in the origin ring and stops short of the blip", () => {
    const t = momentumTrail(0, -40, "assess", 0.15)!;
    expect(Math.hypot(t.x0, t.y0)).toBeCloseTo(ringMid("assess"), 5);
    expect(Math.hypot(t.x1 - 0, t.y1 + 40)).toBeCloseTo(9, 5);
    expect(momentumTrail(0, -ringMid("trial"), "trial", 0.1)).toBeNull();
  });
});

describe("Fusion energy arcs", () => {
  const seq = (vals: number[]) => {
    let i = 0;
    return () => vals[i++ % vals.length]!;
  };
  const b = (id: string, x: number, y: number, quadrant: string, ring = "trial") => ({
    x,
    y,
    item: { id, quadrant, ring },
  });
  test("jagged path runs exactly from a to b", () => {
    const d = jaggedPath({ x: 0, y: 0 }, { x: 50, y: 0 }, seq([0.9, 0.1]), 5);
    expect(d.startsWith("M0.0,0.0")).toBe(true);
    expect(d.endsWith("L50.0,0.0")).toBe(true);
    expect(d.split("L").length).toBe(6);
  });
  test("pairs stay inside one quadrant", () => {
    const blips = [b("a", 10, 10, "q1"), b("b", 30, 10, "q2"), b("c", 20, 20, "q1")];
    const arc = pickArc(blips, seq([0.0]));
    expect(arc).not.toBeNull();
    expect(arc![0]).toBe(blips[0]);
    expect(arc![1]).toBe(blips[2]);
  });
  test("core arcs only reach Adopt blips", () => {
    const blips = [b("a", 10, 10, "q1", "adopt"), b("b", 80, 10, "q1")];
    const arc = pickArc(blips, seq([0.1, 0.0]))!;
    expect(arc[0]).toEqual({ x: 0, y: 0 });
    expect(arc[1]).toBe(blips[0]);
  });
});
