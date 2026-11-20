import { beforeAll, expect, test, describe } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
import { installBatchG } from "../../scripts/batch-g-install";

// The committee UI now needs the batch G schema (rules, recusals, circulation); install it first.
beforeAll(() => (isIsolatedDb() ? installBatchG() : undefined));

describe.skipIf(!isIsolatedDb())("Governance committee isolated browser acceptance", () => {
  test("meeting to apply-to-radar with exports, dark phone and request status", async () => {
    const { code, out } = await runIsolatedBrowser("scripts/committee-flow-browser.py", {
      E2E_AAL: "aal2",
    });
    console.log(out);
    expect(code).toBe(0);
    expect(out).toContain("committee-flow browser acceptance");
  }, 900000);
});
