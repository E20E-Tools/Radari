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

  test("radar rings, blip numbers and success fills stay readable in every resolved theme", () => {
    // Each block above is checked alone; here every theme is resolved the way the cascade applies it
    // (base light/dark tokens, then the theme's light-only, dark-only and shared blocks).
    const base = tokenBlocks(css("src/styles.css"));
    const pick = (sel: string) => base.find((b) => b.selector === sel)?.tokens ?? {};
    const light = pick(":root");
    const dark = { ...light, ...pick(".dark") };
    const themes: [string, Record<string, string>][] = [
      ["classic light", light],
      ["classic dark", dark],
    ];
    for (const c of ["emerald", "rose", "graphite", "hub"]) {
      const own = pick(`[data-color-theme="${c}"]`);
      const ownLight = pick(`:root:not(.dark)[data-color-theme="${c}"]`);
      const ownDark =
        base.find((b) => b.selector.startsWith(`:root.dark[data-color-theme="${c}"]`))?.tokens ??
        {};
      themes.push([`color ${c} light`, { ...light, ...own, ...ownLight }]);
      themes.push([`color ${c} dark`, { ...dark, ...own, ...ownDark }]);
    }
    for (const f of ["src/styles/design-themes.css", "src/styles/signature-themes.css"]) {
      const blocks = tokenBlocks(css(f));
      const names = new Set(
        blocks.map((b) => /data-design-theme="(\w+)"/.exec(b.selector)?.[1]).filter(Boolean),
      );
      for (const n of names) {
        let l = { ...light };
        let d = { ...dark };
        for (const b of blocks.filter((x) => x.selector.includes(`"${n}"`))) {
          const s = b.selector;
          if (!s.trim().startsWith(":root.dark")) l = { ...l, ...b.tokens };
          if (s.includes(":root.dark") && !s.includes(":root:not(.dark)"))
            d = { ...d, ...b.tokens };
        }
        themes.push([`${n} light`, l], [`${n} dark`, d]);
      }
    }
    // Documented exceptions where a ring edge and the number on it cannot both reach AA:
    // the hub background is darker than default, and Tobe dark uses mid-tone rings under white numbers.
    const RING_MIN: Record<string, number> = { "color hub light": 2.8, "tobe dark": 2.1 };
    const rings = ["--ring-adopt", "--ring-trial", "--ring-assess", "--ring-hold"];
    const failures: string[] = [];
    for (const [name, t] of themes) {
      const bg = t["--background"];
      const label = t["--blip-label"];
      for (const r of rings) {
        const ring = t[r];
        if (!ring) continue;
        const edge = bg ? contrast(ring, bg) : null;
        if (edge !== null && edge < (RING_MIN[name] ?? 3))
          failures.push(`${name}: ${r} on --background = ${edge.toFixed(2)}`);
        const num = label ? contrast(label, ring) : null;
        if (num !== null && num < 4.5)
          failures.push(`${name}: --blip-label on ${r} = ${num.toFixed(2)}`);
      }
      const fill = t["--success"];
      const text = t["--success-foreground"];
      const ok = fill && text ? contrast(text, fill) : null;
      if (ok !== null && ok < 4.5)
        failures.push(`${name}: --success-foreground on --success = ${ok.toFixed(2)}`);
    }
    expect(themes.length).toBeGreaterThan(40);
    expect(failures).toEqual([]);
  });

  test("keyboard users can skip the header", () => {
    expect(css("src/routes/__root.tsx")).toContain('href="#main-content"');
  });
});
