import { describe, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Review follow-up (real app, isolated)", () => {
  test("header site name never cut off; assistant Stop note scoped to its storage record", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/review-followup-browser.py", {
      E2E_AAL: "aal2",
    });
    console.log(out);
    expect(code).toBe(0);
  }, 600_000);
});
