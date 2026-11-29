import { expect, test } from "bun:test";
import { boardColumns, inboxGroups, waitingDays } from "./request-queue-views";
import type { TechnologyRequest } from "./technology-requests";

const req = (id: string, name: string, status: string, extra: Partial<TechnologyRequest> = {}) =>
  ({
    id,
    kind: "add",
    status,
    payload: { name },
    created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z",
    published_at: null,
    conversation: [],
    ...extra,
  }) as unknown as TechnologyRequest;

test("board puts each request in its stage column and hides an empty closed column", () => {
  const cols = boardColumns([
    req("a", "Kafka", "submitted"),
    // "In review" comes from a reviewer message in the conversation (displayStatus).
    req("b", "Argo", "in_review", {
      conversation: [{ author: "admin", message: "Looking at it", at: "2026-11-21" }],
    } as unknown as Partial<TechnologyRequest>),
    req("c", "Jenkins", "needs_info"),
    req("d", "Grafana", "approved"),
    req("e", "Docker", "in_review", { committee_outcome: "pending" } as Partial<TechnologyRequest>),
  ]);
  expect(cols.map((c) => [c.id, c.rows.map((r) => r.id)])).toEqual([
    ["submitted", ["a"]],
    ["in_review", ["b"]],
    ["needs_info", ["c"]],
    ["committee", ["e"]],
    ["ready", ["d"]],
  ]);
  const withClosed = boardColumns([req("f", "Old", "rejected")]);
  expect(withClosed.at(-1)).toMatchObject({ id: "closed", rows: [{ id: "f" }] });
});

test("one picked status shows only its own column; all and open keep the stages", () => {
  const rows = [req("f", "Old", "rejected")];
  expect(boardColumns(rows, "rejected").map((c) => c.id)).toEqual(["closed"]);
  expect(boardColumns([], "rejected").map((c) => c.id)).toEqual(["closed"]);
  expect(boardColumns([], "in_review").map((c) => c.id)).toEqual(["in_review"]);
  expect(boardColumns([], "open").map((c) => c.id)).toEqual([
    "submitted",
    "in_review",
    "needs_info",
    "committee",
    "ready",
  ]);
  expect(boardColumns(rows, "all").at(-1)?.id).toBe("closed");
});

test("inbox groups the same technology together in queue order", () => {
  const groups = inboxGroups([
    req("1", "Kafka", "submitted"),
    req("2", "Argo CD", "submitted"),
    req("3", " kafka ", "in_review"),
    req("4", "", "submitted"),
  ]);
  expect(groups.map((g) => [g.name, g.rows.map((r) => r.id)])).toEqual([
    ["Kafka", ["1", "3"]],
    ["Argo CD", ["2"]],
    ["Unnamed", ["4"]],
  ]);
});

test("waiting days count whole days and never go negative", () => {
  const now = new Date("2026-11-28T09:00:00Z");
  expect(waitingDays({ created_at: "2026-11-20T10:00:00Z" }, now)).toBe(7);
  expect(waitingDays({ created_at: "2026-11-29T10:00:00Z" }, now)).toBe(0);
  expect(waitingDays({ created_at: "nonsense" }, now)).toBe(0);
});
