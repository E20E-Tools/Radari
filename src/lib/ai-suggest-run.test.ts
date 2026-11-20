import { describe, expect, it } from "vitest";

import { runOutcome } from "./ai-suggest";

describe("runOutcome", () => {
  it("reports success only when a draft was saved", () => {
    expect(
      runOutcome([
        { kind: "monthly_candidates", status: "ok" },
        { kind: "monthly_ring_review", status: "ok" },
      ]),
    ).toEqual({ tone: "success", text: "New suggestions generated" });
  });

  it("never reports success when every part failed", () => {
    const out = runOutcome([{ kind: "monthly_candidates", status: "truncated" }]);
    expect(out.tone).toBe("error");
    expect(out.text).toContain("Max answer tokens");
  });

  it("flags a partial run as a warning with the failure reason", () => {
    const out = runOutcome([
      { kind: "monthly_candidates", status: "ok" },
      { kind: "monthly_ring_review", status: "unparseable" },
    ]);
    expect(out.tone).toBe("warning");
    expect(out.text).toContain("could not be read");
  });

  it("uses the server message when no specific hint exists", () => {
    const out = runOutcome([
      { kind: "monthly_candidates", status: "model_unpriced", message: "Add a price first." },
    ]);
    expect(out).toEqual({ tone: "error", text: "Add a price first." });
  });

  it("treats an already completed month as up to date, not as a failure", () => {
    expect(runOutcome([{ kind: "monthly_candidates", status: "already_done" }])).toEqual({
      tone: "success",
      text: "This month's suggestions are already up to date.",
    });
  });

  it("falls back to the status code for unknown failures", () => {
    expect(runOutcome([]).tone).toBe("error");
    expect(runOutcome([{ kind: "monthly_candidates", status: "timeout" }]).text).toContain(
      "timeout",
    );
  });
});
