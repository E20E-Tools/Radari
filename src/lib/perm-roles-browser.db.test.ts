import { expect, test, describe } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Permissions isolated browser acceptance (editor/viewer)", () => {
  test("No access hides menu and page, view-only technology is locked, viewer unchanged", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/perm-roles-browser.py");
    console.log(out);
    expect(code).toBe(0);
    expect(out).toContain("perm roles browser acceptance");
  }, 900000);
});
