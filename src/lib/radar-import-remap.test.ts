import { expect, test } from "bun:test";
import { mapHeaders, remapRows, unmappedHeaders } from "./radar-import";
import { looksLikeChange } from "./ai-tools";

test("unknown headers are listed and a confirmed mapping renames them", () => {
  const rows = [{ "Product name": "Kafka", Area: "data", "Adoption level": "trial", Notes: "x" }];
  expect(unmappedHeaders(Object.keys(rows[0]!))).toEqual([
    "Product name",
    "Area",
    "Adoption level",
    "Notes",
  ]);
  const out = remapRows(rows, [
    { column: "Product name", field: "name" },
    { column: "Area", field: "quadrant" },
    { column: "Adoption level", field: "ring" },
    { column: "Notes", field: "ignore" },
  ]);
  expect(out).toEqual([{ name: "Kafka", quadrant: "data", ring: "trial" }]);
  expect(mapHeaders(Object.keys(out[0]!))).toMatchObject({ name: "name", ring: "ring" });
});

test("Archy treats imperative change messages as proposals", () => {
  expect(looksLikeChange("Add Kafka to Trial")).toBe(true);
  expect(looksLikeChange("أضف Kafka إلى Trial")).toBe(true);
  expect(looksLikeChange("Which tools are in Adopt?")).toBe(false);
  expect(looksLikeChange("Additional question about rings")).toBe(false);
});
