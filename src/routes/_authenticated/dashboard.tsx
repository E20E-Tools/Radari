import { FeatureGate, guardFeatureRoute, useFeature } from "@/lib/feature-provider";
import { PageHeading } from "@/components/PageHeading";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { ProposalsOverview } from "@/components/ProposalsOverview";
import { TeamWorkTabs } from "@/components/TeamWorkTabs";
import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Ban, Hourglass, UserX } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { getHoldReport } from "@/lib/teams.functions";
import { staleTechnologies } from "@/lib/item-moves";
import { riyadhDate } from "@/lib/evaluation-reminder";
import type { ReactNode } from "react";
import { RingPill } from "@/components/analyze/AnalyzePage";
import { Kpi } from "@/components/dashboard/parts";
import { MyWeek } from "@/components/dashboard/MyWeek";
import { HolidayCalendarNotice } from "@/components/dashboard/HolidayCalendarNotice";
import { supabase } from "@/integrations/supabase/client";
import { useRadarStore } from "@/lib/radar-store";
import type { RadarItem } from "@/lib/radar-types";
import { computeKpis, isReviewOverdue } from "@/lib/dashboard";
import { HealthScoreList } from "@/components/health/HealthScoreCard";
import { ExitPlanReminderPreview } from "@/components/exit-plan/ExitPlanReminderPreview";
import { useAuth } from "@/lib/auth";

const AiDashboardPanels = lazy(() =>
  import("@/components/ai-view/AiDashboardPanels").then((m) => ({ default: m.AiDashboardPanels })),
);
const QuarterlyReportCard = lazy(() =>
  import("@/components/QuarterlyReportCard").then((m) => ({ default: m.QuarterlyReportCard })),
);

export const Route = createFileRoute("/_authenticated/dashboard")({
  staticData: { sitemap: false, feature: "dashboard" },
  beforeLoad: () => guardFeatureRoute("dashboard"),
  head: () => ({
    meta: [
      { title: "Team dashboard — Tech Radar" },
      {
        name: "description",
        content: "Team overview: review KPIs, governance proposals and what needs attention now.",
      },
      { property: "og:title", content: "Team dashboard — Tech Radar" },
      {
        property: "og:description",
        content: "Track technologies needing review, owners and open governance requests.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AdminMfaRequired>
      <DashboardPage />
    </AdminMfaRequired>
  ),
});

function DashboardPage() {
  const { items } = useRadarStore();
  const { isAdmin } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  const kpis = useMemo(() => computeKpis(items, today), [items, today]);
  const overdue = useMemo(
    () =>
      items
        .filter((i) => isReviewOverdue(i, today))
        .sort((a, b) => (a.nextReviewDate ?? "").localeCompare(b.nextReviewDate ?? "")),
    [items, today],
  );
  const unassigned = useMemo(() => items.filter((i) => !i.techChampion?.trim()), [items]);
  const staleOn = useFeature("stale_reviews").allowed;
  const teamUsageOn = useFeature("team_usage").allowed;
  const loadHold = useServerFn(getHoldReport);
  const holdQ = useQuery({
    queryKey: ["dashboard-hold-in-use"],
    queryFn: () => loadHold(),
    enabled: teamUsageOn,
    staleTime: 5 * 60_000,
  });
  // Hold technologies that teams still use (not already retiring): migrate away or note why.
  const holdInUse = useMemo(() => {
    const teams = new Map<string, Set<string>>();
    for (const r of holdQ.data ?? [])
      if (r.kind === "hold_usage" && r.status !== "retiring" && r.team_name)
        (teams.get(r.item_id) ?? teams.set(r.item_id, new Set()).get(r.item_id)!).add(r.team_name);
    return {
      items: items.filter((i) => teams.has(i.id)),
      detail: (id: string) => {
        const n = teams.get(id)?.size ?? 0;
        return n === 1 ? "1 team" : `${n} teams`;
      },
    };
  }, [holdQ.data, items]);
  const stale = useMemo(() => staleTechnologies(items, riyadhDate(new Date())), [items]);
  const staleSince = useMemo(
    () => new Map(stale.map((s) => [s.item.id, `since ${s.since.slice(0, 7)}`])),
    [stale],
  );
  const openReq = useQuery({
    queryKey: ["dash-open-requests"],
    queryFn: async () => {
      const { count } = await supabase
        .from("technology_requests")
        .select("id", { count: "exact", head: true })
        .neq("stage", "decided");
      return count ?? 0;
    },
  });

  return (
    <div dir={"ltr"} className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <TeamWorkTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <PageHeading>{"Team dashboard"}</PageHeading>
          <p className="text-sm text-muted-foreground">
            {"What needs attention now. Filter, save views and bulk-update in the workbench."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/dashboard/technologies"
            search={{}}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:border-primary/60"
          >
            {"Open technology workbench"}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          {isAdmin && (
            <FeatureGate feature="radar_comparison">
              <Link
                to="/radar-comparison"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:border-primary/60"
              >
                {"Compare with another radar"}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </FeatureGate>
          )}
        </div>
      </div>

      <FeatureGate feature="request_sla">
        <HolidayCalendarNotice />
      </FeatureGate>
      <MyWeek />

      <section className="grid grid-cols-2 gap-3 md:grid-cols-5" aria-label={"Key figures"}>
        <Kpi label="Technologies" value={kpis.total} to="/dashboard/technologies" search={{}} />
        <Kpi label="Needing review" value={kpis.needingReview} />
        <Kpi
          label="Review overdue"
          value={kpis.overdue}
          tone={kpis.overdue ? "alert" : undefined}
          to="/dashboard/technologies"
          search={{ overdue: true }}
          hint="Show them in the workbench"
        />
        <Kpi label="Health" value={`${kpis.health}%`} />
        <Kpi
          label="Open governance requests"
          value={openReq.data ?? "…"}
          to="/requests"
          hint="Open the requests center"
        />
      </section>
      <p className="text-xs text-muted-foreground">
        {"Health = share with an owner, security approval and a current review date."}
      </p>

      <FeatureGate feature="requests">
        <ProposalsOverview />
      </FeatureGate>

      <FeatureGate feature="health_score">
        <HealthScoreList items={items} />
      </FeatureGate>
      {isAdmin && (
        <FeatureGate feature="exit_plan_tracking">
          <ExitPlanReminderPreview />
        </FeatureGate>
      )}

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <AttentionList
          title="Reviews overdue"
          icon={<AlertTriangle className="size-4 text-destructive" aria-hidden />}
          items={overdue}
          empty="No review is overdue."
          detail={(i) => i.nextReviewDate ?? ""}
          more={{ overdue: true }}
        />
        <AttentionList
          title="No owner"
          icon={<UserX className="size-4 text-muted-foreground" aria-hidden />}
          items={unassigned}
          empty="Every technology has an owner."
          more={{ unassigned: true }}
        />
        {staleOn && (
          <AttentionList
            title="Waiting for a decision"
            icon={<Hourglass className="size-4 text-warning" aria-hidden />}
            items={stale.map((s) => s.item)}
            empty="Nothing has sat in Trial or Assess for a year."
            detail={(i) => staleSince.get(i.id) ?? ""}
            note="12 months or more in Trial or Assess without a move: adopt it, hold it, or note why it stays."
          />
        )}
        {teamUsageOn && !holdQ.isError && (
          <AttentionList
            title="On Hold, still in use"
            icon={<Ban className="size-4 text-destructive" aria-hidden />}
            items={holdInUse.items}
            empty={holdQ.isPending ? "Loading…" : "No team uses a Hold technology."}
            detail={(i) => holdInUse.detail(i.id)}
            note="Teams still use these though they are on Hold: plan the move away, or record why they stay."
          />
        )}
      </div>

      <FeatureGate feature="reports_activity">
        <Suspense fallback={null}>
          <QuarterlyReportCard />
        </Suspense>
      </FeatureGate>
      <FeatureGate feature="ai_dashboard_builder">
        <Suspense fallback={null}>
          <AiDashboardPanels />
        </Suspense>
      </FeatureGate>
    </div>
  );
}

function AttentionList({
  title,
  icon,
  items,
  empty,
  detail,
  more,
  note,
}: {
  title: string;
  icon: ReactNode;
  items: RadarItem[];
  empty: string;
  detail?: (i: RadarItem) => string;
  more?: { overdue?: boolean; unassigned?: boolean };
  note?: string;
}) {
  const shown = items.slice(0, 6);
  return (
    <section
      aria-label={title}
      className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <h2 className="flex items-center gap-2 text-base font-semibold">
        {icon}
        {title}
        <span className="text-sm font-normal text-muted-foreground tabular-nums">
          ({items.length})
        </span>
      </h2>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((i) => (
            <li key={i.id} className="flex min-h-10 items-center gap-3 py-1.5 text-sm">
              <Link
                to="/tech/$itemId"
                params={{ itemId: i.id }}
                className="min-w-0 flex-1 truncate font-medium text-primary underline-offset-4 hover:underline"
              >
                {i.name}
              </Link>
              <RingPill ring={i.ring} />
              {detail && (
                <span className="w-24 shrink-0 text-end text-xs tabular-nums text-muted-foreground">
                  {detail(i)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {items.length > shown.length && !more && (
        <p className="text-sm text-muted-foreground">{`and ${items.length - shown.length} more`}</p>
      )}
      {items.length > shown.length && more && (
        <Link
          to="/dashboard/technologies"
          search={more}
          className="inline-flex min-h-6 items-center text-sm text-primary underline-offset-4 hover:underline"
        >
          {`Show all ${items.length} in the workbench`}
        </Link>
      )}
    </section>
  );
}
