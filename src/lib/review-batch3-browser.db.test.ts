import { expect, test, beforeAll } from "bun:test";
import { isIsolatedDb, runIsolatedBrowser } from "../../scripts/isolated-browser-run";

beforeAll(async () => {
  if (!isIsolatedDb()) throw new Error("disposable_database_required");
  const staged = Bun.file("supabase/pending/login_style_public.sql");
  for (const file of [
    Bun.file("drizzle/migrations/0091_home_builder_and_about.sql"),
    (await staged.exists()) ? staged : Bun.file("drizzle/migrations/0106_login_style_public.sql"),
  ]) {
    const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-q", "-c", await file.text()], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const err = await new Response(p.stderr).text();
    if (await p.exited) throw new Error(err);
  }
});
test("six sign-in designs isolated acceptance", async () => {
  const { code, out } = await runIsolatedBrowser("scripts/review-batch3-browser.py", {
    E2E_AAL: "aal2",
    BATCH3_STYLES: process.env.BATCH3_STYLES ?? "",
  });
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("batch3 browser acceptance passed");
}, 600000);
