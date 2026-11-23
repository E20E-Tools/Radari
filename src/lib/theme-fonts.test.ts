import { expect, test } from "bun:test";
import { firstFamily, googleFontsUrl, neededFonts } from "./theme-fonts";

test("reads the first family of a font stack", () => {
  expect(firstFamily(`"Alexandria", "Geist", ui-sans-serif`)).toBe("Alexandria");
  expect(firstFamily("Georgia, serif")).toBe("Georgia");
  expect(firstFamily("")).toBeNull();
});

test("keeps only web fonts the theme uses, plus the brand font", () => {
  expect(
    neededFonts([`"Alexandria", "Geist"`, `"Alexandria"`, "ui-monospace"], ["JetBrains Mono"]),
  ).toEqual(["Alexandria", "JetBrains Mono", "Sora"]);
  expect(neededFonts(["Georgia, serif", `"Segoe UI"`])).toEqual(["Sora"]);
});

test("builds one Google Fonts URL", () => {
  expect(googleFontsUrl(["Alexandria", "Sora"])).toBe(
    "https://fonts.googleapis.com/css2?family=Alexandria:wght@400;500;600;700&family=Sora:wght@500;600;700&display=swap",
  );
  expect(googleFontsUrl([])).toBeNull();
});
