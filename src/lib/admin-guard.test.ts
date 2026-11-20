import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

// FIX-10: admin-only server functions must use the shared active-admin guard, not has_role('admin').
test("no server function checks has_role admin directly", () => {
  const dir = "src/lib";
  const offenders = readdirSync(dir)
    .filter((f) => f.endsWith(".functions.ts"))
    .filter((f) =>
      /rpc\(\s*"has_role"[\s\S]{0,120}?_role:\s*"admin"/.test(readFileSync(`${dir}/${f}`, "utf8")),
    );
  expect(offenders).toEqual([]);
});
