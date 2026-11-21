import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { parseMoveDetails, type RingReview } from "@/lib/ai-insights";
import { useMoveExplanation } from "./use-move-explanation";

const CONF_TONE = {
  high: "border-primary/50 text-foreground",
  medium: "border-border text-foreground",
  low: "border-destructive/50 text-destructive",
};

/**
 * What the reviewer needs before approving or rejecting an AI ring move: the details the
 * monthly review wrote (newer runs), and an on-demand, deeper AI explanation.
 */
export function MoveRecommendationDetails({ review }: { review: RingReview }) {
  const { tx, tl } = useI18n();
  const stored = parseMoveDetails(review.details);
  const q = useMoveExplanation(review);
  const x = q.data;
  const rows: [string, string][] = x
    ? [
        [tx("Why now"), x.why],
        [tx("Evidence"), x.evidence],
        [tx("Risks if accepted"), x.risks],
        [tx("What changes"), x.impact],
      ]
    : stored
      ? [
          [tx("Evidence"), stored.evidence],
          [tx("Risks if accepted"), stored.risks],
          [tx("What changes"), stored.impact],
        ]
      : [];
  const confidence = x?.confidence ?? stored?.confidence;
  return (
    <section
      aria-label={tx("Details for reviewers")}
      className="rounded-lg border border-border bg-muted/30 p-3 text-xs"
      data-testid="move-details"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-foreground">{tx("Details for reviewers")}</h4>
        <div className="flex items-center gap-2">
          {confidence && (
            <span className={`rounded-full border px-2 py-0.5 ${CONF_TONE[confidence]}`}>
              {tx("AI confidence: {c}", { c: confidence })}
            </span>
          )}
          {!x && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={q.isFetching}
              onClick={() => void q.refetch()}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {q.isFetching ? tx("Explaining…") : tx("Explain in detail")}
            </Button>
          )}
        </div>
      </div>
      {q.error && <p className="mt-1 text-destructive">{tl(q.error.message)}</p>}
      {rows.length ? (
        <dl className="mt-2 space-y-1.5">
          {rows
            .filter(([, v]) => v.trim())
            .map(([k, v]) => (
              <div key={k}>
                <dt className="font-medium text-foreground">{k}</dt>
                <dd className="text-muted-foreground">{v}</dd>
              </div>
            ))}
        </dl>
      ) : (
        !q.isFetching && (
          <p className="mt-1 text-muted-foreground">
            {tx(
              "This recommendation came from an older review without details. Use “Explain in detail” before deciding.",
            )}
          </p>
        )
      )}
      {x && x.checks.length > 0 && (
        <div className="mt-2">
          <p className="font-medium text-foreground">{tx("Check before deciding")}</p>
          <ul className="list-disc ps-4 text-muted-foreground">
            {x.checks.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-2 text-muted-foreground">
        {tx("AI advice only: verify inside the company. Nothing changes until a person approves.")}
      </p>
    </section>
  );
}
