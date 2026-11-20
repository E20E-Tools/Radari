/** Outcome choices and vote labels shared by the agenda item page and live meeting mode. */
import type { Outcome, VoteChoice } from "@/lib/committee";

export const OUTCOMES: { id: Outcome; hint: string }[] = [
  { id: "approved", hint: "Accept the proposal. Radar changes are applied afterwards." },
  { id: "rejected", hint: "Decline the proposal. The radar stays as it is." },
  { id: "deferred", hint: "Postpone to a later meeting." },
  { id: "changes_requested", hint: "Send back for more information or a revised proposal." },
];

export const VOTE_LABELS: Record<VoteChoice, string> = {
  for: "For",
  against: "Against",
  abstain: "Abstain",
};
