/**
 * Windows only: stops this checkout's vite dev servers that a browser test left running.
 * A test that hits its time limit never reaches its own cleanup, and on Windows killing bun
 * leaves vite's node child holding its port, so every later browser test failed to start
 * (2 Dec 2026). The DB runners call this after each run. Elsewhere it does nothing.
 * Only test servers are stopped: they all start with `--strictPort`, which `bun run dev` does not
 * use, so a developer's own dev server from this checkout keeps running (review, 3 Dec 2026).
 */
import { join } from "node:path";

export function stopStrayDevServers(root: string): number {
  if (process.platform !== "win32") return 0;
  const vite = join(root, "node_modules", "vite", "bin", "vite.js");
  const script =
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | " +
    "Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:STRAY_VITE) -and $_.CommandLine.Contains(' dev ') -and $_.CommandLine.Contains('--strictPort') } | " +
    "ForEach-Object { $_.ProcessId }";
  const r = Bun.spawnSync(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, STRAY_VITE: vite },
    stdout: "pipe",
    stderr: "ignore",
  });
  const pids = r.stdout
    .toString()
    .split(/\s+/)
    .filter((p) => /^\d+$/.test(p));
  for (const pid of pids)
    Bun.spawnSync(["taskkill", "/PID", pid, "/T", "/F"], { stdout: "ignore", stderr: "ignore" });
  if (pids.length) console.log(`(stopped ${pids.length} leftover dev server(s) from this run)`);
  return pids.length;
}
