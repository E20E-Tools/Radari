import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ArrowRight, SearchX } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { getUnmetSearches } from "@/lib/insights.functions";

/** Settings landing KPI (admins): distinct unmet queries in 30 days with 2+ visitors, not dismissed. */
export function UnmetSearchesKpi() {
  const { tx } = useI18n();
  const read = useServerFn(getUnmetSearches);
  const q = useQuery({
    queryKey: ["unmet-searches-kpi"],
    queryFn: () => read({ data: { days: 30, showAll: false, includeDismissed: false } }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const n = q.data?.total;
  return (
    <Link
      to="/manage"
      search={{ section: "insights", tab: "searches" }}
      className="flex max-w-sm flex-col gap-1 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary"
    >
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <SearchX className="size-4" aria-hidden="true" />
        {tx("Unmet searches (30 days)")}
      </span>
      <span className="font-display text-2xl font-semibold text-foreground" aria-live="polite">
        {q.isError ? "—" : n === undefined ? "…" : n}
      </span>
      <span className="text-xs text-muted-foreground">{tx("Searched by 2 or more visitors")}</span>
      <span className="mt-auto inline-flex items-center gap-1 text-xs font-medium text-primary">
        {tx("Show searches")} <ArrowRight className="size-3.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
