import { describe, expect, test } from "bun:test";
import { composeMoveReason, moveReasonError, moveReasonGaps, parseMoveReason } from "./move-reason";

const good = {
  why: "Kafka Streams replaced our batch jobs and the pilot is finished.",
  evidence: "Three months in production for billing; no incidents; 40% less latency.",
  impact: "Data teams adopt it for new pipelines; old batch jobs retire by Q2.",
};

describe("move reasons", () => {
  test("compose and parse round-trip", () => {
    expect(parseMoveReason(composeMoveReason(good))).toEqual(good);
  });
  test("a clear reason passes", () => {
    expect(moveReasonGaps(composeMoveReason(good))).toEqual([]);
    expect(moveReasonError(composeMoveReason(good))).toBe("");
  });
  test("thin parts are named", () => {
    const r = composeMoveReason({ ...good, evidence: "works", impact: "" });
    expect(moveReasonGaps(r)).toEqual(["evidence", "impact"]);
    expect(moveReasonError(r)).toContain("Evidence, What changes");
  });
  test("old free-text reasons count as 'why' only, so they are not enough", () => {
    expect(moveReasonGaps("We like it a lot and want to use it everywhere.")).toEqual([
      "evidence",
      "impact",
    ]);
  });
});
