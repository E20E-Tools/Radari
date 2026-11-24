import type { Outcome } from "@/lib/gov";

export interface DecisionDraft {
  outcome: Outcome;
  context: string;
  options: string;
  decision: string;
  consequences: string;
  conditions: string;
  condition_expires: string;
  review_on: string;
  is_public: boolean;
}

/** Payload for gov_decide / gov_fast_track: empty optional dates become absent. */
export const decisionPayload = (d: DecisionDraft) => ({
  outcome: d.outcome,
  context: d.context.trim(),
  options: d.options.trim(),
  decision: d.decision.trim(),
  consequences: d.consequences.trim(),
  conditions: d.outcome === "approved_with_conditions" ? d.conditions.trim() : "",
  condition_expires: d.outcome === "approved_with_conditions" ? d.condition_expires : "",
  review_on:
    d.outcome === "approved" || d.outcome === "approved_with_conditions" ? d.review_on : "",
  is_public: d.is_public,
});
