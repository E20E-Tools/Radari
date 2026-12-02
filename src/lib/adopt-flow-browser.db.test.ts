import { expect, test } from "bun:test";
import { stopServer } from "../../scripts/isolated-browser-run";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw new Error("Adopt browser flow requires the disposable database runner");

// Same isolation as the E2E security suite (see that file). Isolated app server: the backend is the suite's local stand-in (server) and a Playwright-answered
// address (browser); outbound traffic is forced through a dead proxy, so nothing can reach the hosted
// project, email, webhooks or AI providers.
const PORT = "8093";
const appEnv: Record<string, string> = {
  ...(process.env as Record<string, string>),
  VITE_SUPABASE_URL: "https://e2e-isolated-local.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
  VITE_SUPABASE_PROJECT_ID: "e2e",
  SUPABASE_URL: "http://127.0.0.1:54997",
  E2E_BACKEND_PORT: "54997",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_local_only",
  SUPABASE_SERVICE_ROLE_KEY: "e2e-not-a-real-key",
  CRON_SECRET: "e2e-cron-secret-not-sent",
  RESEND_API_KEY: "",
  // Any server-side request to a non-local host goes to a dead proxy, so it fails instead of leaving.
  HTTP_PROXY: "http://127.0.0.1:9",
  HTTPS_PROXY: "http://127.0.0.1:9",
  NO_PROXY: "localhost,127.0.0.1",
  E2E_APP_URL: `http://localhost:${PORT}`,
};

async function waitForApp(url: string, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(5000) })).ok) return true;
    } catch {
      /* not up yet */
    }
    await Bun.sleep(1000);
  }
  return false;
}

test("Browser flow: move request → cyber clearance → approve → Adopt", async () => {
  const server = Bun.spawn(
    [
      "bun",
      "--bun",
      "node_modules/.bin/vite",
      "dev",
      "--host",
      "localhost",
      "--port",
      PORT,
      "--strictPort",
    ],
    { env: appEnv, stdout: "ignore", stderr: "ignore" },
  );
  try {
    expect(await waitForApp(`http://localhost:${PORT}/auth`, 120_000)).toBe(true);
    const p = Bun.spawn(["python3", "e2e/flows/adopt_flow.py"], {
      env: appEnv,
      stdout: "pipe",
      stderr: "pipe",
    });
    const code = await p.exited;
    const output = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
    console.log(output);
    expect(output).toContain("Adopt browser flow passed");
    expect(code).toBe(0);
  } finally {
    await stopServer(server);
  }
}, 600_000);
