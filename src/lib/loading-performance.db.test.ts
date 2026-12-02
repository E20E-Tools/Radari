import { expect, test, describe } from "bun:test";
import { stopServer } from "../../scripts/isolated-browser-run";
import { isDisposableDatabase } from "../../scripts/disposable-db";
const isolated =
  process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB && isDisposableDatabase(process.env);
describe.skipIf(!isolated)("Loading performance isolated browser acceptance", () => {
  test("loads in parallel with fixed pending space and preserves role/MFA/export gates", async () => {
    const env = {
      ...process.env,
      VITE_SUPABASE_URL: "https://e2e-isolated-local.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
      VITE_SUPABASE_PROJECT_ID: "e2e",
      SUPABASE_URL: "http://127.0.0.1:54999",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
      SUPABASE_SERVICE_ROLE_KEY: "e2e-not-a-real-key",
      HTTP_PROXY: "http://127.0.0.1:9",
      HTTPS_PROXY: "http://127.0.0.1:9",
      NO_PROXY: "localhost,127.0.0.1",
      E2E_APP_URL: "http://localhost:8091",
    };
    const server = Bun.spawn(
      [
        "bun",
        "--bun",
        "node_modules/.bin/vite",
        "dev",
        "--host",
        "localhost",
        "--port",
        "8091",
        "--strictPort",
      ],
      { env, stdout: "ignore", stderr: "ignore" },
    );
    try {
      let ready = false;
      for (let i = 0; i < 90; i++) {
        try {
          ready = (await fetch(`${env.E2E_APP_URL}/auth`, { signal: AbortSignal.timeout(3000) }))
            .ok;
        } catch {
          /* local startup only */
        }
        if (ready) break;
        await Bun.sleep(1000);
      }
      expect(ready).toBe(true);
      const p = Bun.spawn(["python3", "scripts/loading-performance-browser.py"], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [out, err, code] = await Promise.all([
        new Response(p.stdout).text(),
        new Response(p.stderr).text(),
        p.exited,
      ]);
      console.log(out + err);
      expect(code).toBe(0);
      expect(out).toContain("loading performance browser acceptance");
    } finally {
      await stopServer(server);
    }
  }, 600000);
});
