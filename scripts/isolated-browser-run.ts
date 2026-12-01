/**
 * Shared runner for isolated browser acceptance: starts a local app wired to the fake local
 * backend (all outbound traffic blocked) and runs one Playwright script against it.
 */
import { isDisposableDatabase } from "./disposable-db";
export const ISOLATED_APP_ENV = {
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
  // The isolated tests send `cf-connecting-ip` as the edge would; trust it on these local servers.
  CLIENT_IP_SOURCE: "cloudflare",
};

// Same boundary as the permission runner, so the Windows temp folder is accepted too.
export const isIsolatedDb = () => isDisposableDatabase(process.env);

export async function runIsolatedBrowser(
  script: string,
  extra: Record<string, string> = {},
): Promise<{ code: number; out: string }> {
  const env = { ...process.env, ...ISOLATED_APP_ENV, ...extra };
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
    // The first request compiles the app: ~230 s on a slow Windows machine (1 Dec 2026).
    for (let i = 0; i < 300 && !ready; i++) {
      try {
        ready = (await fetch(`${env.E2E_APP_URL}/auth`, { signal: AbortSignal.timeout(3000) })).ok;
      } catch {
        /* local startup only */
      }
      if (!ready) await Bun.sleep(1000);
    }
    if (!ready) return { code: 1, out: "local app did not start" };
    const p = Bun.spawn(["python3", script], { env, stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    return { code, out: out + err };
  } finally {
    server.kill();
    await server.exited;
  }
}
