import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { OUTCOME_LABELS, type Outcome } from "@/lib/committee";
import {
  getItemPublicCommitteeDecision,
  type PublicCommitteeDecision as D,
} from "@/lib/committee-decisions.functions";
import { useI18n } from "@/lib/i18n";

/**
 * Latest finalized committee decision for signed-in accounts: outcome, date and ring change only.
 * The database returns no votes, comments, rationale or names.
 */
export function ItemCommitteeDecision({ itemId }: { itemId: string }) {
  const { user } = useAuth();
  const { t, tx, tl, fmtDate } = useI18n();
  const arrow = "→";
  const ring = (r: string | null) => (r ? t(`ring.${r}` as never) : "—");
  const load = useServerFn(getItemPublicCommitteeDecision);
  const [d, setD] = useState<D | null>(null);
  useEffect(() => {
    setD(null);
    if (!user) return;
    load({ data: { itemId } })
      .then(setD)
      .catch(() => setD(null));
  }, [user, itemId, load]);
  if (!d || !d.outcome) return null;
  const change =
    d.decision === "move"
      ? `${ring(d.fromRing)} ${arrow} ${ring(d.toRing)}`
      : d.decision === "add"
        ? `${arrow} ${ring(d.toRing)}`
        : d.decision === "remove"
          ? `${ring(d.fromRing)} ${arrow} ${tx("removed")}`
          : null;
  return (
    <section
      className="rounded-xl border border-border bg-card p-4"
      aria-labelledby="latest-committee-decision"
    >
      <h2
        id="latest-committee-decision"
        className="text-xs font-semibold uppercase tracking-widest text-muted-foreground"
      >
        {tx("Latest committee decision")}
      </h2>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="secondary">{tl(OUTCOME_LABELS[d.outcome as Outcome] ?? d.outcome)}</Badge>
        {change && <span>{change}</span>}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {fmtDate(d.decidedOn, { dateStyle: "medium" }, "en-GB")}
      </p>
    </section>
  );
}
