import { describe, expect, test } from "bun:test";
import {
  FONT_BOOT_SCRIPT,
  FONT_CACHE_KEY,
  familiesInUrl,
  firstFamily,
  googleFontsUrl,
  isSafeFontUrl,
  neededFonts,
} from "./theme-fonts";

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

describe("font boot cache", () => {
  const url = googleFontsUrl(["Space Grotesk", "Sora"])!;
  test("accepts only fonts.googleapis.com URLs of our shape", () => {
    expect(isSafeFontUrl(url)).toBe(true);
    expect(isSafeFontUrl("https://evil.example/css2?family=Sora")).toBe(false);
    expect(isSafeFontUrl(url + '"><script>')).toBe(false);
    expect(isSafeFontUrl(null)).toBe(false);
    expect(familiesInUrl(url)).toEqual(["Space Grotesk", "Sora"]);
  });
  test("head script adds the cached stylesheet and ignores anything else", () => {
    const run = (stored: string | null) => {
      const added: { rel: string; href: string; attr?: string }[] = [];
      const doc = {
        createElement: () => {
          const el: {
            rel: string;
            href: string;
            attr?: string;
            setAttribute: (k: string, v: string) => void;
          } = {
            rel: "",
            href: "",
            setAttribute(_k, v) {
              el.attr = v;
            },
          };
          return el;
        },
        head: { appendChild: (el: (typeof added)[number]) => added.push(el) },
      };
      const store = { getItem: (k: string) => (k === FONT_CACHE_KEY ? stored : null) };
      new Function("document", "localStorage", FONT_BOOT_SCRIPT)(doc, store);
      return added;
    };
    expect(run(url)).toEqual([
      expect.objectContaining({ rel: "stylesheet", href: url, attr: "boot" }),
    ]);
    expect(run("https://evil.example/x.css")).toEqual([]);
    expect(run(null)).toEqual([]);
  });
});
