import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("stale code files after a deploy", () => {
  test("ask the new-version notice instead of reloading the page", () => {
    const src = readFileSync(join(import.meta.dir, "stale-chunk.ts"), "utf8");
    expect(src).toContain("reportStaleBuildSuspected(true)");
    expect(src).not.toContain("location.reload");
  });
});
