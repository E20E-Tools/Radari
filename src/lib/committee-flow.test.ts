import { describe, expect, test } from "bun:test";
import {
  EMPTY_DECISION_FILTER,
  applyState,
  decisionTechKey,
  currentStage,
  filterDecisions,
  meetingCounts,
  needsAction,
  primaryStep,
  quorumState,
  stageFromCounts,
  tally,
  type DecisionRow,
  type MeetingSummary,
} from "./committee-flow";

const item = (
  over: Partial<{
    id: string;
    sort: number;
    outcome: string | null;
    decision: string | null;
    appliedAt: string | null;
    proposal: string | null;
  }> = {},
) =>
  ({
    id: "i",
    sort: 0,
    outcome: null,
    decision: null,
    appliedAt: null,
    proposal: null,
    ...over,
  }) as never;

describe("meeting stage", () => {
  test("follows Agenda → Review → Decide → Finalize → Apply → Follow-up", () => {
    expect(currentStage("draft", [])).toBe("agenda");
    expect(currentStage("review", [item()])).toBe("review");
    expect(currentStage("held", [item(), item({ outcome: "approved", decision: "move" })])).toBe(
      "decide",
    );
    expect(currentStage("held", [item({ outcome: "rejected", decision: "no_change" })])).toBe(
      "finalize",
    );
    expect(currentStage("finalized", [item({ outcome: "approved", decision: "move" })])).toBe(
      "apply",
    );
    expect(
      currentStage("finalized", [item({ outcome: "approved", decision: "move", appliedAt: "x" })]),
    ).toBe("followup");
    expect(currentStage("finalized", [item({ outcome: "approved", decision: "no_change" })])).toBe(
      "followup",
    );
  });
  test("the count-based stage matches the item-based stage", () => {
    const rows = [
      item({ outcome: "approved", decision: "add" }),
      item({ outcome: "deferred", decision: "defer" }),
    ];
    for (const s of ["draft", "review", "held", "finalized"] as const)
      expect(stageFromCounts(s, meetingCounts(rows))).toBe(currentStage(s, rows));
  });
});

describe("single next step", () => {
  test("empty agenda asks for the first item; filled agenda goes to review", () => {
    expect(primaryStep("draft", []).kind).toBe("add_item");
    expect(primaryStep("draft", [item()]).kind).toBe("to_review");
  });
  test("opening the session warns about items without a proposal", () => {
    const s = primaryStep("review", [item(), item({ id: "b", proposal: "keep" })]);
    expect(s.kind).toBe("open_session");
    expect(s.kind === "open_session" && s.warning).toContain("1 item has no proposal");
  });
  test("in session it points to the first undecided item in agenda order", () => {
    const s = primaryStep("held", [
      item({ id: "late", sort: 2 }),
      item({ id: "first", sort: 1 }),
      item({ id: "done", sort: 0, outcome: "rejected" }),
    ]);
    expect(s).toEqual({ kind: "decide_item", label: "Decide the next item", itemId: "first" });
  });
  test("after finalizing it points to the first approved change still to apply", () => {
    const s = primaryStep("finalized", [
      item({ id: "x", outcome: "approved", decision: "remove" }),
    ]);
    expect(s.kind === "apply_item" && s.itemId).toBe("x");
  });
});

describe("votes and quorum", () => {
  test("tally counts each choice", () => {
    expect(tally([{ vote: "for" }, { vote: "for" }, { vote: "abstain" }])).toEqual({
      for: 2,
      against: 0,
      abstain: 1,
      total: 3,
    });
  });
  test("there is no 'no quorum' any more; present voters must reach the required number", () => {
    expect(quorumState(0, 0).met).toBe(false);
    expect(quorumState(2, 3).met).toBe(false);
    expect(quorumState(3, 3).met).toBe(true);
  });
});

const meeting = (over: Partial<MeetingSummary>): MeetingSummary => ({
  id: "m",
  title: "Q4",
  meetsAt: "2026-11-05T09:00:00Z",
  location: "",
  periodLabel: "",
  status: "draft",
  summary: "",
  finalizedAt: null,
  counts: { items: 0, undecided: 0, noProposal: 0, pendingApply: 0 },
  ...over,
});
const now = new Date("2026-11-01T10:00:00Z");

describe("needs your action", () => {
  test("chair sees decisions to record; observers only their own follow-ups", () => {
    const meetings = [
      meeting({
        status: "held",
        counts: { items: 3, undecided: 2, noProposal: 0, pendingApply: 0 },
      }),
    ];
    const actions = [
      {
        id: "a",
        description: "Write ADR",
        ownerMemberId: "obs",
        dueDate: "2026-10-20",
        status: "open" as const,
        meetingId: "m",
        meetingTitle: "Q4",
      },
    ];
    const chair = needsAction({
      role: "chair",
      memberId: "c",
      canEdit: false,
      meetings,
      actions,
      now,
    });
    expect(chair.map((n) => n.key)).toEqual(["decide-m", "overdue"]);
    const obs = needsAction({
      role: "observer",
      memberId: "obs",
      canEdit: false,
      meetings,
      actions,
      now,
    });
    expect(obs.map((n) => n.key)).toEqual(["action-a"]);
    expect(obs[0]?.tone).toBe("urgent");
  });
  test("members are asked to review; editors to apply approved changes", () => {
    const meetings = [
      meeting({
        id: "r",
        status: "review",
        counts: { items: 2, undecided: 2, noProposal: 1, pendingApply: 0 },
      }),
      meeting({
        id: "f",
        status: "finalized",
        counts: { items: 1, undecided: 0, noProposal: 0, pendingApply: 1 },
      }),
    ];
    const keys = needsAction({
      role: "member",
      memberId: "x",
      canEdit: true,
      meetings,
      actions: [],
      now,
    }).map((n) => n.key);
    expect(keys).toEqual(["review-r", "apply-f"]);
    expect(
      needsAction({
        role: "member",
        memberId: "x",
        canEdit: false,
        meetings,
        actions: [],
        now,
      }).map((n) => n.key),
    ).toEqual(["review-r"]);
  });
  test("a soon meeting with an empty agenda is urgent for the secretary", () => {
    const n = needsAction({
      role: "secretary",
      memberId: null,
      canEdit: false,
      meetings: [meeting({})],
      actions: [],
      now,
    });
    expect(n[0]).toMatchObject({ key: "agenda-m", tone: "urgent" });
  });
});

const row = (over: Partial<DecisionRow>): DecisionRow => ({
  id: "d",
  meetingId: "m1",
  meetingTitle: "Q3",
  meetsAt: "2026-09-01T09:00:00Z",
  meetingStatus: "finalized",
  title: "Kafka",
  itemId: "kafka",
  outcome: "approved",
  decision: "move",
  fromRing: "trial",
  toRing: "adopt",
  targetQuadrant: null,
  rationale: "Proven in production",
  voteNote: "",
  decidedAt: "2026-09-01T10:00:00Z",
  appliedAt: null,
  voteResult: null,
  overrideReason: null,
  recusals: [],
  ...over,
});

describe("decision register", () => {
  const rows = [
    row({}),
    row({
      id: "e",
      title: "Deno",
      meetingId: "m2",
      outcome: "rejected",
      decision: "no_change",
      rationale: "Too early",
      decidedAt: "2026-11-02T10:00:00Z",
    }),
    row({ id: "f", title: "Spark", appliedAt: "2026-09-03T00:00:00Z" }),
  ];
  test("apply state", () => {
    expect(rows.map(applyState)).toEqual(["pending", "none", "applied"]);
  });
  test("filters by text, meeting, outcome, radar state and inclusive dates", () => {
    const f = (p: Partial<typeof EMPTY_DECISION_FILTER>) =>
      filterDecisions(rows, { ...EMPTY_DECISION_FILTER, ...p }).map((r) => r.id);
    expect(f({ text: "production" })).toEqual(["d", "f"]);
    expect(f({ meetingId: "m2" })).toEqual(["e"]);
    expect(f({ outcome: "approved" })).toEqual(["d", "f"]);
    expect(f({ apply: "pending" })).toEqual(["d"]);
    expect(f({ from: "2026-11-02", to: "2026-11-02" })).toEqual(["e"]);
  });
});

describe("decision register technology filter", () => {
  const rows = [
    row({ id: "a", itemId: "kafka", title: "Kafka" }),
    row({ id: "b", itemId: "kafka", title: "Apache Kafka" }),
    row({ id: "c", itemId: null, title: "Zig " }),
    row({ id: "d", itemId: null, title: "zig" }),
  ];
  test("matches the radar item id when known, else the normalised title", () => {
    expect(decisionTechKey(rows[0]!)).toBe("item:kafka");
    expect(decisionTechKey(rows[2]!)).toBe("title:zig");
    const f = { ...EMPTY_DECISION_FILTER, technology: "item:kafka" };
    expect(filterDecisions(rows, f).map((r) => r.id)).toEqual(["a", "b"]);
    expect(
      filterDecisions(rows, { ...EMPTY_DECISION_FILTER, technology: "title:zig" }).map((r) => r.id),
    ).toEqual(["c", "d"]);
  });
});
