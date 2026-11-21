import { describe, expect, test } from "bun:test";
import { activityChanges, activityLabel, activityTarget } from "./activity-labels";

describe("activityLabel", () => {
  test("known actions read as sentences", () => {
    expect(activityLabel("gov.action_saved")).toBe("Saved a committee action");
    expect(activityLabel("role_update")).toBe("Changed a person's role");
  });
  test("prefix families and unknown actions never show raw codes", () => {
    expect(activityLabel("email_topic_request_new")).toBe("Switched an email topic on or off");
    expect(activityLabel("gov.something_new")).toBe("Changed the committee");
    expect(activityLabel("backup.weekly_run")).toBe("Weekly run");
  });
});

describe("activityTarget", () => {
  test("table:uuid becomes a kind, bare ids are hidden, names stay", () => {
    expect(activityTarget("gov_items:cf4553c2-c9dd-485f-affa-4d34137a4c22")).toBe("Committee item");
    expect(activityTarget("034d865a-2cc1-4d5b-8217-1c2872a6f65c")).toBe("");
    expect(activityTarget("Apache Kafka")).toBe("Apache Kafka");
  });
});

describe("activityChanges", () => {
  test("edit details are all before/after lines", () => {
    expect(activityChanges("description: a → b\nlicense: Apache-2.0 → MIT")).toEqual({
      summary: "",
      changes: ["description: a → b", "license: Apache-2.0 → MIT"],
    });
  });
  test("ring moves keep the summary line", () => {
    const r = activityChanges("trial → adopt · Reason: proven\nlicense: — → MIT");
    expect(r.summary).toBe("trial → adopt · Reason: proven");
    expect(r.changes).toEqual(["license: — → MIT"]);
  });
  test("plain details stay a summary; ids are dropped", () => {
    expect(activityChanges("viewer -> admin")).toEqual({ summary: "viewer -> admin", changes: [] });
    expect(activityChanges("a9231aff-5a74-42bd-a7ad-f37ac022438a").summary).toBe("");
  });
});
