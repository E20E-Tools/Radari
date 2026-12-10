import { expect, test, describe } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

describe.skipIf(!isIsolatedDb())("Quarterly report PDF downloads", () => {
  test("Q3 and Q4 PDFs match the seeded change log and public decisions", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/quarterly-pdf-browser.py", {
      E2E_AAL: "aal2",
    });
    expect(code).toBe(0);
    expect(out).toContain("PASS Q3:");
    expect(out).toContain("PASS Q4:");
  }, 900000);
});
