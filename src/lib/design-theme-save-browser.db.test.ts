import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
import { runIsolatedBrowser } from "../../scripts/isolated-browser-run";
if (!isDisposableDatabase(process.env)) throw new Error("disposable_database_required");
test("shared design Save survives reload and reaches anonymous visitors", async () => {
  for (const file of ["0091_home_builder_and_about.sql", "0103_design_theme_public.sql"]) {
    const p = Bun.spawn(
      ["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", `drizzle/migrations/${file}`],
      { stdout: "ignore", stderr: "pipe" },
    );
    const err = await new Response(p.stderr).text();
    if (await p.exited) throw new Error(err);
  }
  const projection = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-q", "-f", "drizzle/migrations/0104_site_mode_public.sql"],
    { stdout: "ignore", stderr: "pipe" },
  );
  const projectionError = await new Response(projection.stderr).text();
  if (await projection.exited) throw new Error(projectionError);
  const { code, out } = await runIsolatedBrowser("scripts/design-theme-save-browser.py");
  console.log(out);
  expect(code).toBe(0);
  expect(out).toContain("shared design Save and guest read-back passed");
}, 600000);
