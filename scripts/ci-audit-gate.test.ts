// Guards the CI job's two prerequisites: the dependency-audit gate was raised from `high` to
// `moderate` once the lockfile reported zero moderate advisories, and the python browser suites
// must keep the packages they import installed. A silent lowering of the gate (or a non-blocking
// step) would let known moderate advisories through; a missing pip package fails the suite in CI
// only, because the developer machine already has the module.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const auditNotes = readFileSync(new URL("../docs/DEPENDENCY-AUDIT.md", import.meta.url), "utf8");

test("ci.yml dependency audit blocks at moderate severity or stricter", () => {
  const step = ci.match(/- name: Dependency audit[\s\S]*?\n\s*run: (.+)/);
  expect(step, "ci.yml must keep a dependency audit step").not.toBeNull();
  const command = step![1].trim();
  expect(command).toContain("bun audit");
  const level = command.match(/--audit-level=(\w+)/)?.[1];
  expect(["low", "moderate"]).toContain(level);
  expect(command).not.toMatch(/\|\|\s*true/);
});

test("the audit notes document the same gate as ci.yml", () => {
  expect(auditNotes).toMatch(/blocks on \*\*moderate\*\*/);
});

// The python suites' own imports, minus the standard library and the local modules
// (fixtures, disposable_db).
const PY_SUITES = ["e2e/security/run.py", "e2e/security/fixtures.py", "scripts/u12-browser.py"];
const NOT_PACKAGES = new Set([
  "__future__",
  "annotations",
  "asyncio",
  "base64",
  "dataclasses",
  "disposable_db",
  "fixtures",
  "http",
  "json",
  "os",
  "pathlib",
  "re",
  "secrets",
  "subprocess",
  "sys",
  "tempfile",
  "threading",
  "time",
  "urllib",
]);

test("ci.yml installs every third-party module the python browser suites import", () => {
  const pip = ci.match(/python3 -m pip install ([^\n]+)/);
  expect(pip, "ci.yml must install the python suites' packages").not.toBeNull();
  const installed = new Set(pip![1].trim().split(/\s+/));
  const needed = new Set<string>();
  for (const file of PY_SUITES) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    for (const match of source.matchAll(/^(?:import|from)\s+([a-z_][a-z0-9_]*)/gm))
      needed.add(match[1]);
  }
  const missing = [...needed].filter((name) => !NOT_PACKAGES.has(name) && !installed.has(name));
  expect(missing).toEqual([]);
});
