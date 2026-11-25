import { describe, expect, it } from "bun:test";
import { LABEL_UNITS, layoutLabels, radarTextScale } from "./label-layout";
import { VB } from "./radar-geometry";

describe("layoutLabels", () => {
  it("keeps a lone label on its natural side", () => {
    const [p] = layoutLabels([{ id: "a", x: 50, y: 0, text: "React" }]);
    expect(p).toMatchObject({ anchor: "start", dx: 11, dy: 0, visible: true });
  });
  it("moves a second label in a crowded spot so they do not overlap", () => {
    const r = layoutLabels([
      { id: "a", x: 100, y: 0, text: "Kubernetes" },
      { id: "b", x: 100, y: 3, text: "Terraform" },
    ]);
    const a = r.find((x) => x.id === "a")!,
      b = r.find((x) => x.id === "b")!;
    expect(a.visible && b.visible).toBe(true);
    expect(Math.abs(a.dy + 0 - (b.dy + 3)) >= 10 || a.anchor !== b.anchor).toBe(true);
  });
  it("hides labels that cannot fit anywhere", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: String(i),
      x: 0,
      y: 0,
      text: "Technology name",
    }));
    expect(layoutLabels(many).some((p) => !p.visible)).toBe(true);
  });
  it("larger text hides labels instead of overlapping them", () => {
    const row = Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      x: 40,
      y: i * 14,
      text: "Kubernetes",
    }));
    const shown = (k: number) => layoutLabels(row, 8, k).filter((p) => p.visible).length;
    expect(shown(2)).toBeLessThanOrEqual(shown(1));
  });
});

describe("layoutLabels bounds", () => {
  const box = { x1: VB.x, y1: VB.y, x2: VB.x + VB.w, y2: VB.y + VB.h };
  it("flips a label at the right edge to the inside instead of cutting it off", () => {
    const [p] = layoutLabels([{ id: "a", x: 280, y: 0, text: "HashiCorp Nomad" }], 8, 2.3, box);
    expect(p).toMatchObject({ anchor: "end", visible: true });
  });
  it("leaves room for wide fonts at the edge (VMware vSphere on the live phone radar)", () => {
    // Live: a blip at x≈139 put this 14-character name 4px past the right edge in Alexandria.
    const [p] = layoutLabels([{ id: "a", x: 139, y: -200, text: "VMware vSphere" }], 8, 2.34, box);
    if (p!.visible && p!.anchor === "start") {
      const fontWidth = 181; // measured on the live site in Alexandria (0.61em per glyph)
      expect(139 + p!.dx + fontWidth).toBeLessThanOrEqual(box.x2);
    }
  });
  it("hides a label that fits on neither side", () => {
    const [p] = layoutLabels(
      [{ id: "a", x: 0, y: 0, text: "A very long technology name that is wider than the chart" }],
      8,
      2.6,
      box,
    );
    expect(p!.visible).toBe(false);
  });
});

describe("radarTextScale", () => {
  const onScreen = (width: number) => LABEL_UNITS * radarTextScale(width / VB.w) * (width / VB.w);
  it("keeps names at 11px or more on a phone and on a small desktop card", () => {
    expect(onScreen(300)).toBeGreaterThanOrEqual(11 - 1e-9);
    expect(onScreen(330)).toBeGreaterThanOrEqual(11 - 1e-9);
    expect(onScreen(375)).toBeGreaterThanOrEqual(11 - 1e-9);
    expect(onScreen(600)).toBeGreaterThanOrEqual(11 - 1e-9);
  });
  it("never shrinks text on wide radars and stays capped on tiny ones", () => {
    expect(radarTextScale(2)).toBe(1);
    expect(radarTextScale(0.1)).toBe(2.6);
    expect(radarTextScale(0)).toBe(1);
  });
});
