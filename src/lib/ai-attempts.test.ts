import { describe, expect, test } from "bun:test";
import { describeAttempts } from "@/lib/ai-attempts";

describe("placement attempt log", () => {
  test("an empty reply followed by an answer shows the retry", () => {
    expect(
      describeAttempts([
        { attempt: 1, outcome: "empty_reply" },
        { attempt: 2, outcome: "ok" },
      ]),
    ).toEqual(["Attempt 1: empty reply — retried automatically", "Attempt 2: answer received"]);
  });
  test("a final empty reply is not described as retried", () => {
    expect(describeAttempts([{ attempt: 2, outcome: "empty_reply" }])).toEqual([
      "Attempt 2: empty reply",
    ]);
  });
});
