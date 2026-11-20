import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ClipboardList } from "lucide-react";
import { UNAPPLIED_ATTENTION_DAYS } from "@/lib/committee-followup";
import { useI18n } from "@/lib/i18n";
import { committeeAttentionQuery } from "./query";

/** Admin overview: approved changes unapplied for more than 7 days and overdue committee follow-ups. */
export function CommitteeFollowupKpi() {
  const { tx } = useI18n();
  const { data } = useQuery(committeeAttentionQuery());
  if (!data || (!data.unappliedOver7 && !data.overdueActions)) return null;
  return (
    <section
      aria-labelledby="ov-committee-followup"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/60 bg-card p-4"
      data-testid="committee-followup-kpi"
    >
      <div className="flex items-center gap-3">
        <ClipboardList className="size-5 text-warning" aria-hidden="true" />
        <div>
          <h3 id="ov-committee-followup" className="text-sm font-semibold">
            {tx("Committee follow-up")}
          </h3>
          <ul className="text-sm text-muted-foreground">
            {data.unappliedOver7 > 0 && (
              <li>
                {tx("{n} approved radar change(s) not applied for more than {days} days.", {
                  n: data.unappliedOver7,
                  days: UNAPPLIED_ATTENTION_DAYS,
                })}
              </li>
            )}
            {data.overdueActions > 0 && (
              <li>{tx("{n} committee follow-up(s) overdue.", { n: data.overdueActions })}</li>
            )}
          </ul>
        </div>
      </div>
      <Link
        to="/manage/committee/actions"
        className="inline-flex items-center gap-1 text-xs font-medium text-primary"
      >
        {tx("Open follow-ups")} <ArrowRight className="size-3.5" aria-hidden="true" />
      </Link>
    </section>
  );
}
