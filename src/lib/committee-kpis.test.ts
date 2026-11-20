import { describe, expect, it } from "vitest";
import {
  committeeKpis,
  median,
  quarterKey,
  type KpiAgendaRow,
  type KpiInput,
} from "./committee-kpis";

const now = new Date("2026-11-14T12:00:00Z");
const row = (p: Partial<KpiAgendaRow> & { id: string }): KpiAgendaRow => ({
  meetingId: "m1",
  title: "Tech",
  itemId: null,
  sourceKind: "radar",
  sourceRef: null,
  createdAt: "2026-10-01T00:00:00Z",
  decidedAt: null,
  outcome: null,
  decision: null,
  appliedAt: null,
  ...p,
});
const input = (p: Partial<KpiInput>): KpiInput => ({
  agenda: [],
  meetings: [],
  attendance: [],
  members: [],
  actions: [],
  ...p,
});

describe("committee KPIs", () => {
  it("average days from agenda add to decision, decided items only", () => {
    const k = committeeKpis(
      input({
        agenda: [
          row({
            id: "a",
            outcome: "approved",
            decision: "no_change",
            decidedAt: "2026-10-11T00:00:00Z",
          }),
          row({
            id: "b",
            outcome: "rejected",
            decision: "no_change",
            decidedAt: "2026-10-06T00:00:00Z",
          }),
          row({ id: "c" }),
        ],
      }),
      "12m",
      now,
    );
    expect(k.decisions).toBe(2);
    expect(k.avgDaysToDecision).toBe(7.5);
  });

  it("attendance rate per member over held and finalized meetings only; samples labelled", () => {
    const k = committeeKpis(
      input({
        meetings: [
          { id: "m1", status: "finalized", meetsAt: "2026-09-01T00:00:00Z" },
          { id: "m2", status: "held", meetsAt: "2026-10-01T00:00:00Z" },
          { id: "m3", status: "review", meetsAt: "2026-12-01T00:00:00Z" },
        ],
        members: [
          { id: "x", fullName: "Sara", isSample: true, active: true },
          { id: "y", fullName: "Omar", isSample: false, active: true },
        ],
        attendance: [
          { meetingId: "m1", memberId: "x", status: "present" },
          { meetingId: "m2", memberId: "x", status: "apologised" },
          { meetingId: "m3", memberId: "x", status: "invited" },
          { meetingId: "m1", memberId: "y", status: "present" },
          { meetingId: "m2", memberId: "y", status: "present" },
        ],
      }),
      "12m",
      now,
    );
    expect(k.attendance.map((a) => [a.fullName, a.present, a.listed, a.rate, a.isSample])).toEqual([
      ["Omar", 2, 2, 1, false],
      ["Sara", 1, 2, 0.5, true],
    ]);
    expect(k.attendanceRate).toBe(0.75);
  });

  it("items deferred two or more times, grouped by technology", () => {
    const def = (id: string, d: string, itemId: string | null, title = "Tech") =>
      row({ id, itemId, title, outcome: "deferred", decision: "defer", decidedAt: d });
    const k = committeeKpis(
      input({
        agenda: [
          def("1", "2026-03-01T00:00:00Z", "kafka", "Kafka"),
          def("2", "2026-06-01T00:00:00Z", "kafka", "Kafka"),
          row({
            id: "3",
            itemId: "kafka",
            title: "Kafka",
            outcome: "approved",
            decision: "move",
            decidedAt: "2026-09-01T00:00:00Z",
          }),
          def("4", "2026-06-01T00:00:00Z", "once"),
        ],
      }),
      "12m",
      now,
    );
    expect(k.repeatDeferrals).toEqual([
      { key: "item:kafka", title: "Kafka", deferrals: 2, latest: "approved" },
    ]);
  });

  it("share of approved radar changes applied and median days to apply", () => {
    const ap = (id: string, decidedAt: string, appliedAt: string | null) =>
      row({ id, outcome: "approved", decision: "move", decidedAt, appliedAt });
    const k = committeeKpis(
      input({
        agenda: [
          ap("1", "2026-10-01T00:00:00Z", "2026-10-03T00:00:00Z"),
          ap("2", "2026-10-01T00:00:00Z", "2026-10-11T00:00:00Z"),
          ap("3", "2026-10-01T00:00:00Z", null),
          row({
            id: "4",
            outcome: "approved",
            decision: "no_change",
            decidedAt: "2026-10-01T00:00:00Z",
          }),
        ],
      }),
      "12m",
      now,
    );
    expect([k.approvedChanges, k.appliedChanges, k.medianDaysToApply]).toEqual([3, 2, 6]);
    expect(k.appliedRate).toBeCloseTo(2 / 3);
  });

  it("open and overdue follow-ups", () => {
    const k = committeeKpis(
      input({
        actions: [
          { status: "open", dueDate: "2026-11-01" },
          { status: "in_progress", dueDate: "2026-12-01" },
          { status: "done", dueDate: "2026-01-01" },
        ],
      }),
      "12m",
      now,
    );
    expect([k.openActions, k.overdueActions]).toEqual([2, 1]);
  });

  it("decisions per quarter and the 12-month window", () => {
    const k = committeeKpis(
      input({
        agenda: [
          row({ id: "1", outcome: "approved", decision: "add", decidedAt: "2026-02-01T00:00:00Z" }),
          row({
            id: "2",
            outcome: "deferred",
            decision: "defer",
            decidedAt: "2026-02-15T00:00:00Z",
          }),
          row({
            id: "3",
            outcome: "rejected",
            decision: "no_change",
            decidedAt: "2026-10-15T00:00:00Z",
          }),
          row({
            id: "4",
            outcome: "changes_requested",
            decision: "defer",
            decidedAt: "2024-10-15T00:00:00Z",
          }),
        ],
      }),
      "12m",
      now,
    );
    expect(k.perPeriod.map((b) => [b.key, b.total, b.approved, b.deferred, b.rejected])).toEqual([
      ["2026-Q1", 2, 1, 1, 0],
      ["2026-Q4", 1, 0, 0, 1],
    ]);
    const old = row({
      id: "4",
      outcome: "changes_requested",
      decision: "defer",
      decidedAt: "2024-10-15T00:00:00Z",
    });
    expect(committeeKpis(input({ agenda: [old] }), "all", now).perPeriod[0]).toMatchObject({
      key: "2024-Q4",
      changesRequested: 1,
    });
  });

  it("helpers", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(quarterKey(Date.UTC(2026, 11, 31))).toBe("2026-Q4");
  });

  it("empty committee has no averages", () => {
    const k = committeeKpis(input({}), "12m", now);
    expect([k.avgDaysToDecision, k.attendanceRate, k.appliedRate, k.medianDaysToApply]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});
