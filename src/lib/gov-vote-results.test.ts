import { describe, expect, test } from "bun:test";
import { voteResultsText, type Tally } from "./gov";

const t = (o: Partial<Tally>): Tally => ({
  voters: 5,
  quorum: 3,
  for: 0,
  against: 0,
  abstain: 0,
  quorum_met: true,
  passed: false,
  rule: "simple" as Tally["rule"],
  ...o,
});

describe("voteResultsText", () => {
  test("lists items with votes and their result", () => {
    const text = voteResultsText(
      [
        { id: "a", ref: 9, title: "Move Falco to Trial" },
        { id: "b", ref: 10, title: "No votes yet" },
        { id: "c", ref: 11, title: "Hold Docker" },
      ],
      { a: t({ for: 4, against: 1, passed: true }), b: t({}), c: t({ for: 1, quorum_met: false }) },
    );
    expect(text).toBe(
      "Vote results\n- GOV-9 Move Falco to Trial: 4 for, 1 against, 0 abstained — passed.\n- GOV-11 Hold Docker: 1 for, 0 against, 0 abstained — no quorum.",
    );
  });
  test("empty when nobody voted", () => {
    expect(voteResultsText([{ id: "a", ref: 1, title: "x" }], {})).toBe("");
  });
});
