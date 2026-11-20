import { expect, test } from "bun:test";
import { changesReport, gapsReport, reviewReport, summaryReport } from "./ready-reports";
import type { RadarItem } from "./radar-types";

const it = (o: Partial<RadarItem>) =>
  ({
    id: "a",
    name: "A",
    quadrant: "q",
    ring: "adopt",
    status: "no-change",
    tags: [],
    description: "",
    rationale: "",
    history: [],
    ...o,
  }) as RadarItem;
const today = new Date("2026-11-20T00:00:00Z");

test("summary counts per section and ring with a total row", () => {
  const r = summaryReport([it({}), it({ id: "b", ring: "hold" })], [{ id: "q", name: "Tools" }]);
  expect(r.table.rows).toEqual([
    ["Tools", 1, 0, 0, 1, 2],
    ["Total", 1, 0, 0, 1, 2],
  ]);
});

test("review status lists overdue first, then due soon, then no date", () => {
  const r = reviewReport(
    [
      it({ name: "Late", nextReviewDate: "2026-11-10" }),
      it({ name: "Soon", nextReviewDate: "2026-12-01" }),
      it({ name: "Later", nextReviewDate: "2027-06-01" }),
      it({ name: "None" }),
    ],
    today,
  );
  expect(r.table.rows.map((x) => [x[0], x[4]])).toEqual([
    ["Late", "Overdue"],
    ["Soon", "Due in 30 days"],
    ["None", "No date"],
  ]);
  expect(r.headline).toBe("1 overdue · 1 due in 30 days");
});

test("gaps and changes", () => {
  expect(gapsReport([it({ techChampion: "X" })]).table.rows[0]?.[3]).toBe(6);
  const c = changesReport(
    [
      it({
        history: [
          { date: "2026-10-01", ring: "assess", note: "" },
          { date: "2026-11-01", ring: "trial", note: "ok" },
        ],
      }),
    ],
    90,
    today,
  );
  expect(c.table.rows).toEqual([
    ["2026-11-01", "A", "Assess", "Trial", "ok"],
    ["2026-10-01", "A", "New", "Assess", ""],
  ]);
});
