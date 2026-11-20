import { expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

if (!isIsolatedDb()) throw new Error("disposable_database_required");
test("entry, radar, technologies, technology, settings and manage render English LTR only", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/english-only-browser.py");
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("English-only acceptance passed");
}, 600000);
