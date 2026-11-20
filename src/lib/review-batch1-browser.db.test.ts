import { expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
test.skipIf(!isIsolatedDb())(
  "batch1 browser sign-in and assistant acceptance",
  async () => {
    const { code, out } = await runIsolatedBrowser("scripts/review-batch1-browser.py", {
      REVIEW_BASELINE: process.env.REVIEW_BASELINE ?? "0",
    });
    console.log(out);
    expect(code).toBe(0);
  },
  300000,
);
