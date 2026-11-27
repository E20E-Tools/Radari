import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
// Installs the staged AI report/dashboard builder SQL into this run's disposable database only.
beforeAll(async () => {
  const p = Bun.spawn(
    [
      "psql",
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      "drizzle/migrations/0156_ai_view_builder.sql",
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  if (await p.exited) throw new Error("ai view builder installation failed");
});
test("AI report and dashboard builder: hand-off, preview, pin, unpin, delete, export", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/ai-view-builder-browser.py", {
    E2E_AAL: "aal2",
  });
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("ai view builder browser passed");
}, 600000);
