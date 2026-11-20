import { describe, expect, it } from "vitest";
import { generateMinutesDraft, minutesDate } from "./committee-minutes-draft";
import { liveShortcut, timerText } from "./committee-live";
import { packEmailText } from "./committee-pack-email";
import { DEFAULT_RULES, parseRules } from "./committee-rules";
import type { AgendaItem, MeetingDetail } from "./committee";

const item = (
  p: Partial<AgendaItem> & { id: string; sort: number; title: string },
): AgendaItem => ({
  sourceKind: "radar",
  sourceRef: null,
  itemId: null,
  snapshot: {},
  proposal: null,
  proposalQuadrant: null,
  proposalRing: null,
  proposalNote: "",
  outcome: null,
  decision: null,
  targetQuadrant: null,
  fromRing: null,
  toRing: null,
  rationale: "",
  voteNote: "",
  voteResult: null,
  overrideReason: null,
  decidedAt: null,
  appliedAt: null,
  appliedChangeEventId: null,
  links: [],
  ...p,
});
const member = (id: string, fullName: string, role: "chair" | "member" | "secretary") => ({
  id,
  fullName,
  jobTitle: "",
  email: "",
  active: true,
  role,
  isSample: false,
  userId: null,
});
const detail: MeetingDetail = {
  meeting: {
    id: "m",
    title: "Q4 review",
    meetsAt: "2026-12-01T07:00:00Z",
    location: "Board room",
    periodLabel: "Q4 2026",
    status: "held",
    summary: "",
    finalizedAt: null,
  },
  members: [
    member("c", "Huda", "chair"),
    member("a", "Omar", "member"),
    member("b", "Sara", "member"),
    member("s", "Lina", "secretary"),
  ],
  attendance: [
    { memberId: "c", status: "present" },
    { memberId: "a", status: "present" },
    { memberId: "b", status: "apologised" },
  ],
  agenda: [
    item({
      id: "2",
      sort: 2,
      title: "Zig",
      proposal: "add",
      proposalRing: "assess",
    }),
    item({
      id: "1",
      sort: 1,
      title: "Kafka",
      snapshot: { ring: "assess" },
      proposal: "move",
      proposalRing: "trial",
      proposalNote: "Two teams in production",
      outcome: "approved",
      decision: "move",
      fromRing: "assess",
      toRing: "trial",
      rationale: "Mature enough",
      voteResult: "not_passed",
      overrideReason: "Security sign-off arrived after the vote",
    }),
  ],
  votes: [
    { agendaItemId: "1", memberId: "c", vote: "for", castBy: "proxy" },
    { agendaItemId: "1", memberId: "a", vote: "against", castBy: "self" },
    { agendaItemId: "1", memberId: "b", vote: "for", castBy: "proxy" },
  ],
  recusals: [{ agendaItemId: "1", memberId: "b", kind: "requester", reason: "", declaredAt: null }],
  actions: [
    {
      id: "x",
      description: "Update the guide",
      ownerMemberId: "a",
      ownerName: "",
      dueDate: "2026-12-15",
      status: "open",
      agendaItemId: "1",
    },
  ],
  circulations: {},
  mattersArising: [],
  quorum: 2,
  rules: DEFAULT_RULES,
  commentCounts: {},
  minutes: null,
};

describe("generated minutes draft", () => {
  it("English: attendance, items in order, recused votes left out, decision, override and follow-ups", () => {
    const t = generateMinutesDraft(detail, "en");
    expect(t).toContain("Minutes of meeting — Q4 review");
    expect(t).toContain("Present: Huda (Chair), Omar");
    expect(t).toContain("Absent or apologised: Sara — apologised");
    expect(t.indexOf("1. Kafka")).toBeLessThan(t.indexOf("2. Zig"));
    expect(t).toContain(
      "Proposal: Move to another ring → Trial (current ring: Assess) — Two teams in production",
    );
    expect(t).toContain("Recused: Sara (requester)");
    // Sara is recused, so only Huda (for) and Omar (against) count; the stored result is shown.
    expect(t).toContain("Votes: 1 for, 1 against, 0 abstain — Vote did not pass");
    expect(t).toContain("Decision: Approved — Assess → Trial");
    expect(t).toContain("Override of the vote result: Security sign-off arrived after the vote");
    expect(t).toContain("Decision: Not decided yet");
    expect(t).toContain("- Update the guide — Owner: Omar — Due: 2026-12-15 — Open");
  });
  it("dates in Riyadh time", () => {
    expect(minutesDate("2026-12-01T07:00:00Z", "en")).toMatch(/1 December 2026.*10:00/);
  });
});

describe("live meeting helpers", () => {
  it("timer counts down and shows overrun", () => {
    expect(timerText(0, 10)).toEqual({ text: "10:00", over: false });
    expect(timerText(545, 10)).toEqual({ text: "0:55", over: false });
    expect(timerText(605, 10)).toEqual({ text: "+0:05", over: true });
  });
  it("arrow keys follow the reading direction; typing and modifiers are ignored", () => {
    expect(liveShortcut({ key: "ArrowRight" })).toBe("next");
    expect(liveShortcut({ key: "J" })).toBe("next");
    expect(liveShortcut({ key: "t" })).toBe("timer");
    expect(liveShortcut({ key: "r", ctrlKey: true })).toBeNull();
    expect(liveShortcut({ key: "j", target: { tagName: "TEXTAREA" } })).toBeNull();
    expect(liveShortcut({ key: "x" })).toBeNull();
  });
});

describe("meeting preferences and the pack email", () => {
  it("rules default to 3 days, 10 minutes and email held; out-of-range values are clamped", () => {
    expect([
      DEFAULT_RULES.packDays,
      DEFAULT_RULES.minutesPerItem,
      DEFAULT_RULES.emailReleased,
    ]).toEqual([3, 10, false]);
    const r = parseRules({ packDays: 99, minutesPerItem: 0, emailReleased: "yes" });
    expect([r.packDays, r.minutesPerItem, r.emailReleased]).toEqual([30, 1, false]);
    expect(parseRules({ emailReleased: true }).emailReleased).toBe(true);
  });
  it("pack email is English, single-line subject, with the pack link", () => {
    const m = packEmailText({
      title: "Q4\nreview",
      meetsAt: "2026-12-01T07:00:00Z",
      location: "",
      url: "https://x.test/committee-pack/1",
    });
    expect(m.subject).toBe("Pre-read pack: Q4 review");
    expect(m.text).toContain("https://x.test/committee-pack/1");
    expect(m.text).toContain("(Riyadh)");
    expect(m.text).not.toMatch(/[\u0600-\u06FF]/);
    expect(m.text).not.toContain("Location:");
  });
});
