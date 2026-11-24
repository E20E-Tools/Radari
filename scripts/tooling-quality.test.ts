import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const pkg = JSON.parse(read("package.json"));

test("lint separates cached ESLint from standalone repository formatting", () => {
  expect(pkg.scripts["lint:eslint"]).toBe(
    "eslint . --cache --cache-location node_modules/.cache/eslint",
  );
  expect(pkg.scripts["format:check"]).toBe("prettier --check .");
  expect(pkg.scripts.lint).toBe("bun run lint:eslint && bun run format:check");
  expect(pkg.scripts.check).toBe("bun run typecheck && bun run lint && bun run test:unit");
  expect(pkg.devDependencies["eslint-plugin-prettier"]).toBeUndefined();
  expect(pkg.devDependencies["eslint-config-prettier"]).toBeDefined();
  expect(read("eslint.config.js")).not.toMatch(/eslint-plugin-prettier|prettier\/prettier/);
});

test("CI quality failures have independent types, lint, format and unit steps", () => {
  const quality = read(".github/workflows/ci.yml").split("\n  # Each matrix")[0];
  for (const command of ["typecheck", "lint:eslint", "format:check", "test:unit"])
    expect(quality).toMatch(new RegExp(`run: bun(?: --no-env-file)? run ${command}(?:\\n|$)`));
  expect(quality).not.toMatch(/run: bun run lint\s*\n/);
});

test("lint and format exclude generated output and bundled mascot code", () => {
  for (const path of ["eslint.config.js", ".prettierignore"]) {
    const source = read(path);
    for (const excluded of [
      "routeTree.gen.ts",
      ".oj-cache",
      "dist",
      ".output",
      "drizzle/**/meta/**",
      "public/archy/*.min.js",
      "bun.lock",
    ])
      expect(source).toContain(excluded);
  }
});

test("bun.lock resolves packages only from the public npm registry", () => {
  // Allowed: the default registry ("" or registry.npmjs.org) and SheetJS's official xlsx tarball.
  const urls = [...read("bun.lock").matchAll(/"(https?:\/\/[^"]+\.tgz)"/g)].map((m) => m[1]);
  const foreign = urls.filter(
    (url) =>
      !url.startsWith("https://registry.npmjs.org/") &&
      !url.startsWith("https://cdn.sheetjs.com/xlsx-"),
  );
  expect(foreign).toEqual([]);
});
