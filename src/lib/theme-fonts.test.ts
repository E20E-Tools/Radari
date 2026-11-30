import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  ALL_THEME_FONTS,
  FONT_BOOT_SCRIPT,
  FONT_CACHE_KEY,
  cachedFamilies,
  firstFamily,
  fontHref,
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

test("every theme font is served by the site itself", () => {
  expect(fontHref("Alexandria")).toBe("/fonts/alexandria.css");
  expect(fontHref("Georgia")).toBeNull();
  for (const family of ALL_THEME_FONTS) {
    const css = readFileSync(`public${fontHref(family)}`, "utf8");
    expect(css).toContain(`font-family: '${family}'`);
    expect(css).not.toMatch(/https?:/);
    const files = [...css.matchAll(/url\(\.\/(files\/[^)]+\.woff2)\)/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(existsSync(`public/fonts/${f}`)).toBe(true);
  }
  // No stray files: every woff2 belongs to a stylesheet.
  const used = ALL_THEME_FONTS.map((f) => readFileSync(`public${fontHref(f)}`, "utf8")).join("");
  for (const f of readdirSync("public/fonts/files")) expect(used).toContain(f);
});

describe("font boot cache", () => {
  test("keeps only families the site serves", () => {
    expect(cachedFamilies("Space Grotesk,Sora,Evil")).toEqual(["Space Grotesk", "Sora"]);
    expect(cachedFamilies('Sora"><script>')).toEqual([]);
    expect(cachedFamilies(null)).toEqual([]);
  });
  test("head script adds the cached families' stylesheets and ignores anything else", () => {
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
        head: {
          appendChild: (el: (typeof added)[number]) => added.push(el),
          querySelector: (sel: string) =>
            added.find((el) => sel === `link[data-font-family="${el.attr}"]`) ?? null,
        },
      };
      const store = { getItem: (k: string) => (k === FONT_CACHE_KEY ? stored : null) };
      new Function("document", "localStorage", FONT_BOOT_SCRIPT)(doc, store);
      // The head script may run again in the same page load; it must not add a second copy.
      new Function("document", "localStorage", FONT_BOOT_SCRIPT)(doc, store);
      return added;
    };
    expect(run("Space Grotesk,Sora")).toEqual([
      expect.objectContaining({ rel: "stylesheet", href: "/fonts/space-grotesk.css" }),
      expect.objectContaining({ rel: "stylesheet", href: "/fonts/sora.css" }),
    ]);
    expect(run("https://evil.example/x.css")).toEqual([]);
    expect(run("constructor,__proto__")).toEqual([]);
    expect(run(null)).toEqual([]);
  });
});
