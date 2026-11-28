import { expect, test } from "bun:test";
import {
  DEFAULT_REQUESTS_LAYOUT,
  parseRequestsLayout,
  previewRequestsLayout,
} from "./requests-layout";

test("missing or invalid stored values fall back to today's layout", () => {
  expect(parseRequestsLayout(undefined)).toEqual(DEFAULT_REQUESTS_LAYOUT);
  expect(parseRequestsLayout("board")).toEqual(DEFAULT_REQUESTS_LAYOUT);
  expect(
    parseRequestsLayout({ queue: "kanban", filters: 3, activity: null, decisionLog: "yes" }),
  ).toEqual(DEFAULT_REQUESTS_LAYOUT);
});

test("valid values are kept part by part", () => {
  expect(
    parseRequestsLayout({
      queue: "board",
      filters: "menu",
      activity: "tabs",
      wizardSteps: "described",
      decisionLog: true,
      extra: "ignored",
    }),
  ).toEqual({
    queue: "board",
    filters: "menu",
    activity: "tabs",
    wizardSteps: "described",
    decisionLog: true,
  });
});

test("preview parameters override only what they name and stay validated", () => {
  const saved = { ...DEFAULT_REQUESTS_LAYOUT, filters: "menu" as const };
  expect(previewRequestsLayout(saved, { queue: "inbox", activity: undefined })).toEqual({
    ...saved,
    queue: "inbox",
  });
  expect(previewRequestsLayout(saved, { queue: "<script>" }).queue).toBe("list");
});
