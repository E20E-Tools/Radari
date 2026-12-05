import { riyadhToday } from "@/lib/riyadh-date";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarClock, UserX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { buildRows, reviewStats, type Stewardship } from "@/lib/reviews";

/** Admin attention line: technologies past their review date or without an owner. */
export function ReviewsAttentionKpi() {
  const { tx } = useI18n();
  const { items } = useRadarStore();
  const stew = useQuery({
    queryKey: ["stewardship"],
    queryFn: async () => {
      const { data, error } = await supabase.from("technology_stewardship").select("*");
      if (error) throw error;
      return (data ?? []) as Stewardship[];
    },
  });
  if (!stew.data) return null;
  const today = riyadhToday();
  const stats = reviewStats(buildRows(items, stew.data, today), today);
  const cards = [
    {
      key: "overdue" as const,
      n: stats.overdue,
      icon: CalendarClock,
      title: tx("Review overdue"),
      cta: tx("Plan reviews"),
    },
    {
      key: "ownerless" as const,
      n: stats.ownerless,
      icon: UserX,
      title: tx("No owner"),
      cta: tx("Assign owners"),
    },
  ];
  return (
    <section aria-labelledby="ov-stewardship" data-testid="reviews-attention-kpi">
      <h3 id="ov-stewardship" className="mb-3 font-display text-base font-semibold">
        {tx("Ownership and reviews")}
      </h3>
      <ul className="grid gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <li key={c.key}>
            <Link
              to="/reviews"
              search={{ filter: c.key }}
              className="flex h-full items-center gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary"
            >
              <c.icon
                className={`size-5 ${c.n ? "text-destructive" : "text-muted-foreground"}`}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-muted-foreground">{c.title}</span>
                <span className="font-display text-2xl font-semibold text-foreground">{c.n}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                {c.cta} <ArrowRight className="size-3.5" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
