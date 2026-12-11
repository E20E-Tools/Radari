/**
 * Shared runner for isolated browser acceptance: starts a local app wired to the fake local
 * backend (all outbound traffic blocked) and runs one Playwright script against it.
 */
import { closeSync, openSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

/**
 * Stops a dev server started with Bun.spawn. On Windows killing bun leaves vite's node child
 * running and holding its port, so later runs talked to a stale server or hung (2 Dec 2026);
 * there the whole process tree is stopped.
 */
export async function stopServer(server: { pid: number; kill(): void; exited: Promise<number> }) {
  if (process.platform === "win32")
    Bun.spawnSync(["taskkill", "/PID", String(server.pid), "/T", "/F"], {
      stdout: "ignore",
      stderr: "ignore",
    });
  server.kill();
  await server.exited;
}

/**
 * Runs a browser script and shows its output as it arrives (long runs show progress page by
 * page), while also returning all of it for the test's assertions. Reading both pipes while the
 * script runs also avoids a full pipe stalling it.
 */
export async function runStreaming(
  cmd: string[],
  env: Record<string, string | undefined>,
): Promise<{ code: number; out: string }> {
  const p = Bun.spawn(cmd, {
    env: { ...env, PYTHONUNBUFFERED: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const tee = async (stream: ReadableStream<Uint8Array>, sink: NodeJS.WriteStream) => {
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of stream) {
      const part = decoder.decode(chunk, { stream: true });
      text += part;
      sink.write(part);
    }
    return text + decoder.decode();
  };
  const [out, err, code] = await Promise.all([
    tee(p.stdout, process.stdout),
    tee(p.stderr, process.stderr),
    p.exited,
  ]);
  return { code, out: out + err };
}

/**
 * Visits the main pages once on a freshly started dev server, so compiling and dependency
 * bundling (which reloads open pages) finish before a suite times its first page. Never fails:
 * the suite's own checks decide. See e2e/warm_app.py.
 */
export async function warmApp(env: Record<string, string | undefined>) {
  await runStreaming(["python3", "e2e/warm_app.py"], env);
}

export async function runIsolatedBrowser(
  script: string,
  extra: Record<string, string> = {},
): Promise<{ code: number; out: string }> {
  const env = { ...process.env, ...ISOLATED_APP_ENV, ...extra };
  // The app's own output stays on disk and is shown only when the script fails, so a server-side
  // error (for example an SSR failure recorded as a critical ops alert) is visible in CI.
  const appLog = join(tmpdir(), "isolated-app-8091.log");
  const appLogFd = openSync(appLog, "w");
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
    { env, stdout: appLogFd, stderr: appLogFd },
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
    if (!ready) {
      await showAppLog(appLog);
      return { code: 1, out: "local app did not start" };
    }
    // Sign-in only: the warm-up counts against each test's own time limit, and the full warm-up
    // (about a minute) pushed two suites past theirs (11 Dec 2026).
    await warmApp({ ...env, E2E_WARM_PATHS: "/auth" });
    const result = await runStreaming(["python3", script], env);
    if (result.code !== 0) await showAppLog(appLog);
    return result;
  } finally {
    await stopServer(server);
    closeSync(appLogFd);
  }
}

/** Prints the end of the local app's log (synthetic data only: fake keys, disposable DB). */
async function showAppLog(path: string, lines = 120) {
  const file = Bun.file(path);
  if (!(await file.exists())) return;
  const tail = (await file.text())
    .split(/\r\n|\n/)
    .slice(-lines)
    .join("\n");
  process.stderr.write(
    `\n--- local app log (last ${lines} lines) ---\n${tail}\n--- end of app log ---\n`,
  );
}
