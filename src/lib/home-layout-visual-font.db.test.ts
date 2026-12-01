import { expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

if (!isIsolatedDb()) throw new Error("disposable_database_required");
test("active Home pointer, pixel parity, contrast and actual font glyph coverage", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/home-layout-visual-font.py");
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("Home visual font acceptance passed");
}, 5_400_000); // 90 minutes: ~20 on a good CI runner; a loaded local machine needs far longer
