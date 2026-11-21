import { describe, expect, test } from "bun:test";
import { submitRequestSchema } from "./technology-requests";
const payload = {
  name: "Example tech",
  requesterName: "Requester",
  department: "Engineering",
  ring: "assess",
  quadrant: "tools",
  description: "Description",
  opportunities: "Company use",
  reason: "Proposed adoption rationale",
};
describe("Technology requests", () => {
  test("addition requires the requester name", () =>
    expect(
      submitRequestSchema.safeParse({
        kind: "add",
        itemId: null,
        payload: { ...payload, requesterName: "" },
      }).success,
    ).toBe(false));
  test("addition requires department", () =>
    expect(
      submitRequestSchema.safeParse({
        kind: "add",
        itemId: null,
        payload: { ...payload, department: "" },
      }).success,
    ).toBe(false));
  test("addition requires company opportunities", () =>
    expect(
      submitRequestSchema.safeParse({
        kind: "add",
        itemId: null,
        payload: { ...payload, opportunities: "" },
      }).success,
    ).toBe(false));
  test("accepts only the four adoption rings", () => {
    for (const ring of ["adopt", "trial", "assess", "hold"])
      expect(
        submitRequestSchema.safeParse({ kind: "add", itemId: null, payload: { ...payload, ring } })
          .success,
      ).toBe(true);
    expect(
      submitRequestSchema.safeParse({
        kind: "add",
        itemId: null,
        payload: { ...payload, ring: "other" },
      }).success,
    ).toBe(false);
  });
  test("move requires an existing technology identifier", () =>
    expect(submitRequestSchema.safeParse({ kind: "move", itemId: null, payload }).success).toBe(
      false,
    ));
  test("move requires reasons", () =>
    expect(
      submitRequestSchema.safeParse({
        kind: "move",
        itemId: "docker",
        payload: { ...payload, reason: "" },
      }).success,
    ).toBe(false));
});
