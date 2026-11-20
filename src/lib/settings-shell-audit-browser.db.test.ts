import { expect, test, describe } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Settings shell audit (15 Nov 2026) isolated browser", () => {
  test("real ManageShell desktop/phone: search, focus, URL, Save/Discard, leave guard, roles", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/settings-shell-audit-browser.py", {
      E2E_AAL: "aal2",
    });
    console.log(out);
    expect(code).toBe(0);
  }, 900000);
});
