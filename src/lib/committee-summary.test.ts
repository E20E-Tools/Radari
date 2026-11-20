import { describe, expect, test } from "bun:test";
import { periodStart, summarizeCommittee, type SummaryInput } from "./committee-summary";

const now = new Date("2026-11-11T12:00:00Z");
const input: SummaryInput = {
  requests: [
    { status: "pending", createdAt: "2026-11-01T09:00:00Z" },
    { status: "needs_info", createdAt: "2026-08-20T09:00:00Z" },
    { status: "approved", createdAt: "2026-10-25T09:00:00Z" },
    { status: "rejected", createdAt: "2025-06-01T09:00:00Z" },
  ],
  decisions: [
    { action: "approve", createdAt: "2026-10-28T09:00:00Z" },
    { action: "security_approve", createdAt: "2026-10-29T09:00:00Z" },
    { action: "reject", createdAt: "2025-06-03T09:00:00Z" },
    { action: "needs_info", createdAt: "2026-08-22T09:00:00Z" },
  ],
  agenda: [
    { decision: "move", decidedAt: "2026-11-05T09:00:00Z", appliedAt: "2026-11-06T09:00:00Z" },
    { decision: "defer", decidedAt: "2026-02-05T09:00:00Z", appliedAt: null },
    { decision: null, decidedAt: null, appliedAt: null },
  ],
};

describe("committee summary periods", () => {
  test("period starts", () => {
    expect(periodStart("this_quarter", now)?.toISOString()).toBe("2026-10-01T00:00:00.000Z");
    expect(periodStart("this_year", now)?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(periodStart("last_12_months", now)?.toISOString()).toBe("2025-12-01T00:00:00.000Z");
    expect(periodStart("last_30_days", now)?.toISOString()).toBe("2026-10-12T12:00:00.000Z");
    expect(periodStart("all_time", now)).toBeNull();
  });

  test("open requests are counted now, regardless of period", () => {
    const s = summarizeCommittee(input, "last_30_days", now);
    expect(s.open).toEqual({ total: 2, pending: 1, needsInfo: 1, oldestDays: 83 });
  });

  test("last 30 days: submissions, approvals and committee decisions in range only", () => {
    const s = summarizeCommittee(input, "last_30_days", now);
    expect(s.submitted).toBe(2);
    expect(s.approvals).toEqual({ approved: 1, securityApproved: 1, rejected: 0, needsInfo: 0 });
    expect(s.committee.total).toBe(1);
    expect(s.committee.byDecision).toEqual({ move: 1 });
    expect(s.committee.applied).toBe(1);
    expect(s.committee.undecided).toBe(1);
    expect(s.granularity).toBe("week");
  });

  test("this year counts the deferred February decision and the August info request", () => {
    const s = summarizeCommittee(input, "this_year", now);
    expect(s.submitted).toBe(3);
    expect(s.approvals.needsInfo).toBe(1);
    expect(s.committee.byDecision).toEqual({ move: 1, defer: 1 });
    expect(s.granularity).toBe("month");
    expect(s.trend).toHaveLength(11);
    expect(s.trend.find((b) => b.key === "2026-10")).toMatchObject({ submitted: 1, approved: 1 });
  });

  test("all time includes the 2025 rejection and starts the trend at the first activity", () => {
    const s = summarizeCommittee(input, "all_time", now);
    expect(s.submitted).toBe(4);
    expect(s.approvals.rejected).toBe(1);
    expect(s.trend[0]?.key).toBe("2025-06");
    expect(s.trend.reduce((n, b) => n + b.submitted, 0)).toBe(4);
  });

  test("empty data gives zeros", () => {
    const s = summarizeCommittee({ requests: [], decisions: [], agenda: [] }, "all_time", now);
    expect(s.open).toEqual({ total: 0, pending: 0, needsInfo: 0, oldestDays: null });
    expect(s.submitted).toBe(0);
    expect(s.trend).toHaveLength(1);
  });
});
