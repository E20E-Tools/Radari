import { beforeAll, expect, test } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";
if (!isIsolatedDb()) throw new Error("disposable_database_required");
beforeAll(async () => {
  for (const name of [
    "0088_technology_policy",
    "0099_perm_foundation",
    "0100_perm_user_groups",
    "0101_perm_groups_matrix",
  ]) {
    const p = Bun.spawn(
      ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", `drizzle/migrations/${name}.sql`],
      { stdout: "ignore", stderr: "inherit" },
    );
    if (await p.exited) throw new Error("fixture installation failed");
  }
  const pending = Bun.file("supabase/pending/evaluation_reminder.sql");
  const p = Bun.spawn(
    [
      "psql",
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      await (
        (await pending.exists())
          ? pending
          : Bun.file("drizzle/migrations/0107_evaluation_reminder.sql")
      ).text(),
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  if (await p.exited) throw new Error("reminder installation failed");
});
test("isolated adoption tour and Settings preview", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/adoption-browser.py", {
    E2E_AAL: "aal2",
  });
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("adoption browser passed");
}, 300000);
