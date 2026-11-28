import { expect, test } from "bun:test";
import { buildThreads, commentsNotInstalled, type RequestComment } from "./request-comments";

const c = (id: string, at: string, extra: Partial<RequestComment> = {}): RequestComment => ({
  id,
  request_id: "r",
  parent_id: null,
  author_id: "u",
  body: id,
  mentions: [],
  resolved_at: null,
  resolved_by: null,
  created_at: at,
  ...extra,
});

test("threads keep posting order, open before resolved, replies under their thread", () => {
  const t = buildThreads([
    c("b", "2026-11-02"),
    c("a", "2026-11-01", { resolved_at: "2026-11-05" }),
    c("a2", "2026-11-03", { parent_id: "a" }),
    c("b1", "2026-11-04", { parent_id: "b" }),
    c("b0", "2026-11-02T12:00", { parent_id: "b" }),
    c("lost", "2026-11-06", { parent_id: "gone" }),
  ]);
  expect(t.map((x) => [x.root.id, x.replies.map((r) => r.id)])).toEqual([
    ["b", ["b0", "b1"]],
    ["a", ["a2"]],
  ]);
});

test("a missing table reads as not installed; other errors do not", () => {
  expect(commentsNotInstalled({ code: "42P01" })).toBe(true);
  expect(commentsNotInstalled({ code: "PGRST205", message: "Could not find the table" })).toBe(
    true,
  );
  expect(commentsNotInstalled({ code: "42501", message: "permission denied" })).toBe(false);
  expect(commentsNotInstalled(null)).toBe(false);
});
