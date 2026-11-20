import { describe, expect, it } from "vitest";
import {
  autoQuorum,
  isUndeliverableEmail,
  needsOverride,
  parseRules,
  quorumRequired,
  quorumState,
  quorumWarning,
  suggestedOutcome,
  validOverride,
  voteResult,
  type CastVote,
} from "./committee-rules";

const v = (
  vote: CastVote["vote"],
  role: CastVote["role"] = "member",
  recused = false,
): CastVote => ({
  vote,
  role,
  recused,
});

describe("committee quorum", () => {
  it("auto = floor(n/2)+1 and never 0", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(autoQuorum)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it("fixed uses the number; a fixed 0 falls back to auto", () => {
    expect(quorumRequired("fixed", 4, 9)).toBe(4);
    expect(quorumRequired("fixed", 0, 5)).toBe(3);
    expect(quorumRequired("auto", 4, 5)).toBe(3);
  });
  it("warns when there are no voting members or the quorum cannot be reached", () => {
    expect(quorumWarning("auto", 0, 0)).toBe("no_voting_members");
    expect(quorumWarning("fixed", 6, 5)).toBe("unreachable");
    expect(quorumWarning("fixed", 5, 5)).toBeNull();
    expect(quorumWarning("auto", 0, 1)).toBeNull();
  });
  it("item quorum counts present eligible members; recusals shrink the eligible count", () => {
    expect(quorumState("auto", 0, 5, 2)).toEqual({
      required: 3,
      eligible: 5,
      present: 2,
      met: false,
    });
    expect(quorumState("auto", 0, 4, 3).met).toBe(true);
    expect(quorumState("auto", 0, 0, 0).met).toBe(false);
  });
});

describe("majority rules", () => {
  it("simple: abstentions are excluded from the denominator", () => {
    expect(voteResult([v("for"), v("abstain"), v("abstain")], "simple").result).toBe("passed");
    expect(voteResult([v("for"), v("against"), v("against")], "simple").result).toBe("not_passed");
  });
  it("simple tie: the chair's for/against vote decides, otherwise not passed", () => {
    const tieChairFor = voteResult([v("for", "chair"), v("against")], "simple");
    expect(tieChairFor).toMatchObject({ result: "passed", tie: true, chairCasting: "for" });
    expect(voteResult([v("against", "chair"), v("for")], "simple").result).toBe("not_passed");
    const noChair = voteResult([v("for"), v("against"), v("abstain", "chair")], "simple");
    expect(noChair).toMatchObject({ result: "not_passed", tie: true, chairCasting: null });
  });
  it("two-thirds: exactly 2/3 passes, less does not", () => {
    expect(voteResult([v("for"), v("for"), v("against")], "two_thirds").result).toBe("passed");
    expect(
      voteResult([v("for"), v("for"), v("for"), v("against"), v("against")], "two_thirds").result,
    ).toBe("not_passed");
    expect(voteResult([v("for", "chair"), v("against")], "two_thirds").result).toBe("not_passed");
  });
  it("unanimous: any vote against fails; abstentions do not", () => {
    expect(voteResult([v("for"), v("for"), v("abstain")], "unanimous").result).toBe("passed");
    expect(voteResult([v("for"), v("for"), v("against")], "unanimous").result).toBe("not_passed");
  });
  it("no for/against votes = no_votes; recused votes are ignored", () => {
    expect(voteResult([v("abstain"), v("abstain")], "simple").result).toBe("no_votes");
    expect(voteResult([], "unanimous").result).toBe("no_votes");
    expect(voteResult([v("for"), v("against", "member", true)], "unanimous").result).toBe("passed");
  });
});

describe("override requirement", () => {
  it("approving without a passed vote or rejecting a passed vote needs a reason", () => {
    expect(needsOverride("approved", "not_passed")).toBe(true);
    expect(needsOverride("approved", "no_votes")).toBe(true);
    expect(needsOverride("rejected", "passed")).toBe(true);
    expect(needsOverride("approved", "passed")).toBe(false);
    expect(needsOverride("rejected", "not_passed")).toBe(false);
    expect(needsOverride("rejected", "no_votes")).toBe(false);
    expect(needsOverride("deferred", "passed")).toBe(false);
    expect(needsOverride("changes_requested", "not_passed")).toBe(false);
  });
  it("needs at least 10 characters after trimming", () => {
    expect(validOverride("  too short ")).toBe(false);
    expect(validOverride("Ten chars!")).toBe(true);
  });
  it("suggests the outcome the tally points to", () => {
    expect(suggestedOutcome("passed")).toBe("approved");
    expect(suggestedOutcome("not_passed")).toBe("rejected");
    expect(suggestedOutcome("no_votes")).toBeNull();
  });
});

describe("rules payload and undeliverable emails", () => {
  it("parses the database payload and recomputes readiness", () => {
    expect(
      parseRules({ quorumMode: "fixed", quorum: 6, majorityRule: "unanimous", voting: 5 }),
    ).toMatchObject({
      quorumMode: "fixed",
      required: 6,
      ready: false,
      majorityRule: "unanimous",
    });
    expect(parseRules(null)).toMatchObject({ quorumMode: "auto", required: 1, ready: false });
  });
  it("treats blank and *.invalid addresses as undeliverable", () => {
    expect(isUndeliverableEmail("chair@committee-sample.invalid")).toBe(true);
    expect(isUndeliverableEmail("x@INVALID")).toBe(true);
    expect(isUndeliverableEmail("")).toBe(true);
    expect(isUndeliverableEmail("a@invalid.example.com")).toBe(false);
    expect(isUndeliverableEmail("a@example.com")).toBe(false);
  });
});
