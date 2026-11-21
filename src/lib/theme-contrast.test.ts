import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrast, parseColor, tokenBlocks } from "./theme-contrast";

const FILES = [
  "src/styles.css",
  "src/styles/design-themes.css",
  "src/styles/signature-themes.css",
  "src/styles/home-layout.css",
];
const css = (f: string) => readFileSync(join(import.meta.dir, "..", "..", f), "utf8");

/** Text/background token pairs every theme must keep at WCAG AA (4.5:1 for normal text). */
const PAIRS: [string, string][] = [
  ["--foreground", "--background"],
  ["--muted-foreground", "--background"],
  ["--card-foreground", "--card"],
  ["--muted-foreground", "--card"],
  ["--primary-foreground", "--primary"],
];

describe("theme contrast (WCAG AA)", () => {
  test("the colour maths matches known values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("oklch(0.42 0.05 160)", "oklch(0.955 0.006 160)")!).toBeGreaterThan(7);
    expect(parseColor("var(--x)")).toBeNull();
  });

  test("every theme keeps text readable on its backgrounds", () => {
    const failures: string[] = [];
    let checked = 0;
    for (const f of FILES)
      for (const b of tokenBlocks(css(f)))
        for (const [fg, bg] of PAIRS) {
          const a = b.tokens[fg];
          const c = b.tokens[bg];
          if (!a || !c) continue;
          const r = contrast(a, c);
          if (r === null) continue;
          checked++;
          if (r < 4.5)
            failures.push(`${f} ${b.selector.slice(0, 60)}: ${fg} on ${bg} = ${r.toFixed(2)}`);
        }
    expect(checked).toBeGreaterThan(100);
    expect(failures).toEqual([]);
  });

  test("red text stays readable in light mode for every theme's red", () => {
    const reds = new Set<string>();
    for (const f of FILES)
      for (const b of tokenBlocks(css(f)))
        if (b.tokens["--destructive"]) reds.add(b.tokens["--destructive"]);
    const light = "oklch(0.985 0.004 160)";
    for (const red of reds) {
      const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(red);
      if (!m) continue;
      // Matches the light-mode rule in styles.css: color-mix(in oklch, red 72%, black).
      const darkened = `oklch(${Number(m[1]) * 0.72} ${Number(m[2]) * 0.72} ${m[3]})`;
      expect(contrast(darkened, light)!).toBeGreaterThanOrEqual(4.5);
    }
    expect(css("src/styles.css")).toContain("color-mix(in oklch, var(--destructive) 72%, black)");
  });

  test("keyboard users can skip the header", () => {
    expect(css("src/routes/__root.tsx")).toContain('href="#main-content"');
  });
});
