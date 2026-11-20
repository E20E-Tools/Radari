import { expect, test } from "bun:test";
import { normalizeRelations, usedBy } from "./relations";
test("legacy dependencies and typed edges merge without losing notes", () => {
  expect(
    normalizeRelations(
      ["a", "b", "a"],
      [
        { target: "a", type: "depends_on", note: "required" },
        { target: "c", type: "bad" },
      ],
    ),
  ).toEqual([
    { target: "a", type: "depends_on", note: "required" },
    { target: "b", type: "depends_on", note: "" },
  ]);
});
test("reverse links include relation type and source", () => {
  expect(
    usedBy("b", [
      { item_id: "a", dependencies: ["b"] },
      { item_id: "c", relations: [{ target: "b", type: "replaces", note: "upgrade" }] },
    ]).map((r) => [r.source, r.type]),
  ).toEqual([
    ["a", "depends_on"],
    ["c", "replaces"],
  ]);
  expect(normalizeRelations([], null)).toEqual([]);
});
