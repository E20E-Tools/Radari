import { describe, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Customer UX review capture (real app, isolated)", () => {
  test("Settings pins and assistant on phone, desktop and short phone viewports", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/customer-ux-review-browser.py", {
      E2E_AAL: "aal2",
    });
    console.log(out);
    expect(code).toBe(0);
  }, 600_000);
});
