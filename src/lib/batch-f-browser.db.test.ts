import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
import { installBatchF } from "../../scripts/batch-f-install";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
beforeAll(installBatchF);
test("isolated request tracker, targets and Teams channel setup (loopback stub only)", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/batch-f-browser.py", {
    E2E_AAL: "aal2",
    E2E_WEBHOOK_STUB: "http://127.0.0.1:18931/teams",
    TEAMS_WEBHOOK_URL:
      "https://prod-12.westeurope.logic.azure.com:443/workflows/e2e/triggers/manual/paths/invoke?sig=e2e",
  });
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("batch F browser passed");
}, 500000);
