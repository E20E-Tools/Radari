import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Every AI entry point must pass through the database admission gate, which places the
// atomic worst-case cost hold, and must settle it through finishAi.
const root = join(import.meta.dir, "..", "..");
const src = (f: string) => readFileSync(join(root, f), "utf8");
const providerCallers = [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync(root)]
  .filter((f) => !/\.test\.tsx?$/.test(f) && f !== "src/lib/ai-budget.ts")
  .filter((f) => !f.endsWith("ai-endpoint.ts"))
  .filter((f) => /\bfetchWithBudget\(|\bsafeProviderFetch\(/.test(src(f)));

test("the known AI entry points are the only direct provider callers", () => {
  expect(providerCallers.sort()).toEqual(
    ["src/lib/ai-batch.server.ts", "src/lib/assistant-run.server.ts"].sort(),
  );
});

for (const f of providerCallers)
  test(`${f} reserves via beginAi before calling and settles via finishAi`, () => {
    const s = src(f);
    const begin = s.indexOf("beginAi(");
    expect(begin).toBeGreaterThan(-1);
    expect(begin).toBeLessThan(s.search(/\bfetchWithBudget\(/));
    expect(s).toContain("finishAi(");
  });

test("multi-call jobs raise their one shared hold before the provider loop", () => {
  const s = src("src/lib/ai-batch.server.ts");
  expect(s.match(/beginAi\(/g)?.length).toBe(1);
  expect(s.indexOf("raiseHold(")).toBeGreaterThan(s.indexOf("beginAi("));
  expect(s.indexOf("raiseHold(")).toBeLessThan(s.indexOf("for (const p of prompts)"));
});

test("the monthly review and other batch users go through runProviderBatch", () => {
  const users = [...new Bun.Glob("src/**/*.ts").scanSync(root)].filter(
    (f) => !f.endsWith(".test.ts") && /runProvider(Batch|Text)\(/.test(src(f)),
  );
  for (const f of users)
    expect(/fetchWithBudget\(|safeProviderFetch\(/.test(src(f))).toBe(
      f === "src/lib/ai-batch.server.ts",
    );
});
