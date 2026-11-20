import { describe, expect, test } from "bun:test";
import { prepareItemEdit } from "./item-edit";
import type { RadarItem } from "./radar-types";

const original: RadarItem = {
  id: "edit-test",
  name: "Original",
  nameAr: "",
  quadrant: "tools",
  ring: "trial",
  status: "no-change",
  tags: ["old"],
  description: "Old overview",
  descriptionAr: "",
  rationale: "Old rationale",
  rationaleAr: "",
  history: [],
  pos: { x: 1, y: 2 },
};

describe("complete technology editing", () => {
  test("preserves every editable detail in the update", () => {
    const changes = {
      name: "Updated",
      quadrant: "tools",
      ring: "trial" as const,
      tags: ["new"],
      badge: "Strategic",
      description: "New overview",
      rationale: "New rationale",
      recommendedAlternative: "Alternative",
      whenToUse: "Use case",
      whenNotToUse: "Avoid case",
      techChampion: "Owner",
      teamsUsing: "Projects",
      license: "Apache 2.0",
      securityStatus: "Approved",
      nextReviewDate: "2026-12-01",
      documentationUrl: "https://example.com/docs",
      adrUrl: "https://example.com/adr",
    };
    const result = prepareItemEdit({ ...original, ...changes }, original, "");
    expect(result.errors).toEqual([]);
    expect(result.item).toMatchObject(changes);
    expect(result.item.pos).toEqual(original.pos);
    expect(result.item.history).toEqual(original.history);
  });
  test("requires a reason for a ring move", () => {
    expect(
      prepareItemEdit({ ...original, ring: "adopt" }, original, "").errors.length,
    ).toBeGreaterThan(0);
  });
  test("requires a reason for a section move", () => {
    expect(
      prepareItemEdit({ ...original, quadrant: "data" }, original, "").errors.length,
    ).toBeGreaterThan(0);
  });
  test("appends ring history and clears position without modifying the original", () => {
    const result = prepareItemEdit({ ...original, ring: "adopt" }, original, "Validated trial");
    expect(result.errors).toEqual([]);
    expect(result.item.history).toHaveLength(1);
    expect(result.item.history[0]).toMatchObject({ ring: "adopt", note: "Validated trial" });
    expect(result.item.pos).toBeUndefined();
    expect(original.history).toEqual([]);
  });
  test("rejects invalid links and an empty name", () => {
    expect(
      prepareItemEdit({ ...original, documentationUrl: "javascript:alert(1)" }, original, "").errors
        .length,
    ).toBeGreaterThan(0);
    expect(prepareItemEdit({ ...original, name: " " }, original, "").errors.length).toBeGreaterThan(
      0,
    );
  });
  test("does not allow the draft to replace the identity or historical record", () => {
    const result = prepareItemEdit(
      {
        ...original,
        id: "different",
        history: [{ date: "2020-01-01", ring: "hold", note: "replacement", noteAr: "" }],
      },
      original,
      "",
    );
    expect(result.item.id).toBe("edit-test");
    expect(result.item.history).toEqual([]);
  });
});
