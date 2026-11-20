import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
import { installBatchG } from "../../scripts/batch-g-install";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
beforeAll(() => installBatchG());
test("isolated pre-read pack, calendar invite, live meeting mode, minutes draft and KPIs (en/ar)", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/batch-g3-browser.py", {
    E2E_AAL: "aal2",
  });
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("batch G3 browser passed");
}, 590000);
