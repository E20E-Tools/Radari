import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Measures WCAG contrast of every Settings style token pair (light + dark) straight from the CSS. */
const css = readFileSync(join(import.meta.dir, "../styles/settings-styles.css"), "utf8");

type Rgba = [number, number, number, number];
function oklchToRgb(l: number, c: number, hDeg: number, a = 1): Rgba {
  const h = (hDeg * Math.PI) / 180;
  const A = c * Math.cos(h),
    B = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m_ = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s_ = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_;
  const g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_;
  const b = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return [clamp(r), clamp(g), clamp(b), a]; // linear sRGB
}
function parse(v: string): Rgba {
  const m = v.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/);
  if (!m) throw new Error(`unparsed colour ${v}`);
  return oklchToRgb(+m[1]!, +m[2]!, +m[3]!, m[4] ? +m[4] : 1);
}
const over = (top: Rgba, under: Rgba): Rgba => [
  top[0] * top[3] + under[0] * (1 - top[3]),
  top[1] * top[3] + under[1] * (1 - top[3]),
  top[2] * top[3] + under[2] * (1 - top[3]),
  1,
];
const lum = (c: Rgba) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const ratio = (a: Rgba, b: Rgba) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
function block(selector: string): Record<string, string> {
  const i = css.indexOf(`${selector} {`);
  if (i < 0) throw new Error(`missing ${selector}`);
  const body = css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
  );
}
const PAIRS: [string, string][] = [
  ["foreground", "background"],
  ["card-foreground", "card"],
  ["muted-foreground", "card"],
  ["muted-foreground", "muted"],
  ["muted-foreground", "background"],
  ["primary-foreground", "primary"],
  ["primary", "card"],
  ["accent-foreground", "accent"],
  ["ss-sidebar-fg", "ss-sidebar"],
  ["ss-sidebar-muted", "ss-sidebar"],
  ["ss-sidebar-active-fg", "ss-sidebar-active"],
];
const STYLES = ["ocean", "midnight", "emerald", "sunset", "royal"];

describe("Settings styles meet WCAG AA (4.5:1) for text", () => {
  for (const id of STYLES)
    for (const dark of [false, true]) {
      const sel = `${dark ? ":root.dark " : ""}[data-settings-style="${id}"]`;
      it(`${id} ${dark ? "dark" : "light"}`, () => {
        const t = block(sel);
        const bg = parse(t.background!);
        const get = (k: string): Rgba | null => {
          const v =
            t[k] ??
            (k === "ss-sidebar-fg"
              ? t.foreground
              : k === "ss-sidebar-muted"
                ? t["muted-foreground"]
                : undefined);
          if (!v || !v.startsWith("oklch")) return null;
          const c = parse(v);
          const card = over(parse(t.card!), bg);
          return over(c, k === "background" || k === "ss-sidebar" ? bg : card);
        };
        const fails: string[] = [];
        let min = 99;
        for (const [fg, back] of PAIRS) {
          const b = back === "ss-sidebar" && !t["ss-sidebar"]?.startsWith("oklch") ? bg : get(back);
          const f = get(fg);
          if (!b || !f) continue;
          const r = ratio(f, b);
          min = Math.min(min, r);
          if (r < 4.5) fails.push(`${fg} on ${back}: ${r.toFixed(2)}`);
        }
        expect(fails).toEqual([]);
        expect(min).toBeGreaterThanOrEqual(4.5);
        if (process.env.SHOW_CONTRAST) console.log(id, dark ? "dark" : "light", min.toFixed(2));
      });
    }
});

/** Classic keeps the site theme, so measure the base light (:root) and dark (.dark) tokens. */
describe("Classic Settings style (site theme) meets WCAG AA", () => {
  const site = readFileSync(join(import.meta.dir, "../styles.css"), "utf8");
  const siteBlock = (selector: string): Record<string, string> => {
    const i = site.indexOf(`\n${selector} {`);
    if (i < 0) throw new Error(`missing ${selector}`);
    const body = site.slice(site.indexOf("{", i) + 1, site.indexOf("}", i));
    return Object.fromEntries(
      [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
    );
  };
  for (const [name, selector] of [
    ["light", ":root"],
    ["dark", ".dark"],
  ] as const)
    it(`classic ${name}`, () => {
      const t = siteBlock(selector);
      const bg = parse(t.background!);
      const card = over(parse(t.card!), bg);
      const fails: string[] = [];
      let min = 99;
      for (const [fg, back] of PAIRS) {
        if (fg.startsWith("ss-")) continue; // classic sidebar reuses foreground/accent tokens
        const f = t[fg],
          b = t[back];
        if (!f?.startsWith("oklch") || !b?.startsWith("oklch")) continue;
        const under = back === "background" ? bg : card;
        const r = ratio(over(parse(f), over(parse(b), under)), over(parse(b), under));
        min = Math.min(min, r);
        if (r < 4.5) fails.push(`${fg} on ${back}: ${r.toFixed(2)}`);
      }
      expect(fails).toEqual([]);
      expect(min).toBeGreaterThanOrEqual(4.5);
      if (process.env.SHOW_CONTRAST) console.log("classic", name, min.toFixed(2));
    });
});
