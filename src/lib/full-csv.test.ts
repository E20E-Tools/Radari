import { expect, test } from "bun:test";
import { fullCsv } from "./full-csv";
import { EXPORT_FIELDS, publicCsv, toPublicRecord } from "./search";

test("public CSV retains its exact allowlist and excludes every private field", () => {
  const data = {
    name: "Public",
    tags: ["a"],
    teamsUsing: ["secret"],
    notes: "private",
    internalNotes: "private",
    adrUrl: "private",
  };
  const csv = publicCsv([toPublicRecord(data)]);
  expect(csv.split("\n")[1]).toBe(EXPORT_FIELDS.join(","));
  for (const field of [
    "teamsUsing",
    "notes",
    "internalNotes",
    "adrUrl",
    "history",
    "owner",
    "data",
  ]) {
    expect(csv.split("\n")[1]!.split(",")).not.toContain(field);
  }
  expect(csv).not.toContain("private");
});

test("full CSV includes database columns and internal JSON fields, flattening arrays safely", () => {
  const csv = fullCsv([
    {
      id: "a",
      updated_at: "today",
      data: { teamsUsing: ["A", "B"], adrUrl: "internal", notes: "=formula" },
    },
  ]);
  expect(csv).toContain("updated_at");
  expect(csv).toContain("teamsUsing");
  expect(csv).toContain("A; B");
  expect(csv).toContain('"\'=formula"');
  expect(csv).toContain("internal");
});

test("export cells neutralize formulas and flatten values", async () => {
  const { exportCell } = await import("./full-csv");
  expect(exportCell(null)).toBe("");
  expect(exportCell(["a", "b"])).toBe("a; b");
  expect(exportCell({ x: 1 })).toBe('{"x":1}');
  expect(exportCell("=HYPERLINK(1)").startsWith("=")).toBe(false);
});

test("full export leaves out legacy Arabic fields and columns", () => {
  const csv = fullCsv([
    { id: "k", name_ar: "x", data: { name: "Kafka", nameAr: "كافكا", descriptionAr: "وصف" } },
  ]);
  expect(csv).toContain("Kafka");
  expect(csv).not.toMatch(/nameAr|descriptionAr|name_ar|كافكا|وصف/);
});
