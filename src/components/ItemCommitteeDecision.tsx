import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { OUTCOME_LABEL } from "@/lib/gov";
import { getPublicDecisions } from "@/lib/gov.functions";
import { useI18n } from "@/lib/i18n";

/**
 * Latest committee decision on this technology for signed-in accounts, from the public decision
 * log: outcome, date, the decision text and any conditions. Never votes or people.
 */
export function ItemCommitteeDecision({ itemId }: { itemId: string }) {
  const { user } = useAuth();
  const features = useFeatures();
  const { t, tx, tl, fmtDate } = useI18n();
  const load = useServerFn(getPublicDecisions);
  const on = !!user && features.allowed("governance_committee");
  const q = useQuery({
    queryKey: ["gov-public-decisions", itemId],
    queryFn: () => load({ data: { technologyId: itemId } }),
    enabled: on,
    retry: false,
    staleTime: 60_000,
  });
  const all = q.data ?? [];
  const d = all[0];
  if (!on || !d) return null;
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
        <Badge variant="secondary">{tl(OUTCOME_LABEL[d.outcome] ?? d.outcome)}</Badge>
        {d.proposed_ring && (
          <span>
            → {t(`ring.${d.proposed_ring}` as never)}
            {d.applied ? "" : ` (${tx("not yet applied")})`}
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          GOV-{d.ref} · {fmtDate(d.decided_at, { dateStyle: "medium" }, "en-GB")}
        </span>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{d.decision}</p>
      {d.conditions && (
        <p className="mt-1 text-xs text-muted-foreground">
          {tx("Conditions")}: {d.conditions}
          {d.condition_expires &&
            ` (${tx("until")} ${fmtDate(d.condition_expires, { dateStyle: "medium" }, "en-GB")})`}
        </p>
      )}
      {all.length > 1 && (
        <Link
          to="/decisions"
          search={{ tech: itemId }}
          className="mt-2 inline-block text-xs underline"
        >
          {tx("All {n} decisions on this technology", { n: String(all.length) })}
        </Link>
      )}
    </section>
  );
}
