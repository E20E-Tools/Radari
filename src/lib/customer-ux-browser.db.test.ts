import { describe, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Customer UX isolated browser acceptance", () => {
  test("Settings pins and assistant Close/Stop/future storage on desktop and phone", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/customer-ux-browser.py", {
      E2E_AAL: "aal2",
    });
    console.log(out);
    expect(code).toBe(0);
  }, 600_000);
});
