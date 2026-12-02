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
    return await runStreaming(["python3", script], env);
  } finally {
    await stopServer(server);
  }
}
