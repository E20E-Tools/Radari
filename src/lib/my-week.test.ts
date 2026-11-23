import { expect, test } from "bun:test";
import { addDays, reviewsDue } from "./my-week";

test("adds days across month ends", () => {
  expect(addDays("2026-11-23", 14)).toBe("2026-12-07");
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
});

test("lists overdue and soon-due reviews, soonest first, and ignores later or missing dates", () => {
  const rows = [
    { item_id: "later", next_review: "2027-02-01" },
    { item_id: "soon", next_review: "2026-12-01" },
    { item_id: "none", next_review: null },
    { item_id: "late", next_review: "2026-11-01" },
  ];
  expect(reviewsDue(rows, "2026-11-23")).toEqual([
    { itemId: "late", date: "2026-11-01", overdue: true },
    { itemId: "soon", date: "2026-12-01", overdue: false },
  ]);
});
