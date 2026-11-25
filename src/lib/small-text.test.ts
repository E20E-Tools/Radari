import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const files = (dir: string, ext: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : p.endsWith(ext) ? [p] : [];
  });

/**
 * Text people read stays at 12px or more. SVG text inside the radar is exempt: its size is in
 * chart units and scales with the chart (names keep an 11px screen floor, see label-layout.ts).
 * Decorative number rings are SVG and aria-hidden, so they are listed here by class.
 */
const SVG_TEXT_FILES = ["components/radar/RadarAxisLabels.tsx", "components/radar/styles/"];
const DECORATIVE_SVG_CLASSES = new Set(["mission-bezel-num", "ch-numeral", "dp-azimuth"]);

describe("small text", () => {
  test("no HTML component sets a text size below 12px", () => {
    const bad: string[] = [];
    for (const f of [
      ...files(join(ROOT, "components"), ".tsx"),
      ...files(join(ROOT, "routes"), ".tsx"),
    ]) {
      const rel = f.slice(ROOT.length + 1).replaceAll("\\", "/");
      if (SVG_TEXT_FILES.some((s) => rel.startsWith(s))) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g))
        if (Number(m[1]) < 12) bad.push(`${rel}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });

  test("stylesheets keep readable text at 12px or more", () => {
    const bad: string[] = [];
    for (const f of files(join(ROOT, "styles"), ".css").concat(join(ROOT, "styles.css"))) {
      let selector = "";
      for (const line of readFileSync(f, "utf8").split("\n")) {
        if (line.includes("{")) selector = line;
        const m = /font-size:\s*(\d+(?:\.\d+)?)px/.exec(line);
        if (!m || Number(m[1]) >= 12) continue;
        const cls = /\.([\w-]+)\s*\{/.exec(selector)?.[1] ?? "";
        if (!DECORATIVE_SVG_CLASSES.has(cls))
          bad.push(`${f.slice(ROOT.length + 1)}: ${selector.trim()} ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
