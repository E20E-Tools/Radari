import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Rule: AI services are available to signed-in users only.
const files = [
  "assistant.functions.ts",
  "ai-insights.functions.ts",
  "ai-suggest.functions.ts",
  "ai-classify.functions.ts",
  "request-advice.functions.ts",
];
describe("AI services require a signed-in user", () => {
  for (const f of files)
    it(`${f}: every server function uses requireSupabaseAuth`, () => {
      const src = readFileSync(`src/lib/${f}`, "utf8");
      const fns = src.split("createServerFn(").slice(1);
      expect(fns.length).toBeGreaterThan(0);
      for (const fn of fns) expect(fn.slice(0, 300)).toContain("requireSupabaseAuth");
    });
});
