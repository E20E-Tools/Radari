import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// /_authenticated starts each child's feature guard early from staticData.feature
// (src/routes/_authenticated/route.tsx). A tag that drifted from the guard's key would only
// waste the early read (the guard re-reads its own key), but it would also silently lose the
// speed-up, so keep the two equal.
const dir = join(import.meta.dir, "..", "routes", "_authenticated");

describe("feature tags on /_authenticated routes", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
  for (const file of files) {
    const source = readFileSync(join(dir, file), "utf8");
    const guarded = [...source.matchAll(/guardFeatureRoute\("([a-z_]+)"\)/g)].map((m) => m[1]);
    if (guarded.length === 0) continue;
    test(`${file} tags staticData.feature with its guard key`, () => {
      expect(new Set(guarded).size).toBe(1);
      const tag = /staticData:\s*\{[^}]*feature:\s*"([a-z_]+)"/.exec(source)?.[1];
      expect(tag).toBe(guarded[0]);
    });
  }
});
