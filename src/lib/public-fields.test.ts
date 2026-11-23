import { expect, test } from "bun:test";
import { FIELD_VISIBILITY } from "./public-fields";
import { EXPORT_FIELDS, toPublicRecord } from "./search";

test("the public API exports exactly the fields marked public", () => {
  const pub = Object.entries(FIELD_VISIBILITY)
    .filter(([, v]) => v === "public")
    .map(([k]) => k)
    .sort();
  expect([...EXPORT_FIELDS].sort()).toEqual(pub);
});

test("internal fields never appear in a public record", () => {
  const all = Object.fromEntries(Object.keys(FIELD_VISIBILITY).map((k) => [k, `v-${k}`]));
  const out = toPublicRecord(all);
  for (const [k, v] of Object.entries(FIELD_VISIBILITY))
    if (v === "internal") expect(out).not.toHaveProperty(k);
});
