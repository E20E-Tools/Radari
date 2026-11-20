import { describe, expect, it } from "vitest";
import { INTRO, blipIntroDelays, repelOffsets, ringCounts } from "./radar-motion";
import type { RingId } from "./radar-types";

const blip = (id: string, ring: RingId, x = 0, y = 0) => ({ item: { id, ring }, x, y });

describe("signature radar entrance", () => {
  it("pops Adopt blips first and Hold last, 25 ms apart", () => {
    const d = blipIntroDelays([
      blip("h", "hold"),
      blip("a1", "adopt"),
      blip("t", "trial"),
      blip("a2", "adopt"),
      blip("s", "assess"),
    ]);
    expect(d.get("a1")).toBe(INTRO.blipStartMs);
    expect(d.get("a2")).toBe(INTRO.blipStartMs + 25);
    expect(d.get("t")).toBe(INTRO.blipStartMs + 50);
    expect(d.get("s")).toBe(INTRO.blipStartMs + 75);
    expect(d.get("h")).toBe(INTRO.blipStartMs + 100);
  });
  it("caps the stagger so large radars still finish in about 1.6 s", () => {
    const many = Array.from({ length: 200 }, (_, i) => blip(`b${i}`, "trial"));
    const max = Math.max(...blipIntroDelays(many).values());
    expect(max).toBe(INTRO.blipStartMs + INTRO.blipMaxStaggerMs);
    expect(max).toBeLessThanOrEqual(1600);
  });
});

describe("signature blip hover magnet", () => {
  it("pushes only nearby blips away from the hovered one", () => {
    const off = repelOffsets(
      [blip("h", "adopt", 0, 0), blip("near", "adopt", 10, 0), blip("far", "adopt", 100, 0)],
      "h",
    );
    expect(off.has("h")).toBe(false);
    expect(off.has("far")).toBe(false);
    const near = off.get("near")!;
    expect(near.dx).toBeGreaterThan(0);
    expect(near.dy).toBe(0);
    expect(near.dx).toBeLessThanOrEqual(5);
  });
  it("does nothing without a hovered blip", () => {
    expect(repelOffsets([blip("a", "adopt")], null).size).toBe(0);
  });
});

describe("telemetry ring counts", () => {
  it("counts blips per ring", () => {
    expect(ringCounts([blip("a", "adopt"), blip("b", "adopt"), blip("c", "hold")])).toEqual({
      adopt: 2,
      trial: 0,
      assess: 0,
      hold: 1,
    });
  });
});
