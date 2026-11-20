import { expect, test } from "bun:test";
import { archyPalette, mix } from "./archy-palette";

test("mix blends hex colours", () => {
  expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  expect(mix("#1f9d74", "#1f9d74", 0.3)).toBe("#1f9d74");
});

test("glasses follow the site primary colour", () => {
  expect(archyPalette("#123456").Glasses?.base).toBe("#123456");
});
