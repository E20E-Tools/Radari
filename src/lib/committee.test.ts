import { describe, expect, test } from "bun:test";
import {
  buildMomDocument,
  nextMeetingDate,
  periodLabel,
  recusalText,
  selectRecipients,
  type MeetingDetail,
} from "./committee";

const now = new Date("2026-11-01T10:00:00Z");

describe("cadence next date", () => {
  test("quarterly: three months after the last held meeting", () => {
    const d = nextMeetingDate(
      "quarterly",
      [
        { meetsAt: "2026-09-15T09:00:00Z", status: "finalized" },
        { meetsAt: "2026-12-20T09:00:00Z", status: "draft" },
      ],
      now,
    );
    expect(d.toISOString()).toBe("2026-12-15T09:00:00.000Z");
  });
  test("semi-annual: six months, clamped to month end", () => {
    const d = nextMeetingDate(
      "semiannual",
      [{ meetsAt: "2026-08-31T09:00:00Z", status: "held" }],
      now,
    );
    expect(d.toISOString()).toBe("2027-02-28T09:00:00.000Z");
  });
  test("no held meeting or overdue suggestion → today", () => {
    expect(nextMeetingDate("quarterly", [], now)).toEqual(now);
    expect(
      nextMeetingDate("quarterly", [{ meetsAt: "2025-01-01T00:00:00Z", status: "held" }], now),
    ).toEqual(now);
  });
  test("period labels", () => {
    expect(periodLabel("quarterly", now)).toBe("2026 Q4");
    expect(periodLabel("semiannual", now)).toBe("2026 H2");
  });
});

describe("recipient selection", () => {
  test("only active, valid, unique emails plus optional sender", () => {
    const r = selectRecipients(
      [
        { email: "a@x.com", fullName: "A", active: true },
        { email: "A@x.com", fullName: "A dup", active: true },
        { email: "b@x.com", fullName: "B", active: false },
        { email: "bad", fullName: "C", active: true },
      ],
      "me@x.com",
    );
    expect(r.map((x) => x.email)).toEqual(["a@x.com", "me@x.com"]);
  });
  test("sender not added when omitted", () => {
    expect(selectRecipients([{ email: "a@x.com", fullName: "A", active: true }])).toHaveLength(1);
  });
});

describe("MoM document builder", () => {
  const detail: MeetingDetail = {
    meeting: {
      id: "m",
      title: "Q4 review",
      meetsAt: "2026-11-10T09:30:00Z",
      location: "Room 1",
      periodLabel: "2026 Q4",
      status: "held",
      summary: "Good meeting.",
      finalizedAt: null,
    },
    members: [
      { id: "1", fullName: "Sara", jobTitle: "CIO", email: "s@x.com", active: true, role: "chair" },
      { id: "2", fullName: "Omar", jobTitle: "", email: "o@x.com", active: true, role: "member" },
    ],
    attendance: [
      { memberId: "1", status: "present" },
      { memberId: "2", status: "apologised" },
    ],
    agenda: [
      {
        id: "b",
        sort: 1,
        sourceKind: "new",
        sourceRef: null,
        itemId: null,
        title: "Deno",
        snapshot: {},
        proposal: "add",
        proposalQuadrant: "tools",
        proposalRing: "assess",
        proposalNote: "",
        outcome: "approved",
        decidedAt: "2026-11-10T09:45:00Z",
        links: [],
        decision: "add",
        targetQuadrant: "tools",
        fromRing: null,
        toRing: "assess",
        rationale: "Promising",
        voteNote: "5-0",
        appliedAt: null,
        appliedChangeEventId: null,
      },
      {
        id: "a",
        sort: 0,
        sourceKind: "radar",
        sourceRef: "k8s",
        itemId: "k8s",
        title: "Kubernetes",
        snapshot: {},
        proposal: "move",
        proposalQuadrant: null,
        proposalRing: "adopt",
        proposalNote: "",
        outcome: "approved",
        decidedAt: "2026-11-10T09:40:00Z",
        links: [],
        decision: "move",
        targetQuadrant: null,
        fromRing: "trial",
        toRing: "adopt",
        rationale: "Proven",
        voteNote: "",
        appliedAt: "2026-11-10T10:00:00Z",
        appliedChangeEventId: 7,
      },
    ],
    actions: [
      {
        id: "x",
        description: "Write ADR",
        ownerMemberId: "2",
        ownerName: "",
        dueDate: "2026-12-01",
        status: "in_progress",
        agendaItemId: "a",
      },
    ],
    votes: [],
    recusals: [
      { agendaItemId: "a", memberId: "2", kind: "declared", reason: "Vendor", declaredAt: null },
    ],
    circulations: {},
    mattersArising: [],
    quorum: 0,
    commentCounts: {},
  };
  test("maps attendees, agenda order, decisions and actions", () => {
    const doc = buildMomDocument(detail, "Tech Radar");
    expect(doc.draft).toBe(true);
    expect(doc.present).toEqual(["Sara (CIO, Chair)"]);
    expect(doc.absent).toEqual(["Omar — apologised"]);
    expect(doc.agenda).toEqual(["1. Kubernetes", "2. Deno"]);
    expect(doc.decisions[0]).toEqual({
      technology: "Kubernetes",
      decision: "Approved — Move",
      rings: "Trial → Adopt",
      rationale: "Proven — Recused: Omar (Vendor)",
      applied: "Yes",
    });
    expect(doc.decisions[1]?.rings).toBe("→ Assess (tools)");
    expect(doc.decisions[1]?.applied).toBe("No");
    expect(doc.decisions[1]?.rationale).toBe("Promising (Vote: 5-0)");
    expect(doc.actions[0]).toEqual({
      action: "Write ADR",
      owner: "Omar",
      due: "2026-12-01",
      status: "In progress",
    });
    expect(doc.date).toBe("2026-11-10 09:30 UTC");
  });
  test("finalized meetings are not marked draft", () => {
    expect(
      buildMomDocument({ ...detail, meeting: { ...detail.meeting, status: "finalized" } }, "R")
        .draft,
    ).toBe(false);
  });
});

describe("action overdue", () => {
  test("open items due before today are overdue; done or undated never are", async () => {
    const { isActionOverdue } = await import("./committee");
    expect(isActionOverdue({ status: "open", dueDate: "2026-10-31" }, now)).toBe(true);
    expect(isActionOverdue({ status: "open", dueDate: "2026-11-01" }, now)).toBe(false);
    expect(isActionOverdue({ status: "done", dueDate: "2026-10-01" }, now)).toBe(false);
    expect(isActionOverdue({ status: "open", dueDate: null }, now)).toBe(false);
    expect(isActionOverdue({ status: "in_progress", dueDate: "2026-10-31" }, now)).toBe(true);
  });
});

describe("recusals in minutes", () => {
  const names = (id: string) => ({ a: "Huda", b: "Omar" })[id] ?? "?";
  test("lists declared reasons and the automatic requester recusal", () => {
    expect(
      recusalText(
        [
          {
            agendaItemId: "i",
            memberId: "a",
            kind: "declared",
            reason: "Vendor",
            declaredAt: null,
          },
          { agendaItemId: "i", memberId: "b", kind: "requester", reason: "", declaredAt: null },
        ],
        names,
      ),
    ).toBe(" — Recused: Huda (Vendor); Omar (requester)");
    expect(recusalText([], names)).toBe("");
  });
});
