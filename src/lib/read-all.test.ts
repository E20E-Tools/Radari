import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { READ_PAGE, readAll } from "./read-all";

const table = (n: number) => Array.from({ length: n }, (_, i) => i);
const source = (rows: number[], calls: [number, number][] = []) => ({
  calls,
  page: (from: number, to: number) => {
    calls.push([from, to]);
    return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
  },
});

describe("readAll", () => {
  test("reads past the server's 1000-row cap in pages", async () => {
    const s = source(table(2500));
    const r = await readAll(s.page);
    expect(r.data).toHaveLength(2500);
    expect(r.truncated).toBe(false);
    expect(s.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });
  test("an exact multiple of the page size needs one more empty read", async () => {
    const s = source(table(READ_PAGE));
    expect((await readAll(s.page)).data).toHaveLength(READ_PAGE);
    expect(s.calls).toHaveLength(2);
  });
  test("stops at the cap and reports that rows were left", async () => {
    const r = await readAll(source(table(5000)).page, 3000);
    expect(r.data).toHaveLength(3000);
    expect(r.truncated).toBe(true);
  });
  test("returns the error and the rows read so far", async () => {
    let n = 0;
    const r = await readAll<number>(() =>
      Promise.resolve(
        n++ === 0 ? { data: table(READ_PAGE), error: null } : { data: null, error: "boom" },
      ),
    );
    expect(r.error).toBe("boom");
    expect(r.data).toHaveLength(READ_PAGE);
  });
});

// One request returns at most 1000 rows; larger reads go through readAll (review L-2).
test("no single request asks for more than 1000 rows", () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        readFileSync(p, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (/^\s*(\*|\/\/)/.test(line)) return;
            const m = line.match(/\.limit\((\d[\d_]*)\)/);
            if (m && Number(m[1].replace(/_/g, "")) > READ_PAGE) offenders.push(`${p}:${i + 1}`);
          });
      }
    }
  };
  walk("src");
  expect(offenders).toEqual([]);
});
