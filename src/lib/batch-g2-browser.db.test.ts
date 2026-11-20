import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
import { installBatchG } from "../../scripts/batch-g-install";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
beforeAll(() => installBatchG());
test("isolated conflicts, circulation self-voting, register, follow-up and public card (en/ar)", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/batch-g2-browser.py", {
    E2E_AAL: "aal2",
  });
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("batch G2 browser passed");
}, 580000);
