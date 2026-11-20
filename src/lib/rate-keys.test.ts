import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Pure source scan: each server function's rate key must name that function only. */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".functions.ts")) out.push(p);
  }
  return out;
}

type Fn = { name: string; method: string; keys: string[] };
function parse(src: string): Fn[] {
  const re = /export const (\w+) = createServerFn\(\s*\{\s*method:\s*"(\w+)"/g;
  const hits = [...src.matchAll(re)];
  return hits.map((m, i) => {
    const body = src.slice(m.index!, hits[i + 1]?.index ?? src.length);
    const keys = [...body.matchAll(/requireAuthRate\([^,]+,\s*"([^"]+)"/g)].map((k) => k[1]);
    return { name: m[1], method: m[2], keys };
  });
}

const files = walk(join(import.meta.dir, ".."));

describe("server function rate-limit keys", () => {
  test("every key's last segment equals its own export name", () => {
    const bad: string[] = [];
    for (const f of files)
      for (const fn of parse(readFileSync(f, "utf8")))
        for (const k of fn.keys)
          if (k.split(":").pop() !== fn.name) bad.push(`${f}: ${fn.name} uses ${k}`);
    expect(bad).toEqual([]);
  });

  test("every governance committee POST handler has exactly one own key", () => {
    const fns = parse(readFileSync(join(import.meta.dir, "gov.functions.ts"), "utf8"));
    expect(fns.filter((f) => f.method === "POST").length).toBeGreaterThanOrEqual(3);
    const bad = fns
      .filter((f) => f.method === "POST")
      .filter((f) => f.keys.length !== 1 || f.keys[0] !== `governance:${f.name}`)
      .map((f) => `${f.name}: ${f.keys.join(",") || "none"}`);
    expect(bad).toEqual([]);
  });
});
