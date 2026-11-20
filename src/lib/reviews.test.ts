import { expect, test } from "bun:test";
import { badAdrLinks, buildRows, cycleDays, filterRows, validateExtension } from "./reviews";
import type { RadarItem } from "./radar-types";

const item = (id: string, extra: Partial<RadarItem> = {}) =>
  ({
    id,
    name: id,
    nameAr: id,
    ring: "adopt",
    quadrant: "q",
    status: "no-change",
    history: [],
    ...extra,
  }) as unknown as RadarItem;
const today = "2026-10-15";

test("default cycles are 90/180/365 by ring", () => {
  expect(cycleDays("adopt", "normal", [])).toBe(365);
  expect(cycleDays("trial", "normal", [])).toBe(180);
  expect(cycleDays("assess", "normal", [])).toBe(90);
});
test("configured cycle wins; critical never exceeds 90 days", () => {
  expect(
    cycleDays("adopt", "high", [{ ring: "adopt", criticality: "high", cycle_days: 120 }]),
  ).toBe(120);
  expect(cycleDays("adopt", "critical", [])).toBe(90);
});
test("flags overdue and ownerless entries", () => {
  const rows = buildRows(
    [
      item("a", { nextReviewDate: "2026-10-01" }),
      item("b", { nextReviewDate: "2026-12-01", techChampion: "Ali" }),
    ],
    [],
    today,
  );
  expect(filterRows(rows, "overdue", today).map((r) => r.item.id)).toEqual(["a"]);
  expect(filterRows(rows, "ownerless", today).map((r) => r.item.id)).toEqual(["a"]);
});
test("expired review never changes the ring", () => {
  const [r] = buildRows([item("a", { nextReviewDate: "2020-01-01" })], [], today);
  expect(r.overdue).toBe(true);
  expect(r.item.ring).toBe("adopt");
});
test("review rows use the same item date as the dashboard even if stewardship is stale", () => {
  const technology = item("a", { nextReviewDate: "2026-12-01" });
  const [row] = buildRows(
    [technology],
    [{ item_id: "a", next_review: "2026-10-01" } as never],
    today,
  );
  expect(row.due).toBe("2026-12-01");
  expect(row.overdue).toBe(false);
});
test("planned retirements include deprecation plans", () => {
  const rows = buildRows(
    [item("a")],
    [
      {
        item_id: "a",
        owner_user_id: null,
        owner_team: "",
        criticality: "normal",
        next_review: null,
        last_reviewed: null,
        plan_kind: "deprecation",
        replacement_id: null,
        migration_milestone: "",
        sunset_date: "2027-01-01",
        dependencies: [],
        adr_links: [],
        revision: 1,
      },
    ],
    today,
  );
  expect(filterRows(rows, "retiring", today)).toHaveLength(1);
});
test("extension needs a later future date and a reason", () => {
  expect(validateExtension("2026-10-01", "2026-11-01", "", today)).toBe("reason-required");
  expect(validateExtension(null, "2026-10-10", "waiting vendor", today)).toBe("not-future");
  expect(validateExtension("2026-12-01", "2026-11-01", "waiting vendor", today)).toBe("not-later");
  expect(validateExtension("2026-10-01", "2026-11-01", "waiting vendor", today)).toBeNull();
});
test("ADR links must be https", () => {
  expect(badAdrLinks(["https://a/adr-1", "http://x", "javascript:alert(1)"])).toEqual([
    "http://x",
    "javascript:alert(1)",
  ]);
});
