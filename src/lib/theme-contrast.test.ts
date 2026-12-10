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

  test("settings palettes keep text and form controls readable in both modes", () => {
    const palettes = tokenBlocks(css("src/styles/settings-styles.css")).filter((block) =>
      block.selector.includes('data-settings-style="'),
    );
    expect(palettes).toHaveLength(10);
    for (const { selector, tokens } of palettes) {
      for (const [foreground, background, minimum] of [
        ...PAIRS.map(([fg, bg]) => [fg, bg, 4.5] as const),
        ["--input", "--card", 3],
        ["--ring", "--card", 3],
        ["--ss-sidebar-active-fg", "--ss-sidebar-active", 4.5],
      ] as const) {
        const ratio = contrast(tokens[foreground]!, tokens[background]!);
        expect(ratio ?? 0, `${selector} ${foreground} on ${background}`).toBeGreaterThanOrEqual(
          minimum,
        );
      }
    }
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
    const pick = (sel: string) =>
      base.find((b) => b.selector.split(",").some((s) => s.trim() === sel))?.tokens ?? {};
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
    // The Hub light background is darker than the default palette's background.
    const RING_MIN: Record<string, number> = { "color hub light": 2.8 };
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

  test("red, warning, chart and field colours stay readable after the cascade", () => {
    const base = tokenBlocks(css("src/styles.css"));
    const pick = (sel: string) =>
      base.find((b) => b.selector.split(",").some((s) => s.trim() === sel))?.tokens ?? {};
    const light = pick(":root");
    const dark = { ...light, ...pick(".dark") };
    const opaque = (v: string) => v.replace(/\s*\/\s*[\d.]+\s*\)$/, ")");
    const lights: [string, Record<string, string>][] = [["classic", light]];
    const darks: [string, Record<string, string>][] = [["classic", dark]];
    for (const c of ["emerald", "rose", "graphite", "hub"]) {
      const own = pick(`[data-color-theme="${c}"]`);
      const ownDark =
        base.find((b) => b.selector.startsWith(`:root.dark[data-color-theme="${c}"]`))?.tokens ??
        {};
      lights.push([c, { ...light, ...own, ...pick(`:root:not(.dark)[data-color-theme="${c}"]`) }]);
      darks.push([c, { ...dark, ...own, ...ownDark }]);
    }
    const designDarks: [string, Record<string, string>][] = [];
    for (const f of ["src/styles/design-themes.css", "src/styles/signature-themes.css"]) {
      const blocks = tokenBlocks(css(f));
      const names = new Set(
        blocks.map((b) => /data-design-theme="(\w+)"/.exec(b.selector)?.[1]).filter(Boolean),
      );
      for (const n of names) {
        let l = { ...light };
        let d = { ...dark };
        for (const b of blocks.filter((x) => x.selector.includes(`"${n}"`))) {
          if (!b.selector.trim().startsWith(":root.dark")) l = { ...l, ...b.tokens };
          if (b.selector.includes(":root.dark") && !b.selector.includes(":root:not(.dark)"))
            d = { ...d, ...b.tokens };
        }
        lights.push([n!, l]);
        designDarks.push([n!, d]);
      }
    }
    const designNames = new Set(designDarks.map(([n]) => n));
    const failures: string[] = [];
    const need = (name: string, a?: string, b?: string, min = 4.5) => {
      if (!a || !b) return;
      const r = contrast(a, opaque(b));
      if (r !== null && r < min) failures.push(`${name} = ${r.toFixed(2)}`);
    };
    // Dark mode has no darkening rule, so the red token itself must work as text and as a button.
    for (const [n, t] of [...darks, ...designDarks]) {
      need(`${n} dark: --destructive on --background`, t["--destructive"], t["--background"]);
      need(
        `${n} dark: --destructive-foreground on --destructive`,
        t["--destructive-foreground"],
        t["--destructive"],
      );
    }
    // Light mode warning text is the warning hue with lightness capped at 0.47 (styles.css rule).
    for (const [n, t] of lights) {
      const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(t["--warning"] ?? "");
      if (!m) continue;
      const text = `oklch(${Math.min(Number(m[1]), 0.47)} ${m[2]} ${m[3]})`;
      need(`${n} light: warning text on --background`, text, t["--background"]);
      need(`${n} light: warning text on --card`, text, t["--card"]);
    }
    expect(css("src/styles.css")).toContain("oklch(from var(--warning) min(l, 0.47) c h)");
    for (const [n, t] of darks)
      need(`${n} dark: --chart-1 on --card`, t["--chart-1"], t["--card"], 3);
    for (const [n, t] of lights) {
      need(`${n} light: --chart-1 on --card`, t["--chart-1"], t["--card"], 3);
      // Charts sit on cards; design-theme cards are translucent, so the page shows through there.
      if (designNames.has(n))
        need(`${n} light: --chart-1 on --background`, t["--chart-1"], t["--background"], 3);
    }
    // Settings styles: field borders and the focus ring need 3:1 against the page and cards.
    const ss = tokenBlocks(css("src/styles/settings-styles.css"));
    for (const s of ["ocean", "midnight", "emerald", "sunset", "royal"]) {
      const l = {
        ...light,
        ...(ss.find((b) => b.selector === `[data-settings-style="${s}"]`)?.tokens ?? {}),
      };
      const d = {
        ...dark,
        ...l,
        ...(ss.find((b) => b.selector === `:root.dark [data-settings-style="${s}"]`)?.tokens ?? {}),
      };
      for (const [mode, t] of [
        ["light", l],
        ["dark", d],
      ] as const)
        for (const k of ["--input", "--ring"])
          for (const bg of ["--background", "--card"])
            need(`settings ${s} ${mode}: ${k} on ${bg}`, t[k], t[bg], 3);
    }
    expect(failures).toEqual([]);
  });

  test("keyboard users can skip the header", () => {
    expect(css("src/routes/__root.tsx")).toContain('href="#main-content"');
  });

  test("primary-ink stays readable on primary tints in every theme", () => {
    // styles.css: --color-primary-ink = color-mix(in oklab, primary 75%, foreground), used as
    // text on bg-primary/10 and /15. Mix in OKLab, blend the tint in sRGB like the browser.
    const oklab = (v: string) => {
      const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(v);
      if (!m) return null;
      const h = (Number(m[3]) * Math.PI) / 180;
      return [Number(m[1]), Number(m[2]) * Math.cos(h), Number(m[2]) * Math.sin(h)];
    };
    const enc = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
    const dec = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    const lum = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let checked = 0;
    const failures: string[] = [];
    for (const f of FILES)
      for (const b of tokenBlocks(css(f))) {
        const [p, fg, card] = [b.tokens["--primary"], b.tokens["--foreground"], b.tokens["--card"]];
        const [P, F] = [p && oklab(p), fg && oklab(fg)];
        if (!P || !F || !card) continue;
        const mix = P.map((v, i) => 0.75 * v + 0.25 * F[i]!);
        const ink = `oklch(${mix[0]} ${Math.hypot(mix[1]!, mix[2]!)} ${(Math.atan2(mix[2]!, mix[1]!) * 180) / Math.PI})`;
        const [inkRgb, pRgb, cRgb] = [parseColor(ink), parseColor(p), parseColor(card)];
        if (!inkRgb || !pRgb || !cRgb) continue;
        for (const a of [0.1, 0.15]) {
          const tint = pRgb.map((v, i) => dec(a * enc(v) + (1 - a) * enc(cRgb[i]!)));
          const [hi, lo] = [lum(inkRgb), lum(tint)].sort((x, y) => y - x) as [number, number];
          const r = (hi + 0.05) / (lo + 0.05);
          checked++;
          if (r < 4.5) failures.push(`${f} ${b.selector.slice(0, 60)} @${a}: ${r.toFixed(2)}`);
        }
      }
    expect(checked).toBeGreaterThan(10);
    expect(failures).toEqual([]);
  });

  test("red and amber labels stay readable on their own tints", () => {
    // Badges like bg-destructive/10 text-destructive. In light mode styles.css darkens red text
    // (72% with black, in OKLCH) and caps amber text at lightness 0.47; dark mode uses the token.
    const m = (v: string) => /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(v);
    const enc = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
    const dec = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    const lum = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const failures: string[] = [];
    let checked = 0;
    for (const f of FILES)
      for (const b of tokenBlocks(css(f))) {
        const card = b.tokens["--card"];
        if (!card) continue;
        const dark = /\.dark\b/.test(b.selector);
        for (const [token, text] of [
          [
            "--destructive",
            (l: number, c: number, h: number) => (dark ? [l, c, h] : [l * 0.72, c * 0.72, h]),
          ],
          [
            "--warning",
            (l: number, c: number, h: number) => (dark ? [l, c, h] : [Math.min(l, 0.47), c, h]),
          ],
        ] as const) {
          const v = b.tokens[token];
          const mm = v && m(v);
          if (!mm) continue;
          const [l, c, h] = text(Number(mm[1]), Number(mm[2]), Number(mm[3]));
          const [t, base, cd] = [
            parseColor(`oklch(${l} ${c} ${h})`),
            parseColor(v),
            parseColor(card),
          ];
          if (!t || !base || !cd) continue;
          for (const a of [0.1, 0.15, 0.2]) {
            const tint = base.map((x, i) => dec(a * enc(x) + (1 - a) * enc(cd[i]!)));
            const [hi, lo] = [lum(t), lum(tint)].sort((x, y) => y - x) as [number, number];
            const r = (hi + 0.05) / (lo + 0.05);
            checked++;
            if (r < 4.5)
              failures.push(`${f} ${b.selector.slice(0, 60)} ${token} @${a}: ${r.toFixed(2)}`);
          }
        }
      }
    expect(checked).toBeGreaterThan(10);
    expect(failures).toEqual([]);
  });
});

describe("Tayfi (hub) palette", () => {
  // Review 2026-12-04 D-2/D-3: the palette is defined once, in styles.css, where every test above
  // reads it; the workspace layer only uses tokens.
  test("the workspace layer defines no colour tokens of its own", () => {
    expect(css("src/styles/hub-workspace.css")).not.toMatch(
      /--(background|foreground|card|popover|primary|secondary|muted|accent|border|input|ring)\s*:/,
    );
  });

  test("form-field edges keep 3:1 against the page, cards and muted fills in light and dark", () => {
    const hub = tokenBlocks(css("src/styles.css")).filter(
      (b) =>
        b.selector.includes('[data-color-theme="hub"]') && b.tokens["--input"]?.startsWith("#"),
    );
    expect(hub).toHaveLength(2);
    for (const b of hub)
      for (const bg of ["--background", "--card", "--muted"])
        expect(contrast(b.tokens["--input"]!, b.tokens[bg]!)!).toBeGreaterThanOrEqual(3);
  });
});
