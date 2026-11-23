import { expect, test } from "bun:test";
import { previewGovcomLayout, previewTechLayout } from "./layout-preview";

test("only known layouts are previewed", () => {
  expect(previewTechLayout({ layout: "dossier" })).toBe("dossier");
  expect(previewTechLayout({ layout: "mission" })).toBeNull();
  expect(previewTechLayout({})).toBeNull();
  expect(previewTechLayout(null)).toBeNull();
  expect(previewGovcomLayout({ layout: "mission" })).toBe("mission");
  expect(previewGovcomLayout({ layout: "<script>" })).toBeNull();
});
