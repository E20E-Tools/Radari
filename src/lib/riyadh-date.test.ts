import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { riyadhToday } from "./riyadh-date";

describe("riyadhToday", () => {
  test("Riyadh's day starts at 21:00 UTC", () => {
    expect(riyadhToday(new Date("2026-12-04T20:59:59Z"))).toBe("2026-12-04");
    expect(riyadhToday(new Date("2026-12-04T21:00:00Z"))).toBe("2026-12-05");
  });
  test("the last three UTC hours already count as tomorrow, across a month and year end", () => {
    expect(riyadhToday(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
    expect(riyadhToday(new Date("2026-02-28T23:00:00Z"))).toBe("2026-03-01");
  });
});

// Review 2026-12-04 L-1: screens must compute "today" like the server and the database (Riyadh),
// otherwise an item is overdue on one screen and due on another for three hours every night.
// Download file names and daily hash salts may keep the UTC day.
test("no screen computes today from the UTC day", () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        readFileSync(p, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (/today/i.test(line) && line.includes("new Date().toISOString().slice(0, 10)"))
              offenders.push(`${p}:${i + 1}`);
          });
      }
    }
  };
  walk("src/components");
  walk("src/routes");
  expect(offenders).toEqual([]);
});
