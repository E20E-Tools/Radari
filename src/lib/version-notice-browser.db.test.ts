import { expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

if (!isIsolatedDb()) throw new Error("disposable_database_required");
test("new-version notice appears when the served build ID changes (guest and admin)", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/version-notice-browser.py");
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("version-notice browser acceptance passed");
}, 600000);
