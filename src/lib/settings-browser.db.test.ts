import { expect, test, describe } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Settings isolated browser acceptance", () => {
  test("desktop Settings per role, light/dark, six Settings styles", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/settings-browser.py", {
      E2E_AAL: "aal2",
    });
    expect(code).toBe(0);
    expect(out).toContain("settings browser acceptance");
  }, 900000);
});
