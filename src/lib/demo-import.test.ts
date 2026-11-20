import { describe, expect, it } from "bun:test";
import { planDemoImport } from "./demo-import";
import type { RadarItem } from "./radar-types";

const item = (id: string, name = id): RadarItem =>
  ({
    id,
    name,
    quadrant: "tools",
    ring: "assess",
    description: "d",
    rationale: "r",
    tags: [],
  }) as RadarItem;

const snap = (items: { id: string; sort: number; data: Record<string, unknown> }[]) => ({
  format: "e20e-radar-demo",
  version: 1,
  generated_at: "2026-11-05T00:00:00Z",
  items,
  categories: [],
  settings: {},
  stewardship: [],
});

describe("planDemoImport", () => {
  it("rejects non-demo data and damaged rows", () => {
    expect(planDemoImport(null, [])).toEqual({ ok: false, error: "Demo copy is not valid data" });
    expect(planDemoImport({ format: "other", items: [] }, [])).toEqual({
      ok: false,
      error: "Not a radar demo copy",
    });
    expect(planDemoImport({ format: "e20e-radar-demo" }, [])).toEqual({
      ok: false,
      error: "Demo copy is missing its technologies",
    });
    const damaged = snap([{ id: "a", sort: 1, data: null as never }]);
    const r = planDemoImport(damaged, []);
    expect(r.ok).toBe(false);
  });

  it("plans a merge: new items add, existing ids update, nothing is deleted", () => {
    const s = snap([
      { id: "new-1", sort: 1, data: { name: "New One", quadrant: "tools", ring: "assess" } },
      { id: "old-1", sort: 2, data: { name: "Old One", quadrant: "tools", ring: "trial" } },
    ]);
    const r = planDemoImport(s, [item("old-1"), item("keep-1")]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adds).toBe(1);
    expect(r.updates).toBe(1);
    expect(r.skipped).toBe(0);
    expect(r.upserts.map((i) => i.id).sort()).toEqual(["new-1", "old-1"]);
    // The unrelated current item is untouched by the plan.
    expect(r.upserts.some((i) => i.id === "keep-1")).toBe(false);
  });

  it("keeps the row id from the snapshot envelope, not from inside the payload", () => {
    const s = snap([
      {
        id: "real-id",
        sort: 1,
        data: { id: "forged-id", name: "X", quadrant: "tools", ring: "hold" },
      },
    ]);
    const r = planDemoImport(s, []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.upserts[0]!.id).toBe("real-id");
  });

  it("neutralizes formula-like text and reports it as a warning", () => {
    const s = snap([
      { id: "f1", sort: 1, data: { name: "=CMD|'calc'!A1", quadrant: "tools", ring: "assess" } },
    ]);
    const r = planDemoImport(s, []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.upserts[0]!.name.startsWith("=")).toBe(false);
    expect(r.warnings.length).toBe(1);
  });

  it("refuses snapshots over the batch row limit", () => {
    const many = Array.from({ length: 1001 }, (_, i) => ({
      id: `i${i}`,
      sort: i,
      data: { name: `n${i}`, quadrant: "tools", ring: "assess" },
    }));
    const r = planDemoImport(snap(many), []);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("1001");
  });
});
