import { expect, test, describe } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Permissions isolated browser acceptance (admin UI)", () => {
  test("Create account, edit groups, effective access, matrix saves, guarded delete", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/perm-admin-ui-browser.py");
    console.log(out);
    expect(code).toBe(0);
    expect(out).toContain("perm admin UI acceptance passed");
  }, 900000);
});
