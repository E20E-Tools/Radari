import { describe, expect, test } from "bun:test";
import {
  DEFAULT_SLA,
  addWorkingDays,
  isWorkingDay,
  overdueSummary,
  parseSla,
  riyadhDay,
  slaChip,
  slaState,
  trackStage,
  trackerSteps,
  workingDaysLeft,
  type TrackedRequest,
} from "./request-sla";
import { COMMITTEE_PREFIX } from "./requests";

// 2026-11-15 is a Sunday; Riyadh is UTC+3.
const riyadh = (isoLocal: string) => new Date(`${isoLocal}+03:00`);
const base: TrackedRequest = {
  status: "pending",
  created_at: "2026-11-15T06:00:00.000Z",
  updated_at: "2026-11-15T06:00:00.000Z",
  conversation: [],
  published_at: null,
  decided_at: null,
  committee_outcome: null,
};

describe("Saudi working days (Sun–Thu)", () => {
  test("Friday and Saturday are weekend days", () => {
    expect(isWorkingDay(riyadhDay(riyadh("2026-11-20T10:00:00").getTime()))).toBe(false); // Fri
    expect(isWorkingDay(riyadhDay(riyadh("2026-11-21T10:00:00").getTime()))).toBe(false); // Sat
    expect(isWorkingDay(riyadhDay(riyadh("2026-11-22T10:00:00").getTime()))).toBe(true); // Sun
  });
  test("5 working days from Sunday ends Sunday next week (skips Fri/Sat)", () => {
    expect(addWorkingDays(riyadh("2026-11-15T09:00:00"), 5).toISOString()).toBe(
      riyadh("2026-11-22T23:59:59.999").toISOString(),
    );
  });
  test("a Thursday-evening start counts from Sunday", () => {
    expect(addWorkingDays(riyadh("2026-11-19T22:30:00"), 1).toISOString()).toBe(
      riyadh("2026-11-22T23:59:59.999").toISOString(),
    );
  });
  test("a weekend start counts from Sunday", () => {
    expect(addWorkingDays(riyadh("2026-11-21T08:00:00"), 2).toISOString()).toBe(
      riyadh("2026-11-23T23:59:59.999").toISOString(),
    );
  });
  test("10 working days span two weekends", () => {
    expect(addWorkingDays(riyadh("2026-11-15T09:00:00"), 10).toISOString()).toBe(
      riyadh("2026-11-29T23:59:59.999").toISOString(),
    );
  });
  test("UTC late evening already belongs to the next Riyadh day", () => {
    // 22:30 UTC Thursday = 01:30 Friday in Riyadh → counting starts Sunday.
    expect(addWorkingDays("2026-11-19T22:30:00.000Z", 1).toISOString()).toBe(
      riyadh("2026-11-22T23:59:59.999").toISOString(),
    );
  });
  test("working days left ignores the weekend", () => {
    const due = riyadh("2026-11-22T23:59:59.999");
    expect(workingDaysLeft(riyadh("2026-11-19T12:00:00"), due)).toBe(1); // Thu → Sun
    expect(workingDaysLeft(riyadh("2026-11-22T08:00:00"), due)).toBe(0);
  });
});

describe("status chip thresholds", () => {
  const due = riyadh("2026-11-26T23:59:59.999"); // Thursday
  test("more than 2 working days left is on track", () => {
    expect(slaChip(due, riyadh("2026-11-22T09:00:00"), 2)).toBe("on_track"); // Sun: 4 left
  });
  test("2 or fewer working days left is due soon", () => {
    expect(slaChip(due, riyadh("2026-11-24T09:00:00"), 2)).toBe("due_soon"); // Tue: 2 left
    expect(slaChip(due, riyadh("2026-11-26T18:00:00"), 2)).toBe("due_soon"); // due today
  });
  test("after the deadline is overdue", () => {
    expect(slaChip(due, riyadh("2026-11-27T00:00:01"), 2)).toBe("overdue");
  });
  test("a zero due-soon window only flags the due day", () => {
    expect(slaChip(due, riyadh("2026-11-25T09:00:00"), 0)).toBe("on_track");
    expect(slaChip(due, riyadh("2026-11-26T09:00:00"), 0)).toBe("due_soon");
  });
});

describe("stage tracker", () => {
  test("new request: submitted, first-review deadline and expected decision", () => {
    const s = slaState(base, DEFAULT_SLA, riyadh("2026-11-16T09:00:00"));
    expect(s.stage).toBe("submitted");
    expect(s.stageDue?.toISOString()).toBe(riyadh("2026-11-22T23:59:59.999").toISOString());
    expect(s.decisionDue?.toISOString()).toBe(riyadh("2026-12-06T23:59:59.999").toISOString());
    expect(s.chip).toBe("on_track");
    expect(trackerSteps(base).map((x) => `${x.id}:${x.state}`)).toEqual([
      "submitted:current",
      "in_review:upcoming",
      "decided:upcoming",
      "applied:upcoming",
    ]);
  });
  test("a reviewer comment starts In review and its own clock", () => {
    const r = { ...base, review_started_at: riyadh("2026-11-17T10:00:00").toISOString() };
    const s = slaState(r, DEFAULT_SLA, riyadh("2026-11-18T09:00:00"));
    expect(s.stage).toBe("in_review");
    expect(s.enteredAt).toBe(r.review_started_at);
    expect(s.stageDue?.toISOString()).toBe(riyadh("2026-12-01T23:59:59.999").toISOString());
  });
  test("an unanswered request past its first-review target is overdue", () => {
    expect(slaState(base, DEFAULT_SLA, riyadh("2026-11-23T08:00:00")).chip).toBe("overdue");
  });
  test("committee hand-off adds the committee step with its date", () => {
    const r: TrackedRequest = {
      ...base,
      committee_outcome: "pending",
      conversation: [
        {
          author: "admin",
          action: "comment",
          message: `${COMMITTEE_PREFIX}: needs a vote`,
          date: "2026-11-17T08:00:00.000Z",
        },
      ],
    };
    expect(trackStage(r)).toBe("committee");
    expect(trackerSteps(r).map((x) => `${x.id}:${x.state}:${x.date ?? "-"}`)).toEqual([
      "submitted:done:2026-11-15T06:00:00.000Z",
      "in_review:done:2026-11-17T08:00:00.000Z",
      "committee:current:2026-11-17T08:00:00.000Z",
      "decided:upcoming:-",
      "applied:upcoming:-",
    ]);
    expect(slaState(r, DEFAULT_SLA).stageDue?.toISOString()).toBe(
      addWorkingDays("2026-11-17T08:00:00.000Z", 10).toISOString(),
    );
  });
  test("changes requested pauses the clock and shows the outcome", () => {
    const r: TrackedRequest = {
      ...base,
      status: "needs_info",
      conversation: [
        {
          author: "admin",
          action: "needs_info",
          message: "Licence?",
          date: "2026-11-16T08:00:00Z",
        },
      ],
    };
    expect(slaState(r).chip).toBe("waiting");
    const decided = trackerSteps(r).find((x) => x.id === "decided");
    expect(decided).toEqual({
      id: "decided",
      state: "current",
      date: "2026-11-16T08:00:00Z",
      outcome: "changes_requested",
    });
  });
  test("after the requester answers, In review restarts from the reply", () => {
    const r: TrackedRequest = {
      ...base,
      conversation: [
        {
          author: "admin",
          action: "needs_info",
          message: "Licence?",
          date: "2026-11-16T08:00:00Z",
        },
        { author: "requester", action: "reply", message: "MIT", date: "2026-11-18T08:00:00Z" },
      ],
    };
    expect(slaState(r).enteredAt).toBe("2026-11-18T08:00:00Z");
  });
  test("applied request: every step done, approved outcome, no SLA chip", () => {
    const r: TrackedRequest = {
      ...base,
      status: "approved",
      decided_at: "2026-11-18T08:00:00Z",
      published_at: "2026-11-19T08:00:00Z",
      conversation: [
        { author: "admin", action: "approved", message: "ok", date: "2026-11-18T08:00:00Z" },
      ],
    };
    const steps = trackerSteps(r);
    expect(steps.every((x) => x.state === "done")).toBe(true);
    expect(steps.find((x) => x.id === "decided")?.outcome).toBe("approved");
    expect(slaState(r).chip).toBeNull();
  });
});

describe("settings and overview", () => {
  test("parseSla enforces bounds", () => {
    expect(parseSla({ submitted: 5, inReview: 10, committee: 10, dueSoon: 2 })).toEqual({
      ...DEFAULT_SLA,
      holidays: [],
    });
    expect(parseSla({ submitted: 0, inReview: 10, committee: 10, dueSoon: 2 })).toBeNull();
    expect(parseSla({ submitted: 5, inReview: 61, committee: 10, dueSoon: 2 })).toBeNull();
    expect(parseSla(null)).toBeNull();
  });
  test("overdue summary counts open overdue requests and this week's new ones", () => {
    const now = riyadh("2026-12-10T09:00:00");
    const old = { ...base, created_at: "2026-10-01T06:00:00.000Z" };
    const recent = { ...base, created_at: riyadh("2026-11-26T09:00:00").toISOString() };
    const fresh = { ...base, created_at: riyadh("2026-12-09T09:00:00").toISOString() };
    const done = { ...old, status: "rejected" as const, decided_at: "2026-10-02T00:00:00Z" };
    expect(overdueSummary([old, recent, fresh, done], DEFAULT_SLA, now)).toEqual({
      overdue: 2,
      thisWeek: 1,
    });
  });
});
