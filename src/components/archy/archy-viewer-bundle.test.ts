import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
// Reads every source file; on a busy machine that can exceed the 5 s default, so allow longer.
const SCAN_TIMEOUT_MS = 60_000;

const root = join(import.meta.dirname, "..", "..", "..");
const pkg = ["@google", "model-viewer"].join("/");
const bundle = join(root, "public", "archy", "model-viewer.min.js");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

/**
 * The viewer registers a custom element at module load, so it must never reach the server
 * bundle: when it did, server rendering threw "HTMLElement is not defined" and every page
 * on the published site answered 500.
 */
describe("Archy 3D viewer stays out of the server bundle", () => {
  it(
    "no app source imports the viewer package by name",
    () => {
      const offenders = sourceFiles(join(root, "src"))
        .filter((file) => readFileSync(file, "utf8").includes(pkg))
        .map((file) => file.slice(root.length + 1));
      expect(offenders).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it("serves a self-hosted viewer bundle from public/", () => {
    expect(existsSync(bundle)).toBe(true);
    expect(statSync(bundle).size).toBeGreaterThan(100_000);
  });
});
