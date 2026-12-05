import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

// Tailwind z-index layers used by the app shell (see docs/agents/interface.md, ui-z-01):
// 1 app shell · 10 local overlap · 20–30 sticky page bars and in-page popovers
// 40 site header, Archy dock, fixed save bars · 50 Radix dialogs, menus, sheets
// 60 new-version notice · 100 skip link.
const ALLOWED = new Set(["1", "10", "20", "30", "40", "50", "60", "100"]);

test("components and routes use only the documented z-index layers", () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        readFileSync(p, "utf8")
          .split("\n")
          .forEach((line, i) => {
            for (const m of line.matchAll(/(?<![\w-])z-(?:\[(\d+)\]|(\d+))(?![\w-])/g)) {
              const v = m[1] ?? m[2];
              if (!ALLOWED.has(v)) offenders.push(`${p}:${i + 1} z-${v}`);
            }
          });
      }
    }
  };
  walk("src/components");
  walk("src/routes");
  expect(offenders).toEqual([]);
});
