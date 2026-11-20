import { describe, expect, it } from "bun:test";
import { layoutLabels } from "./label-layout";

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
});
