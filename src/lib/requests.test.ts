import { describe, expect, test } from "bun:test";
import {
  EMPTY_REQUEST,
  buildTimeline,
  decisionReasonError,
  displayStatus,
  filterList,
  parseDraft,
  queueOrder,
  radarImpact,
  requestSubmitSchema,
  serializeDraft,
  similarOpen,
  toSubmit,
  validateDetails,
  EMPTY_LIST_FILTER,
  committeeStateByRequest,
  isOpen,
  statusCounts,
} from "./requests";
import type { TechnologyRequest } from "./technology-requests";

const items = [{ id: "k8s", name: "Kubernetes", ring: "adopt" as const, quadrant: "platforms" }];
const base = { requesterName: "Khaled", department: "EA", reason: "Because" };
function row(over: Partial<TechnologyRequest> = {}): TechnologyRequest {
  return {
    id: crypto.randomUUID(),
    user_id: "u1",
    kind: "add",
    item_id: null,
    payload: {
      name: "Iceberg",
      requesterName: "K",
      department: "EA",
      ring: "assess",
      quadrant: "data",
      description: "d",
      opportunities: "o",
      reason: "r",
    },
    status: "pending",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    conversation: [],
    stage: "triage",
    financial_required: false,
    revision: 1,
    round: 1,
    stage_due_at: null,
    decided_at: null,
    published_at: null,
    published_by: null,
    ...over,
  } as TechnologyRequest;
}

describe("unified request status", () => {
  test("pending without reviewer activity is Submitted", () =>
    expect(displayStatus(row())).toBe("submitted"));
  test("pending with a reviewer message is In review", () =>
    expect(
      displayStatus(
        row({
          conversation: [{ author: "admin", action: "comment", message: "x", date: "2026-11-02" }],
        }),
      ),
    ).toBe("in_review"));
  test("approved and published is Applied", () =>
    expect(displayStatus(row({ status: "approved", published_at: "2026-11-03" }))).toBe("applied"));
  test("withdrawn stays Withdrawn", () =>
    expect(displayStatus(row({ status: "withdrawn" }))).toBe("withdrawn"));
  const handOff = {
    author: "admin",
    action: "comment",
    message: "Sent to committee: needs a view",
    date: "2026-11-02",
  };
  test("after Send to committee the request is With committee, not Submitted", () => {
    expect(displayStatus(row({ conversation: [handOff] }))).toBe("with_committee");
    expect(isOpen(row({ conversation: [handOff] }))).toBe(true);
  });
  test("once the committee's minutes are final it shows Committee decided", () =>
    expect(displayStatus(row({ conversation: [handOff], committee: "decided" }))).toBe(
      "committee_decided",
    ));
  test("an admin message after the hand-off returns it to In review", () =>
    expect(
      displayStatus(
        row({
          conversation: [
            handOff,
            { author: "admin", action: "comment", message: "x", date: "2026-11-03" },
          ],
        }),
      ),
    ).toBe("in_review"));
  test("approval by the admin overrides the committee state", () =>
    expect(
      displayStatus(row({ status: "approved", conversation: [handOff], committee: "decided" })),
    ).toBe("approved"));
  test("stored committee progress: on an open agenda shows With committee", () =>
    expect(displayStatus(row({ committee_outcome: "pending" }))).toBe("with_committee"));
  test("committee outcomes map to Approved, Rejected, Needs info and Deferred", () => {
    expect(displayStatus(row({ status: "approved", committee_outcome: "approved" }))).toBe(
      "approved",
    );
    expect(displayStatus(row({ status: "rejected", committee_outcome: "rejected" }))).toBe(
      "rejected",
    );
    expect(
      displayStatus(row({ status: "needs_info", committee_outcome: "changes_requested" })),
    ).toBe("needs_info");
    expect(displayStatus(row({ committee_outcome: "deferred" }))).toBe("deferred");
    expect(isOpen(row({ committee_outcome: "deferred" }))).toBe(true);
  });
  test("committee entries appear in the timeline with their outcome", () => {
    const t = buildTimeline({
      ...row({
        conversation: [
          {
            author: "admin",
            action: "committee_deferred",
            source: "committee",
            message: "Committee decision: Deferred",
            date: "2026-11-05",
          },
          {
            author: "admin",
            action: "rejected",
            source: "committee",
            message: "Committee decision: Rejected",
            date: "2026-11-06",
          },
        ],
      }),
      created_at: "2026-11-01",
    } as never);
    expect(t.map((e) => e.title).slice(1)).toEqual([
      "Committee deferred the decision",
      "Committee rejected",
    ]);
  });
  test("with_committee and committee_decided are counted separately", () => {
    const c = statusCounts([
      row({ conversation: [handOff] }),
      row({ conversation: [handOff], committee: "decided" }),
      row(),
    ]);
    expect([c.with_committee, c.committee_decided, c.submitted]).toEqual([1, 1, 1]);
  });
  test("committee state per request: decided wins over pending", () =>
    expect(
      committeeStateByRequest([
        { ref: "a", decided: false },
        { ref: "a", decided: true },
        { ref: "b", decided: false },
      ]),
    ).toEqual({ a: "decided", b: "pending" }));
});

describe("wizard shows only the fields each type needs", () => {
  test("remove needs a technology, reason, name and department only", () => {
    const d = { ...EMPTY_REQUEST, ...base, kind: "remove" as const, itemId: "k8s" };
    expect(validateDetails(d, items)).toEqual({});
    expect(toSubmit(d, items).payload).toEqual({ name: "Kubernetes", ...base });
  });
  test("move must pick a different ring", () =>
    expect(
      validateDetails(
        {
          ...EMPTY_REQUEST,
          ...base,
          kind: "move",
          itemId: "k8s",
          ring: "adopt",
          description: "d",
          opportunities: "o",
        },
        items,
      ).ring,
    ).toBeTruthy());
  test("add refuses a name already on the radar", () =>
    expect(
      validateDetails(
        {
          ...EMPTY_REQUEST,
          ...base,
          kind: "add",
          name: "kubernetes",
          quadrant: "q",
          ring: "trial",
          description: "d",
          opportunities: "o",
        },
        items,
      ).name,
    ).toBe("This technology is already on the radar."));
  test("edit needs at least one changed field and sends only filled ones", () => {
    const d = { ...EMPTY_REQUEST, ...base, kind: "edit" as const, itemId: "k8s" };
    expect(validateDetails(d, items).changes).toBeTruthy();
    const out = toSubmit({ ...d, changes: { description: "New", rationale: " " } }, items);
    expect(out.payload.changes).toEqual({ description: "New" });
  });
  test("server schema rejects unknown edit fields", () =>
    expect(
      requestSubmitSchema.safeParse({
        kind: "edit",
        itemId: "k8s",
        payload: { name: "", ...base, changes: { ring: "hold" } },
      }).success,
    ).toBe(false));
});

test("similar open request is flagged for the same technology", () => {
  const open = row({ kind: "move", item_id: "k8s" });
  const closed = row({ kind: "move", item_id: "k8s", status: "rejected" });
  expect(similarOpen({ ...EMPTY_REQUEST, kind: "remove", itemId: "k8s" }, [open, closed])).toEqual([
    open,
  ]);
});

test("drafts round-trip and reject garbage", () => {
  const d = { ...EMPTY_REQUEST, kind: "add" as const, name: "X" };
  expect(parseDraft(serializeDraft(1, d))).toEqual({ step: 1, draft: d });
  expect(parseDraft("{bad")).toBeNull();
});

test("my list puts requests waiting for the owner first", () => {
  const a = row({ created_at: "2026-11-05T00:00:00Z" });
  const b = row({ status: "needs_info", created_at: "2026-11-01T00:00:00Z" });
  expect(filterList([a, b], EMPTY_LIST_FILTER)[0]).toBe(b);
});

test("the Open queue filter keeps approved requests that are not applied yet", () => {
  const pending = row({});
  const ready = row({ status: "approved", published_at: null });
  const applied = row({ status: "approved", published_at: "2026-11-02T00:00:00Z" });
  const rejected = row({ status: "rejected" });
  const open = filterList([pending, ready, applied, rejected], {
    ...EMPTY_LIST_FILTER,
    status: "open",
  });
  expect(open).toContain(pending);
  expect(open).toContain(ready);
  expect(open).not.toContain(applied);
  expect(open).not.toContain(rejected);
});

test("review queue: overdue first, then oldest; needs-info last; decided excluded", () => {
  const now = new Date("2026-11-10T00:00:00Z");
  const old = row({ created_at: "2026-11-01T00:00:00Z" });
  const overdue = row({ created_at: "2026-11-05T00:00:00Z", stage_due_at: "2026-11-07T00:00:00Z" });
  const info = row({ status: "needs_info", created_at: "2026-10-01T00:00:00Z" });
  const done = row({ status: "rejected" });
  expect(queueOrder([info, old, done, overdue], now)).toEqual([overdue, old, info]);
});

test("every decision needs a reason", () => {
  expect(decisionReasonError("  ")).toBe("A reason is required.");
  expect(decisionReasonError("ok")).toBe("");
});

test("impact preview describes the radar change", () => {
  expect(
    radarImpact(
      row({
        kind: "move",
        payload: { ...row().payload, name: "K8s", ring: "hold", fromRing: "adopt" },
      }),
    ),
  ).toBe("“K8s” will move from Adopt to Hold.");
});

test("timeline lists submit, info request, reply and decision in order", () => {
  const t = buildTimeline(
    row({
      conversation: [
        { author: "admin", action: "needs_info", message: "Cost?", date: "2026-11-02T00:00:00Z" },
        { author: "requester", action: "reply", message: "Free", date: "2026-11-03T00:00:00Z" },
        { author: "admin", action: "approved", message: "OK", date: "2026-11-04T00:00:00Z" },
      ],
    }),
  ).map((e) => e.kind);
  expect(t).toEqual(["submitted", "needs_info", "reply", "decision"]);
});
