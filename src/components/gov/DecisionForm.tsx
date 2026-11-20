import { useState } from "react";
import { Button } from "@/components/ui/button";
import { OUTCOME_LABEL, type Outcome } from "@/lib/gov";
import { Field, fieldClass } from "./ui";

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

/**
 * Decision record (ADR): context, options considered, the decision and its consequences, plus
 * conditions with an end date and a date to review the impact. Outcomes the votes do not allow are
 * not offered; the database enforces the same rule.
 */
export function DecisionForm({
  allowed,
  busy,
  onSubmit,
  submitLabel = "Record the decision",
}: {
  allowed: Outcome[];
  busy: boolean;
  onSubmit: (d: DecisionDraft) => void;
  submitLabel?: string;
}) {
  const [d, setD] = useState<DecisionDraft>({
    outcome: allowed[0] ?? "deferred",
    context: "",
    options: "",
    decision: "",
    consequences: "",
    conditions: "",
    condition_expires: "",
    review_on: "",
    is_public: true,
  });
  const set = <K extends keyof DecisionDraft>(k: K, v: DecisionDraft[K]) => setD({ ...d, [k]: v });
  const outcome = allowed.includes(d.outcome) ? d.outcome : (allowed[0] ?? "deferred");
  const approves = outcome === "approved" || outcome === "approved_with_conditions";
  const condErr =
    outcome === "approved_with_conditions" && (!d.conditions.trim() || !d.condition_expires)
      ? "Write the conditions and when they end."
      : "";
  const decErr = d.decision.trim().length < 5 ? "Write the decision (at least 5 characters)." : "";
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (condErr || decErr) return;
        onSubmit({ ...d, outcome });
      }}
    >
      <fieldset>
        <legend className="text-sm font-medium">Outcome</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {allowed.map((o) => (
            <label
              key={o}
              className={`cursor-pointer rounded-md border px-3 py-1.5 text-sm ${
                outcome === o ? "border-primary bg-primary/10 font-medium" : "border-border"
              }`}
            >
              <input
                type="radio"
                name="outcome"
                className="sr-only"
                checked={outcome === o}
                onChange={() => set("outcome", o)}
              />
              {OUTCOME_LABEL[o]}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Decision" hint="One or two sentences anyone can understand.">
        <textarea
          className={fieldClass}
          rows={2}
          maxLength={4000}
          value={d.decision}
          aria-invalid={!!decErr && d.decision.length > 0}
          onChange={(e) => set("decision", e.target.value)}
        />
      </Field>
      <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Decision record (context, options, consequences)
        </summary>
        <div className="mt-3 space-y-3">
          <Field label="Context" hint="Why this came to the committee.">
            <textarea
              className={fieldClass}
              rows={2}
              maxLength={4000}
              value={d.context}
              onChange={(e) => set("context", e.target.value)}
            />
          </Field>
          <Field label="Options considered">
            <textarea
              className={fieldClass}
              rows={2}
              maxLength={4000}
              value={d.options}
              onChange={(e) => set("options", e.target.value)}
            />
          </Field>
          <Field label="Consequences" hint="What changes, who is affected, what it costs.">
            <textarea
              className={fieldClass}
              rows={2}
              maxLength={4000}
              value={d.consequences}
              onChange={(e) => set("consequences", e.target.value)}
            />
          </Field>
        </div>
      </details>
      {outcome === "approved_with_conditions" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="Conditions">
              <textarea
                className={fieldClass}
                rows={2}
                maxLength={2000}
                value={d.conditions}
                onChange={(e) => set("conditions", e.target.value)}
              />
            </Field>
          </div>
          <Field label="Conditions end on">
            <input
              type="date"
              className={fieldClass}
              value={d.condition_expires}
              onChange={(e) => set("condition_expires", e.target.value)}
            />
          </Field>
        </div>
      )}
      {approves && (
        <Field
          label="Review the impact on"
          hint="Optional: the date to check whether the decision achieved its aim."
        >
          <input
            type="date"
            className={fieldClass}
            value={d.review_on}
            onChange={(e) => set("review_on", e.target.value)}
          />
        </Field>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={d.is_public}
          onChange={(e) => set("is_public", e.target.checked)}
        />
        Show in the public decision log (decision text only, never votes or names)
      </label>
      {(condErr || (decErr && d.decision.length > 0)) && (
        <p role="alert" className="text-sm text-destructive">
          {condErr || decErr}
        </p>
      )}
      <Button type="submit" disabled={busy || !!condErr || !!decErr}>
        {busy ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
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
