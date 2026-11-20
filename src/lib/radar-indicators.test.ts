import { describe, expect, it } from "vitest";
import {
  computeIndicators,
  countIndicators,
  licenceNeedsReview,
  parseIndicatorSettings,
  parseReviewDay,
  reviewState,
  securityState,
  visibleKinds,
} from "./radar-indicators";

const today = new Date(2026, 10, 6, 23, 30); // 6 Nov 2026, late evening local time

describe("review dates", () => {
  it("yesterday is overdue, today is not", () => {
    expect(reviewState("2026-11-05", today)).toBe("overdue");
    expect(reviewState("2026-11-06", today)).toBe("soon");
  });
  it("within 30 days is soon, day 31 is not", () => {
    expect(reviewState("2026-12-06", today)).toBe("soon");
    expect(reviewState("2026-12-07", today)).toBeNull();
  });
  it("uses the calendar day even with a UTC timestamp suffix", () => {
    expect(reviewState("2026-11-06T00:00:00Z", today)).toBe("soon");
  });
  it("ignores missing or invalid dates", () => {
    expect(reviewState(undefined, today)).toBeNull();
    expect(reviewState("", today)).toBeNull();
    expect(reviewState("soon", today)).toBeNull();
    expect(parseReviewDay("2026-02-30")).toBeNull();
  });
});

describe("security status", () => {
  it.each([
    ["Not approved", "blocked"],
    ["NOT APPROVED", "blocked"],
    ["rejected", "blocked"],
    ["Blocked", "blocked"],
    ["Pending review", "pending"],
    ["pending", "pending"],
    ["Approved", null],
    ["", null],
  ])("%s → %s", (input, out) => expect(securityState(input)).toBe(out));
});

describe("licences", () => {
  it.each(["AGPL-3.0", "SSPL", "BUSL-1.1", "BSL 1.1", "Proprietary", "Commercial"])(
    "%s needs review",
    (l) => expect(licenceNeedsReview(l)).toBe(true),
  );
  it.each(["MIT", "Apache-2.0", "LGPL-2.1", "BSL-1.0", ""])("%s is fine", (l) =>
    expect(licenceNeedsReview(l)).toBe(false),
  );
});

describe("compute and count", () => {
  it("combines groups and respects visibility", () => {
    const ind = computeIndicators(
      { status: "new", nextReviewDate: "2026-01-01", securityStatus: "pending", license: "AGPL" },
      today,
    );
    expect(ind).toEqual({ change: "new", review: "overdue", security: "pending", licence: true });
    expect(
      visibleKinds(ind, { change: false, review: true, security: false, licence: true }),
    ).toEqual(["review-overdue", "licence-review"]);
    const counts = countIndicators([ind, computeIndicators({ status: "no-change" }, today)]);
    expect(counts["review-overdue"]).toBe(1);
    expect(counts.new).toBe(1);
  });
  it("settings default to all on", () => {
    expect(parseIndicatorSettings(null)).toEqual({
      change: true,
      review: true,
      security: true,
      licence: true,
    });
    expect(parseIndicatorSettings({ review: false }).review).toBe(false);
  });
});
