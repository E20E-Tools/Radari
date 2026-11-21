import { expect, test } from "bun:test";
import { decisionTimes, median } from "./decision-time";

const base = { payload: { name: "X" } } as never;
const r = (o: Record<string, unknown>) => ({ ...(base as object), ...o }) as never;

test("median handles odd, even and empty lists", () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([1, 2, 3, 4])).toBe(2.5);
  expect(median([])).toBeNull();
});

test("measures submit→decision and decision→publish, by type, month and open age", () => {
  const now = new Date("2026-11-21T00:00:00Z");
  const rep = decisionTimes(
    [
      r({
        id: "a",
        kind: "move",
        status: "approved",
        created_at: "2026-11-01T00:00:00Z",
        decided_at: "2026-11-05T00:00:00Z",
        published_at: "2026-11-06T00:00:00Z",
      }),
      r({
        id: "b",
        kind: "add",
        status: "rejected",
        created_at: "2026-10-01T00:00:00Z",
        decided_at: "2026-10-11T00:00:00Z",
        published_at: null,
      }),
      r({
        id: "c",
        kind: "add",
        status: "pending",
        created_at: "2026-11-11T00:00:00Z",
        decided_at: null,
        published_at: null,
      }),
    ],
    now,
  );
  expect(rep.overall.decided).toBe(2);
  expect(rep.overall.toDecision).toBe(7);
  expect(rep.overall.toPublish).toBe(1);
  expect(rep.byKind.map((k) => k.key)).toEqual(["add", "move"]);
  expect(rep.byMonth.at(-1)).toMatchObject({ key: "2026-11", decided: 1, toDecision: 4 });
  expect(rep.byMonth).toHaveLength(6);
  expect(rep.open).toMatchObject({ count: 1, medianAge: 10 });
});
