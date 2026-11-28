import { expect, test } from "bun:test";
import { decisionLog, eventsForTab } from "./request-activity";
import type { TimelineEvent } from "./requests";

const ev = (
  kind: TimelineEvent["kind"],
  who: TimelineEvent["who"],
  date: string,
): TimelineEvent => ({
  kind,
  who,
  date,
  title: kind,
  body: "",
});
const events = [
  ev("submitted", "requester", "2026-11-01"),
  ev("message", "reviewer", "2026-11-02"),
  ev("needs_info", "reviewer", "2026-11-03"),
  ev("reply", "requester", "2026-11-04"),
  ev("attachment", "requester", "2026-11-05"),
  ev("decision", "reviewer", "2026-11-06"),
];

test("tabs split messages from everything else and keep order", () => {
  expect(eventsForTab(events, "all")).toEqual(events);
  expect(eventsForTab(events, "messages").map((e) => e.kind)).toEqual(["message", "reply"]);
  expect(eventsForTab(events, "changes").map((e) => e.kind)).toEqual([
    "submitted",
    "needs_info",
    "attachment",
    "decision",
  ]);
});

test("decision log lists reviewer decisions only, newest first", () => {
  expect(decisionLog(events).map((e) => e.kind)).toEqual(["decision", "needs_info"]);
  expect(decisionLog([ev("decision", "requester", "2026-11-07")])).toEqual([]);
});
