import { describe, expect, test } from "bun:test";
import { checkAppendOnly, checkJournal } from "./migration-check-lib";

const files = (...e: [string, string][]) => new Map(e);
const entries = [
  { idx: 0, tag: "0000_a", when: 1 },
  { idx: 1, tag: "0001_b", when: 2 },
];
const ok = files(["0000_a.sql", "select 1;"], ["0001_b.sql", "select 2;"]);

describe("append-only migrations", () => {
  test("a valid new migration passes", () => {
    const head = new Map(ok).set("0002_c.sql", "select 3;");
    expect(checkAppendOnly(ok, head)).toEqual([]);
  });
  test("edited historical SQL fails", () => {
    const head = new Map(ok).set("0000_a.sql", "select 9;");
    expect(checkAppendOnly(ok, head)).toEqual(["committed migration edited: 0000_a.sql"]);
  });
  test("deleting SQL together with its journal entry still fails", () => {
    const head = files(["0000_a.sql", "select 1;"]);
    expect(checkJournal(head, [entries[0]!])).toEqual([]);
    expect(checkAppendOnly(ok, head)).toEqual(["committed migration removed: 0001_b.sql"]);
  });
});

describe("journal consistency", () => {
  test("consistent journal passes", () => {
    expect(checkJournal(ok, entries)).toEqual([]);
  });
  test("duplicate tags are not hidden", () => {
    expect(checkJournal(ok, [...entries, { idx: 2, tag: "0001_b", when: 3 }])).toContain(
      "duplicate journal tag: 0001_b",
    );
  });
  test("duplicate indices are reported", () => {
    const errs = checkJournal(ok, [entries[0]!, { idx: 0, tag: "0001_b", when: 2 }]);
    expect(errs).toContain("duplicate journal idx: 0");
  });
  test("file without journal entry fails", () => {
    expect(checkJournal(new Map(ok).set("0002_c.sql", "x"), entries)).toContain(
      "not in journal: 0002_c.sql",
    );
  });
});
