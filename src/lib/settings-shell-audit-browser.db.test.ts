import { expect, test, describe } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Desktop Settings isolated browser", () => {
  test("search, legacy URLs, role guards and persistence across reloads", async () => {
    const { code } = await runIsolatedBrowser("scripts/settings-shell-audit-browser.py", {
      E2E_AAL: "aal2",
    });
    expect(code).toBe(0);
  }, 900000);
});
