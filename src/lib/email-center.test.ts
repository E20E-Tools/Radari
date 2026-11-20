import { expect, test } from "bun:test";
import { BRIDGE_TOPICS, EMAIL_TOPICS, notificationEmailText } from "./email-center";

test("bridge topics match the database topic names", () => {
  expect(BRIDGE_TOPICS).toEqual([
    "request_updates",
    "request_new",
    "committee_notices",
    "followed_changes",
  ]);
  expect(new Set(EMAIL_TOPICS.map((t) => t.key)).size).toBe(EMAIL_TOPICS.length);
});

test("notification email links to the request, the technology or notifications", () => {
  const base = {
    title: "Jenkins moved to Hold",
    topic: "followed_changes",
    site: "https://x.test",
  };
  expect(notificationEmailText({ ...base, requestId: null, itemId: "jenkins" }).text).toContain(
    "https://x.test/tech/jenkins",
  );
  expect(
    notificationEmailText({ ...base, requestId: "r1", itemId: null, topic: "request_updates" })
      .text,
  ).toContain("https://x.test/requests/r1");
  expect(notificationEmailText({ ...base, requestId: null, itemId: null }).subject).toBe(
    "Technology Radar — Jenkins moved to Hold",
  );
});
