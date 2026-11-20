/**
 * Committee quorum and majority rules (pure). Mirrors the database functions
 * committee_quorum_required / committee_quorum_state / committee_vote_result, which stay authoritative.
 */
import type { MemberRole, Outcome, VoteChoice } from "./committee";

export type QuorumMode = "auto" | "fixed";
export type MajorityRule = "simple" | "two_thirds" | "unanimous";
export type VoteResult = "passed" | "not_passed" | "no_votes";
export const MAJORITY_RULES: MajorityRule[] = ["simple", "two_thirds", "unanimous"];
export const FIXED_QUORUM_MAX = 50;
export const OVERRIDE_MIN = 10;
export const OVERRIDE_MAX = 2000;

export const MAJORITY_LABELS: Record<MajorityRule, { label: string; hint: string }> = {
  simple: {
    label: "Simple majority",
    hint: "More votes for than against.",
  },
  two_thirds: {
    label: "Two-thirds majority",
    hint: "At least two thirds of the for and against votes are for.",
  },
  unanimous: {
    label: "Unanimous",
    hint: "No vote against.",
  },
};

export const VOTE_RESULT_LABELS: Record<VoteResult, string> = {
  passed: "Vote passed",
  not_passed: "Vote did not pass",
  no_votes: "No for or against votes",
};

/** Auto quorum: a majority of the eligible voting members, floor(n/2)+1 (never 0). */
export const autoQuorum = (eligible: number) => Math.floor(Math.max(0, eligible) / 2) + 1;

export function quorumRequired(mode: QuorumMode, fixed: number, eligible: number): number {
  return mode === "fixed" && fixed > 0 ? fixed : autoQuorum(eligible);
}

export type QuorumWarning = "no_voting_members" | "unreachable" | null;
/** Why a session could not open (or decisions be recorded) with these rules and this committee. */
export function quorumWarning(mode: QuorumMode, fixed: number, voting: number): QuorumWarning {
  if (voting <= 0) return "no_voting_members";
  return voting < quorumRequired(mode, fixed, voting) ? "unreachable" : null;
}

export interface QuorumState {
  required: number;
  eligible: number;
  present: number;
  met: boolean;
}
/** Item quorum: present, active, non-recused voting members against the required number. */
export function quorumState(
  mode: QuorumMode,
  fixed: number,
  eligible: number,
  present: number,
): QuorumState {
  const required = quorumRequired(mode, fixed, eligible);
  return { required, eligible, present, met: eligible > 0 && present >= required };
}

export interface CastVote {
  vote: VoteChoice;
  role: MemberRole;
  recused?: boolean;
}
export interface VoteOutcome {
  for: number;
  against: number;
  abstain: number;
  result: VoteResult;
  tie: boolean;
  chairCasting: "for" | "against" | null;
}

/**
 * Vote result: abstentions and recused members are left out of the denominator.
 * simple = more for than against; a tie is decided by the chair's for/against vote, otherwise it
 * does not pass. two_thirds = for >= 2/3 of for+against. unanimous = no vote against.
 */
export function voteResult(votes: CastVote[], rule: MajorityRule): VoteOutcome {
  const counted = votes.filter((v) => !v.recused);
  const n = (c: VoteChoice, chair = false) =>
    counted.filter((v) => v.vote === c && (!chair || v.role === "chair")).length;
  const f = n("for");
  const a = n("against");
  const out = {
    for: f,
    against: a,
    abstain: n("abstain"),
    tie: false,
    chairCasting: null,
  } as const;
  if (f + a === 0) return { ...out, result: "no_votes" };
  if (rule === "unanimous") return { ...out, result: a === 0 ? "passed" : "not_passed" };
  if (rule === "two_thirds")
    return { ...out, result: f * 3 >= (f + a) * 2 ? "passed" : "not_passed" };
  if (f !== a) return { ...out, result: f > a ? "passed" : "not_passed" };
  const cf = n("for", true);
  const ca = n("against", true);
  const cast = cf > 0 && ca === 0 ? "for" : ca > 0 && cf === 0 ? "against" : null;
  return {
    ...out,
    tie: true,
    chairCasting: cast,
    result: cast === "for" ? "passed" : "not_passed",
  };
}

/** Approving when the vote did not pass, or rejecting when it passed, needs an override reason. */
export const needsOverride = (outcome: Outcome | "" | null, result: VoteResult) =>
  (outcome === "approved" && result !== "passed") ||
  (outcome === "rejected" && result === "passed");

/** Outcome the tally points to; with no for/against votes there is no suggestion. */
export const suggestedOutcome = (result: VoteResult): Outcome | null =>
  result === "passed" ? "approved" : result === "not_passed" ? "rejected" : null;

export const validOverride = (text: string) => {
  const t = text.trim();
  return t.length >= OVERRIDE_MIN && t.length <= OVERRIDE_MAX;
};

export interface CommitteeRules {
  cadence: "quarterly" | "semiannual";
  quorumMode: QuorumMode;
  quorum: number;
  majorityRule: MajorityRule;
  voting: number;
  required: number;
  ready: boolean;
  samples: number;
  /** Committee notices to linked members are queued only once the owner releases the hold. */
  noticesReleased: boolean;
  /** Committee emails (minutes and pre-read packs) are sent only once the owner releases this hold. */
  emailReleased: boolean;
  /** Days before a meeting the pre-read pack notice goes out (0 = off). */
  packDays: number;
  /** Default minutes per agenda item (live-mode timer and invite length). */
  minutesPerItem: number;
}
export const PACK_DAYS_MAX = 30;
export const MINUTES_PER_ITEM_MAX = 120;
export const DEFAULT_RULES: CommitteeRules = {
  cadence: "quarterly",
  quorumMode: "auto",
  quorum: 0,
  majorityRule: "simple",
  voting: 0,
  required: 1,
  ready: false,
  samples: 0,
  noticesReleased: false,
  emailReleased: false,
  packDays: 3,
  minutesPerItem: 10,
};

/** Parses the committee_rules_get() payload defensively (unknown values fall back to defaults). */
export function parseRules(v: unknown): CommitteeRules {
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const num = (x: unknown, d: number) => (Number.isFinite(Number(x)) ? Number(x) : d);
  const mode: QuorumMode = r["quorumMode"] === "fixed" ? "fixed" : "auto";
  const rule = MAJORITY_RULES.includes(r["majorityRule"] as MajorityRule)
    ? (r["majorityRule"] as MajorityRule)
    : "simple";
  const voting = Math.max(0, num(r["voting"], 0));
  const quorum = Math.max(0, num(r["quorum"], 0));
  const required = quorumRequired(mode, quorum, voting);
  return {
    cadence: r["cadence"] === "semiannual" ? "semiannual" : "quarterly",
    quorumMode: mode,
    quorum,
    majorityRule: rule,
    voting,
    required,
    ready: quorumWarning(mode, quorum, voting) === null,
    samples: Math.max(0, num(r["samples"], 0)),
    noticesReleased: r["noticesReleased"] === true,
    emailReleased: r["emailReleased"] === true,
    packDays: Math.min(PACK_DAYS_MAX, Math.max(0, Math.round(num(r["packDays"], 3)))),
    minutesPerItem: Math.min(
      MINUTES_PER_ITEM_MAX,
      Math.max(1, Math.round(num(r["minutesPerItem"], 10))),
    ),
  };
}

/** Undeliverable addresses: blank, or on the reserved .invalid top-level domain (RFC 2606). */
export function isUndeliverableEmail(email: string | null | undefined): boolean {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (!e || at < 1) return true;
  const domain = e.slice(at + 1);
  return domain === "invalid" || domain.endsWith(".invalid");
}
