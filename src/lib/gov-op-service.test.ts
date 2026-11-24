import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GOV_MEMBER_OPS, govOpService } from "./gov";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, "utf8");

// govMutate op → database function, from the run() switch.
const server = read("src/lib/gov.functions.ts");
const opRpc = new Map(
  [...server.matchAll(/case "([a-z_]+)":\s*return call\(ctx, "(gov_[a-z_]+)"/g)].map((m) => [
    m[1],
    m[2],
  ]),
);
const schemaOps = [
  ...server
    .slice(
      server.indexOf('const op = z.discriminatedUnion("op"'),
      server.indexOf("export type GovOp"),
    )
    .matchAll(/op: z\.literal\("([a-z_]+)"\)/g),
].map((m) => m[1]);

// Latest definition of each gov_* function across the Drizzle history.
const migrations = readdirSync(`${root}drizzle/migrations`)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => read(`drizzle/migrations/${f}`))
  .join("\n");
function body(fn: string): string {
  const re = new RegExp(
    String.raw`CREATE (?:OR REPLACE )?FUNCTION public\.${fn}\(([\s\S]*?)END \$\$;`,
    "g",
  );
  const all = [...migrations.matchAll(re)];
  expect(all.length).toBeGreaterThan(0);
  return all[all.length - 1][1];
}
/** A member op asks only for committee read access and has no chair/manager-only check. */
function memberLevel(fn: string): boolean {
  const b = body(fn);
  return (
    /gov_require\('read'\)/.test(b) &&
    !/role = 'chair'/.test(b) &&
    !/NOT \(public\.gov_is_manager/.test(b)
  );
}

describe("committee op services", () => {
  test("every govMutate op maps to a database function", () => {
    expect(schemaOps.length).toBeGreaterThan(20);
    expect(schemaOps.filter((op) => !opRpc.has(op))).toEqual([]);
  });

  test("member ops match the database permission levels", () => {
    const fromSql = schemaOps.filter((op) => memberLevel(opRpc.get(op)!)).sort();
    expect([...GOV_MEMBER_OPS].sort()).toEqual(fromSql);
  });

  test("manager, chair and secretary ops need committee.manage", () => {
    for (const op of ["decide", "fast_track", "minutes_approve", "meeting_save", "member_save"])
      expect(govOpService(op)).toBe("committee.manage");
    for (const op of GOV_MEMBER_OPS) expect(govOpService(op)).toBe("committee.view");
  });

  test("unknown ops fail towards committee.manage", () =>
    expect(govOpService("not_an_op")).toBe("committee.manage"));
});
