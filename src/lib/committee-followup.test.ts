import { describe, expect, test } from "bun:test";
import {
  circulationPhase,
  committeeAttention,
  daysSince,
  mattersArising,
  unappliedApproved,
  validCirculationDays,
  validRecusalReason,
} from "./committee-followup";
import type { ActionItem } from "./committee";

const now = new Date("2026-11-14T12:00:00Z");
const row = (id: string, over: Record<string, unknown>) => ({
  id,
  outcome: "approved" as const,
  decision: "move" as const,
  appliedAt: null,
  decidedAt: "2026-11-01T09:00:00Z",
  ...over,
});
const action = (id: string, meetingId: string, over: Partial<ActionItem> = {}) => ({
  id,
  meetingId,
  description: id,
  ownerMemberId: null,
  ownerName: "",
  dueDate: null,
  status: "open" as const,
  agendaItemId: null,
  ...over,
});

describe("unapplied approvals", () => {
  test("only approved radar changes not yet applied, oldest first, with age in days", () => {
    const out = unappliedApproved(
      [
        row("a", { decidedAt: "2026-11-10T12:00:00Z" }),
        row("b", {}),
        row("applied", { appliedAt: "2026-11-02T00:00:00Z" }),
        row("keep", { decision: "no_change" }),
        row("rejected", { outcome: "rejected", decision: "no_change" }),
      ],
      now,
    );
    expect(out.map((r) => `${r.id}:${r.ageDays}`)).toEqual(["b:13", "a:4"]);
  });
  test("attention counts approvals unapplied for more than 7 days and overdue follow-ups", () => {
    expect(
      committeeAttention(
        [row("old", {}), row("new", { decidedAt: "2026-11-08T12:00:00Z" })],
        [
          { status: "open", dueDate: "2026-11-13" },
          { status: "done", dueDate: "2026-11-01" },
          { status: "in_progress", dueDate: "2026-11-20" },
        ],
        now,
      ),
    ).toEqual({ unappliedOver7: 1, overdueActions: 1 });
  });
  test("day counting", () => {
    expect(daysSince("2026-11-07T12:00:00Z", now)).toBe(7);
    expect(daysSince(null, now)).toBe(0);
    expect(daysSince("not a date", now)).toBe(0);
  });
});

describe("matters arising", () => {
  const meetings = [
    { id: "m1", title: "Q2", meetsAt: "2026-06-01T08:00:00Z" },
    { id: "m2", title: "Q3", meetsAt: "2026-09-01T08:00:00Z" },
    { id: "m3", title: "Q4", meetsAt: "2026-12-01T08:00:00Z" },
  ];
  test("open follow-ups from earlier meetings only, overdue first", () => {
    const out = mattersArising(
      [
        action("done-earlier", "m1", { status: "done" }),
        action("later-meeting", "m3"),
        action("own-meeting", "m2"),
        action("due-later", "m1", { dueDate: "2026-12-30" }),
        action("overdue", "m1", { dueDate: "2026-10-01" }),
      ],
      meetings,
      "m2",
      now,
    );
    expect(out.map((a) => `${a.id}:${a.overdue}:${a.meetingTitle}`)).toEqual([
      "overdue:true:Q2",
      "due-later:false:Q2",
    ]);
  });
  test("unknown meeting has none", () => {
    expect(mattersArising([action("x", "m1")], meetings, "missing", now)).toEqual([]);
  });
});

describe("circulation", () => {
  const future = "2026-11-16T12:00:00Z";
  const past = "2026-11-13T12:00:00Z";
  test("waits until the deadline or until every linked member voted", () => {
    expect(circulationPhase({ deadline: future, allVoted: false, met: true }, now)).toBe("voting");
    expect(circulationPhase({ deadline: future, allVoted: true, met: true }, now)).toBe("ready");
    expect(circulationPhase({ deadline: past, allVoted: false, met: true }, now)).toBe("ready");
  });
  test("closed without enough votes cast cannot be decided", () => {
    expect(circulationPhase({ deadline: past, allVoted: false, met: false }, now)).toBe(
      "no_quorum",
    );
  });
  test("deadline 1 to 14 whole days", () => {
    expect([0, 1, 14, 15, 2.5].map(validCirculationDays)).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });
  test("conflict reason 3 to 500 characters", () => {
    expect(validRecusalReason("  ab ")).toBe(false);
    expect(validRecusalReason("abc")).toBe(true);
    expect(validRecusalReason("x".repeat(501))).toBe(false);
  });
});
