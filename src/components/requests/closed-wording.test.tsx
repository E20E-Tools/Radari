import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { QueueBoard } from "./QueueViews";
import { RequestTracker } from "./RequestTracker";

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const row = (over: Partial<TechnologyRequest>): TechnologyRequest =>
  ({
    id: "r",
    user_id: "u",
    kind: "add",
    item_id: null,
    status: "pending",
    created_at: day(17),
    updated_at: day(1),
    conversation: [],
    stage: "review",
    financial_required: false,
    revision: 1,
    round: 1,
    stage_due_at: null,
    decided_at: null,
    published_at: null,
    published_by: null,
    payload: { name: "Pulsar", requesterName: "Sara", reason: "Needed" },
    ...over,
  }) as TechnologyRequest;

const rejected = row({
  status: "rejected",
  decided_at: day(2),
  conversation: [{ author: "admin", action: "rejected", message: "No.", date: day(2) }],
});

describe("closed requests", () => {
  test("board shows how long open requests wait, but not closed ones", () => {
    const open = renderToStaticMarkup(<QueueBoard rows={[row({})]} onOpen={() => {}} />);
    expect(open).toContain("Waiting 17 days");
    const closed = renderToStaticMarkup(<QueueBoard rows={[rejected]} onOpen={() => {}} />);
    expect(closed).not.toContain("Waiting");
  });

  test("tracker states the outcome instead of a percentage once closed", () => {
    const html = renderToStaticMarkup(<RequestTracker r={rejected} sla={null} />);
    expect(html).toContain("Closed: rejected");
    expect(html).not.toContain("of the way");
    const moving = renderToStaticMarkup(<RequestTracker r={row({})} sla={null} />);
    expect(moving).toContain("% of the way");
  });

  const applied = row({ status: "approved", decided_at: day(3), published_at: day(1) });
  const withdrawn = row({ status: "withdrawn", decided_at: day(2) });
  const approvedNotApplied = row({ status: "approved", decided_at: day(2) });

  test.each([
    ["applied", applied, "Complete: applied to the radar"],
    ["withdrawn", withdrawn, "Closed: withdrawn"],
  ] as const)("%s requests show their outcome and no wait", (_name, r, outcome) => {
    const tracker = renderToStaticMarkup(<RequestTracker r={r} sla={null} />);
    expect(tracker).toContain(outcome);
    expect(tracker).not.toContain("of the way");
    const board = renderToStaticMarkup(<QueueBoard rows={[r]} onOpen={() => {}} />);
    expect(board).not.toContain("Waiting");
  });

  test("approved but not yet applied is still in progress", () => {
    const tracker = renderToStaticMarkup(<RequestTracker r={approvedNotApplied} sla={null} />);
    expect(tracker).toContain("% of the way");
    expect(tracker).not.toContain("Closed:");
    expect(tracker).not.toContain("Complete:");
    const board = renderToStaticMarkup(
      <QueueBoard rows={[approvedNotApplied]} onOpen={() => {}} />,
    );
    expect(board).toContain("Waiting");
  });
});
