import { expect, test } from "bun:test";
import { requestDiff } from "./request-diff";

test("move to Adopt shows the ring and the security approval it sets", () => {
  expect(
    requestDiff(
      { kind: "move", payload: { ring: "adopt" } },
      { ring: "trial", securityStatus: "" },
    ),
  ).toEqual([
    { field: "Ring", before: "Trial", after: "Adopt" },
    { field: "Cybersecurity approval", before: "Not set", after: "Approved (from the clearance)" },
  ]);
});

test("edit lists only fields that actually change", () => {
  const rows = requestDiff(
    { kind: "edit", payload: { changes: { description: "New text", whenToUse: "Same" } } },
    { description: "Old text", whenToUse: "Same" },
  );
  expect(rows).toEqual([{ field: "Description", before: "Old text", after: "New text" }]);
});

test("add and remove describe the radar change", () => {
  const add = requestDiff(
    { kind: "add", payload: { name: "X", ring: "assess", quadrant: "tools" } },
    undefined,
    () => "Tools",
  );
  expect(add[0]).toEqual({ field: "Technology", before: "Not on the radar", after: "X" });
  expect(add[2]!.after).toBe("Tools");
  expect(requestDiff({ kind: "remove", payload: {} }, { ring: "hold" })[0]!.after).toBe("Removed");
});
