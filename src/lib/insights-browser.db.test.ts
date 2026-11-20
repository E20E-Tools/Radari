import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
beforeAll(async () => {
  const name = [...new Bun.Glob("drizzle/migrations/*_batch_e_insights.sql").scanSync(".")][0];
  if (!name) throw new Error("batch E migration missing");
  const p = Bun.spawn(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", name], {
    stdout: "ignore",
    stderr: "inherit",
  });
  if (await p.exited) throw new Error("batch E installation failed");
});
test("isolated feedback widget and Searches & feedback reports", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/insights-browser.py", {
    E2E_AAL: "aal2",
  });
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("insights browser passed");
}, 400000);
