import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// Reads every source file; on a busy machine that can exceed the 5 s default, so allow longer.
const SCAN_TIMEOUT_MS = 60_000;

// FIX-06: radar items change only through the atomic database functions, never direct table writes.
describe("radar item writes", () => {
  test(
    "components, routes and libraries never write radar_items directly",
    () => {
      const dir = join(import.meta.dir, "..");
      const bad = [...new Bun.Glob("{components,routes,lib}/**/*.{ts,tsx}").scanSync(dir)]
        .filter((f) => !f.endsWith(".test.ts"))
        .filter((f) =>
          /from\(\s*["']radar_items["']\s*\)\s*\.\s*(delete|insert|upsert|update)/.test(
            readFileSync(join(dir, f), "utf8"),
          ),
        );
      expect(bad).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );
});
