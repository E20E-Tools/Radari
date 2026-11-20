import { expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

test.skipIf(!isIsolatedDb())(
  "Settings batch 2 isolated browser acceptance",
  async () => {
    const { code, out } = await runIsolatedBrowser("scripts/review-batch2-browser.py", {
      E2E_AAL: "aal2",
    });
    console.log(out);
    expect(code).toBe(0);
    expect(out).toContain("batch2 browser acceptance passed");
  },
  300000,
);
