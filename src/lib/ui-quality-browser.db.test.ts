import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
import { runStreaming } from "../../scripts/isolated-browser-run";

if (!isDisposableDatabase(process.env))
  throw new Error("UI quality gate requires the disposable database runner");

// Same isolation as the E2E security suite (see that file). Isolated app server: the backend is the suite's local stand-in (server) and a Playwright-answered
// address (browser); outbound traffic is forced through a dead proxy, so nothing can reach the hosted
// project, email, webhooks or AI providers.
const PORT = "8094";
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

test("UI quality gate: key pages pass axe, layout, target-size and naming checks", async () => {
  // A dev server left over from an earlier run would answer instead of this one (2 Dec 2026).
  expect(await waitForApp(`http://localhost:${PORT}/auth`, 1_000)).toBe(false);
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
    // The first dev-server request compiles the app: ~230 s on a slow Windows machine (1 Dec 2026).
    expect(await waitForApp(`http://localhost:${PORT}/auth`, 300_000)).toBe(true);
    // Progress prints page by page while the gate runs.
    const { code, out: output } = await runStreaming(
      ["python3", "e2e/flows/ui_quality.py"],
      appEnv,
    );
    expect(output).toContain("UI quality gate passed");
    expect(code).toBe(0);
  } finally {
    // On Windows killing bun leaves vite's node child holding the port for the next run (2 Dec 2026).
    if (process.platform === "win32")
      Bun.spawnSync(["taskkill", "/PID", String(server.pid), "/T", "/F"], {
        stdout: "ignore",
        stderr: "ignore",
      });
    server.kill();
    await server.exited;
  }
}, 7_200_000); // Four viewports over ~60 pages; a slow machine compiles each on first visit.
