import { describe, expect, test } from "bun:test";
import {
  NEW_STATUS_DAYS,
  effectiveStatus,
  keepStoredStatus,
  publicRecordStatus,
  toStatusDateMap,
  withEffectiveStatus,
} from "./item-status";
import type { RadarItem } from "./radar-types";

const DAY = 86_400_000;
const seen = Date.UTC(2026, 10, 6, 21, 42);
const at = (days: number) => seen + days * DAY;
const firstSeenAt = new Date(seen).toISOString();

describe("New status expiry", () => {
  test("the limit is 90 days", () => expect(NEW_STATUS_DAYS).toBe(90));
  test("day 89 is still New and day 90 is not", () => {
    expect(effectiveStatus({ status: "new" }, { firstSeenAt, now: at(89) })).toBe("new");
    expect(effectiveStatus({ status: "new" }, { firstSeenAt, now: at(90) })).toBe("no-change");
  });
  test("a completed review clears New immediately", () => {
    expect(
      effectiveStatus({ status: "new" }, { firstSeenAt, lastReviewedAt: "2026-11-07", now: at(1) }),
    ).toBe("no-change");
  });
  test("non-new statuses are unchanged, even after 90 days or a review", () => {
    for (const status of ["moved-in", "moved-out", "no-change"] as const)
      expect(
        effectiveStatus({ status }, { firstSeenAt, lastReviewedAt: "2026-11-07", now: at(400) }),
      ).toBe(status);
  });
  test("the older of the change log and the timeline counts as first seen", () => {
    const item = { status: "new" as const, history: [{ date: "2026-10" }] };
    // 2026-10 = 1 Oct: day 90 is 30 Dec.
    expect(effectiveStatus(item, { firstSeenAt, now: Date.UTC(2026, 11, 29) })).toBe("new");
    expect(effectiveStatus(item, { firstSeenAt, now: Date.UTC(2026, 11, 30) })).toBe("no-change");
  });
  test("unknown first-seen date never expires New", () => {
    expect(effectiveStatus({ status: "new" }, { now: at(1000) })).toBe("new");
  });
});

describe("one rule for public and signed-in views", () => {
  const dates = toStatusDateMap([
    { item_id: "a", first_seen_at: firstSeenAt, last_reviewed_at: null },
    { item_id: "b", first_seen_at: firstSeenAt, last_reviewed_at: "2026-11-08T00:00:00Z" },
  ]);
  const item = (id: string): RadarItem =>
    ({ id, status: "new", history: [] }) as unknown as RadarItem;
  test("store list and public record agree", () => {
    for (const days of [10, 89, 90, 200]) {
      const shown = withEffectiveStatus([item("a"), item("b")], dates, at(days));
      const pub = ["a", "b"].map(
        (id) => publicRecordStatus({ id, status: "new", history: [] }, dates, at(days))["status"],
      );
      expect(shown.map((i) => i.status)).toEqual(pub as never);
    }
  });
  test("saving an untouched expired item keeps the stored status", () => {
    const stored = item("b");
    const [shown] = withEffectiveStatus([stored], dates, at(5));
    expect(shown!.status).toBe("no-change");
    expect(keepStoredStatus({ ...shown! }, stored, shown).status).toBe("new");
    expect(keepStoredStatus({ ...shown!, status: "moved-in" }, stored, shown).status).toBe(
      "moved-in",
    );
  });
});

test("an unknown stored status displays as no-change, never a raw key", () => {
  expect(effectiveStatus({ status: "unchanged" as never }, { now: Date.now() })).toBe("no-change");
  expect(effectiveStatus({ status: "moved-in" }, { now: Date.now() })).toBe("moved-in");
});
