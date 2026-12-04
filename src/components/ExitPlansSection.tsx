import { riyadhToday } from "@/lib/riyadh-date";
import { useQuery } from "@tanstack/react-query";
import { FileDown, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { serializeReport } from "@/lib/report-serialization";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import {
  exitPlansTable,
  buildExitPlans,
  type ExitStatus,
  type PlanStewardship,
  type PlanUsage,
} from "@/lib/exit-plans";

const STATUS: Record<ExitStatus, { label: string; tone: string }> = {
  overdue: { label: "Past retirement date", tone: "bg-destructive/15 text-destructive" },
  no_plan: { label: "No exit plan", tone: "bg-warning/15 text-foreground" },
  not_started: { label: "Not started", tone: "bg-muted text-foreground" },
  on_track: { label: "In progress", tone: "bg-primary/10 text-primary-ink" },
  done: { label: "All teams moved off", tone: "bg-primary/15 text-primary-ink" },
};

/** Exit plans for every Hold technology: replacement, retirement date and team progress. */
export function ExitPlansSection() {
  const { tx, tl, fmtDate } = useI18n();
  const { items } = useRadarStore();
  const { isAdmin } = useAuth();
  const teamsOn = useFeatures().allowed("team_usage");
  const q = useQuery({
    queryKey: ["exit-plans", teamsOn, !!isAdmin],
    queryFn: async () => {
      const [stew, usage, teams, events] = await Promise.all([
        supabase
          .from("technology_stewardship")
          .select("item_id,plan_kind,replacement_id,migration_milestone,sunset_date"),
        teamsOn ? supabase.from("team_usage").select("team_id,item_id,status") : null,
        teamsOn ? supabase.from("teams").select("id,name") : null,
        teamsOn && isAdmin
          ? supabase
              .from("team_usage_events")
              .select("team_id,item_id,action")
              .eq("action", "usage.remove")
          : null,
      ]);
      const removed = new Map<string, string[]>();
      for (const e of (events?.data ?? []) as { team_id: string; item_id: string }[])
        removed.set(e.item_id, [...(removed.get(e.item_id) ?? []), e.team_id]);
      return {
        stew: (stew.data ?? []) as PlanStewardship[],
        usage: (usage?.data ?? []) as PlanUsage[],
        teams: new Map(
          ((teams?.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]),
        ),
        removed,
      };
    },
  });
  if (q.isError)
    return <p className="text-sm text-destructive">{tx("Exit plans could not be loaded.")}</p>;
  if (!q.data) return <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>;
  const today = riyadhToday();
  const plans = buildExitPlans(
    items,
    q.data.stew,
    q.data.usage,
    q.data.removed,
    (id) => q.data.teams.get(id) ?? id,
    today,
  );
  const count = (s: ExitStatus) => plans.filter((p) => p.status === s).length;
  return (
    <section className="space-y-4" data-testid="exit-plans">
      <div>
        <h2 className="font-display text-lg font-semibold">
          {tx("Exit plans for Hold technologies")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {tx(
            "What replaces each Hold technology, by when, and how many teams have moved off it. Plans are edited on the Review calendar; team usage on the technology page.",
          )}
        </p>
        <p className="mt-2 text-sm text-foreground">
          {tx("{total} on Hold · {over} past date · {none} without a plan · {done} finished", {
            total: plans.length,
            over: count("overdue"),
            none: count("no_plan"),
            done: count("done"),
          })}
        </p>
        {plans.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 print:hidden">
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                try {
                  const { exportExcel } = await import("@/lib/report-export");
                  await exportExcel([exitPlansTable(plans)], `exit-plans-${today}`);
                } catch {
                  toast.error(tx("Could not create the Excel file."));
                }
              }}
            >
              <FileDown className="size-4" aria-hidden="true" />
              {tx("Export to Excel")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const { content } = serializeReport(
                  [exitPlansTable(plans)],
                  "html",
                  `Exit plans — ${today}`,
                );
                const w = window.open("", "_blank");
                if (!w) {
                  toast.error(tx("Allow pop-ups for this site to print or save as PDF."));
                  return;
                }
                w.document.write(
                  content.replace(
                    "<body>",
                    "<style>body{font:12px system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}</style><body>",
                  ),
                );
                w.document.close();
                w.focus();
                w.print();
              }}
            >
              <Printer className="size-4" aria-hidden="true" />
              {tx("Print or save as PDF")}
            </Button>
          </div>
        )}
        {!teamsOn && (
          <p className="mt-1 text-xs text-muted-foreground">
            {tx(
              "Team progress appears when “Team usage & Hold report” is switched on in Features.",
            )}
          </p>
        )}
      </div>
      {plans.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tx("No technology is on Hold.")}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {plans.map((p) => (
            <li key={p.item.id} className="rounded-xl border border-border bg-card p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link
                  to="/tech/$itemId"
                  params={{ itemId: p.item.id }}
                  className="font-semibold text-primary hover:underline"
                >
                  {p.item.name}
                </Link>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[p.status].tone}`}
                >
                  {tl(STATUS[p.status].label)}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">{tx("Replace with")}</dt>
                <dd className="text-foreground">{p.replacement ?? tx("Not decided")}</dd>
                <dt className="text-muted-foreground">{tx("Retire by")}</dt>
                <dd className="text-foreground">{p.sunset ? fmtDate(p.sunset) : tx("No date")}</dd>
                {p.milestone && (
                  <>
                    <dt className="text-muted-foreground">{tx("Milestone")}</dt>
                    <dd className="text-foreground">{p.milestone}</dd>
                  </>
                )}
              </dl>
              {p.progress !== null && (
                <div className="mt-3">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">{tx("Teams moved off")}</span>
                    <span className="font-medium text-foreground">{p.progress}%</span>
                  </div>
                  <div
                    className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-label={tx("Teams moved off {name}", { name: p.item.name })}
                    aria-valuenow={p.progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div className="h-full bg-primary" style={{ width: `${p.progress}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[
                      p.done.length ? `${tx("Done")}: ${p.done.join(", ")}` : "",
                      p.retiring.length ? `${tx("Moving off")}: ${p.retiring.join(", ")}` : "",
                      p.using.length ? `${tx("Still using")}: ${p.using.join(", ")}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
