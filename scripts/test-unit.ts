// Explicit selection avoids relying on glob ignore semantics for production-backed tests.
import { fileURLToPath } from "node:url";

// fileURLToPath (not URL.pathname) so the root also resolves on Windows ("C:\…", not "/C:/…").
const root = fileURLToPath(new URL("../", import.meta.url));
const files = [
  ...new Bun.Glob("src/**/*.test.ts").scanSync(root),
  ...new Bun.Glob("src/**/*.test.tsx").scanSync(root),
  ...new Bun.Glob("scripts/*.test.ts").scanSync(root),
]
  // Glob returns backslashes on Windows; the OWN_PROCESS names below use forward slashes.
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => !/\.(?:api|db|ingestion)\.test\.ts$/.test(file))
  .sort();
if (!files.length) throw new Error("No unit tests selected");
// Files that must load the real framework/auth modules, which other files replace with module mocks;
// they run in their own process so no mock leaks in either direction.
const OWN_PROCESS = new Set([
  // Replaces the admin guard and the component map module.
  "src/lib/code-map-guard.test.ts",
  // Renders real page components (router, Start), which other files replace with module mocks.
  "src/components/dependencies/dependencies-render.test.tsx",
  "src/lib/assistant-run-budget.test.ts",
  "src/lib/ai-entry-points.test.ts",
  "src/lib/assistant-transport.test.ts",
  // Mocks ./ai-run.server partially; ai-usage.test.ts needs the real exports.
  "src/lib/monthly-review.test.ts",
]);
const run = async (list: string[]) =>
  list.length
    ? await Bun.spawn(["bun", "test", "--preload", "./scripts/unit-network-guard.ts", ...list], {
        cwd: root,
        stdout: "inherit",
        stderr: "inherit",
      }).exited
    : 0;
const shared = await run(files.filter((f) => !OWN_PROCESS.has(f)));
// Each real-module/mock seam needs its own process, not one shared isolated batch.
let own = 0;
for (const file of files.filter((f) => OWN_PROCESS.has(f))) {
  const code = await run([file]);
  own ||= code;
}
process.exit(shared || own);
