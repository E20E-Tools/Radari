import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  ALL_THEME_FONTS,
  FONT_SLUGS,
  FONT_BOOT_SCRIPT,
  FONT_CACHE_KEY,
  cachedFamilies,
  firstFamily,
  fontHref,
  neededFonts,
} from "./theme-fonts";
import { FONT_PRELOAD_FILES } from "./font-files";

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
  expect(fontHref("Alexandria")).toMatch(/^\/fonts\/v\/alexandria\.[0-9a-f]{8}\.css$/);
  expect(fontHref("Georgia")).toBeNull();
  for (const family of ALL_THEME_FONTS) {
    const css = readFileSync(`public${fontHref(family)}`, "utf8");
    expect(css).toContain(`font-family: '${family}'`);
    expect(css).not.toMatch(/https?:/);
    const files = [...css.matchAll(/url\(\.\.\/(files\/[^)]+\.woff2)\)/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(existsSync(`public/fonts/${f}`)).toBe(true);
    // The unversioned copy stays for tabs still running an older build.
    const legacy = readFileSync(`public/fonts/${FONT_SLUGS[family]}.css`, "utf8");
    expect(legacy.replaceAll("url(./files/", "url(../files/")).toBe(css);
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
  test("head script loads the cached families (preloading their main file) or the defaults", () => {
    type Link = { rel: string; href: string; attrs: Record<string, string> };
    const run = (stored: string | null) => {
      const added: Link[] = [];
      const doc = {
        createElement: () => {
          const el: Link & { setAttribute: (k: string, v: string) => void } = {
            rel: "",
            href: "",
            attrs: {},
            setAttribute(k, v) {
              el.attrs[k] = v;
            },
          };
          return el;
        },
        head: {
          appendChild: (el: Link) => added.push(el),
          querySelector: (sel: string) =>
            added.find((el) =>
              Object.entries(el.attrs).some(([k, v]) => sel === `link[${k}="${v}"]`),
            ) ?? null,
        },
      };
      const store = { getItem: (k: string) => (k === FONT_CACHE_KEY ? stored : null) };
      new Function("document", "localStorage", FONT_BOOT_SCRIPT)(doc, store);
      // The head script may run again in the same page load; it must not add a second copy.
      new Function("document", "localStorage", FONT_BOOT_SCRIPT)(doc, store);
      return added.map((l) => `${l.rel} ${l.href}`);
    };
    expect(run("Space Grotesk,Sora,JetBrains Mono")).toEqual([
      `preload /fonts/files/${FONT_PRELOAD_FILES["Space Grotesk"]}`,
      `stylesheet ${fontHref("Space Grotesk")}`,
      `preload /fonts/files/${FONT_PRELOAD_FILES["Sora"]}`,
      `stylesheet ${fontHref("Sora")}`,
      // Number font: stylesheet only, no preload.
      `stylesheet ${fontHref("JetBrains Mono")}`,
    ]);
    expect(run("https://evil.example/x.css")).toEqual([]);
    expect(run("constructor,__proto__")).toEqual([]);
    // First visit: the default theme's fonts, no preload.
    expect(run(null)).toEqual([
      `stylesheet ${fontHref("DM Sans")}`,
      `stylesheet ${fontHref("Space Grotesk")}`,
    ]);
  });

  test("every family has a hashed main file to preload, and it exists", () => {
    for (const family of ALL_THEME_FONTS) {
      const file = FONT_PRELOAD_FILES[family];
      expect(file).toMatch(/^[a-z0-9-]+-latin-[a-z0-9]+-normal\.[0-9a-f]{8}\.woff2$/);
      expect(existsSync(join(import.meta.dir, "../../public/fonts/files", file!))).toBe(true);
    }
  });
});
