import { Link, useSearch } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarDays,
  Gavel,
  KanbanSquare,
  LayoutDashboard,
  ListChecks,
  Target,
  Users,
} from "lucide-react";
import { PageHeading } from "@/components/PageHeading";
import { govBoardQuery } from "./query";
import { OverviewTab } from "./OverviewTab";
import { PipelineTab } from "./PipelineTab";
import { MeetingsTab } from "./MeetingsTab";
import { DecisionsTab } from "./DecisionsTab";
import { ExecutionTab } from "./ExecutionTab";
import { TargetsTab } from "./TargetsTab";
import { TeamTab } from "./TeamTab";
import { ReportsTab } from "./ReportsTab";
import { BoardroomOverview, MissionOverview } from "./OverviewLayouts";
import { useRadarStore } from "@/lib/radar-store";
import { GOVCOM_LAYOUT_INFO, parseGovcomLayout } from "@/lib/page-layouts";
import { LayoutPreviewBanner } from "@/components/appearance/LayoutPreviewBanner";
import { isOpenItem } from "@/lib/gov";

import { GOV_TABS, type GovTab } from "./tabs";
export { GOV_TABS, type GovTab };

const NAV: { tab: GovTab; label: string; icon: typeof Gavel }[] = [
  { tab: "overview", label: "Overview", icon: LayoutDashboard },
  { tab: "pipeline", label: "Pipeline", icon: KanbanSquare },
  { tab: "meetings", label: "Meetings", icon: CalendarDays },
  { tab: "decisions", label: "Decisions", icon: Gavel },
  { tab: "execution", label: "Execution", icon: ListChecks },
  { tab: "targets", label: "Targets", icon: Target },
  { tab: "team", label: "Team", icon: Users },
  { tab: "reports", label: "Reports", icon: BarChart3 },
];

/** Committee workspace, plus the banner while a `?layout=` preview is shown. */
export function GovShell() {
  const search = useSearch({ from: "/_authenticated/manage_/committee" });
  const saved = parseGovcomLayout(useRadarStore().settings.govcomLayout);
  const name = (id: string) => GOVCOM_LAYOUT_INFO.find((l) => l.id === id)?.name ?? id;
  return (
    <>
      {search.layout && (
        <div className="px-4 sm:px-6">
          <LayoutPreviewBanner
            previewName={name(search.layout)}
            savedName={name(saved)}
            closeTo={
              <Link
                to="/manage/committee"
                search={{ tab: search.tab }}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Close preview
              </Link>
            }
          />
        </div>
      )}
      <GovShellLayout />
    </>
  );
}

/** Committee workspace: heading, section navigation and the access check (the server re-checks every call). */
function GovShellLayout() {
  const { data } = useSuspenseQuery(govBoardQuery());
  const search = useSearch({ from: "/_authenticated/manage_/committee" });
  const tab: GovTab = search.tab ?? "overview";
  const savedLayout = parseGovcomLayout(useRadarStore().settings.govcomLayout);
  const layout = search.layout ?? savedLayout;
  if (!data.access.allowed)
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <PageHeading>Governance committee</PageHeading>
        <p className="mt-3 text-sm text-muted-foreground">
          Only administrators, committee managers and committee members can open this section. Ask
          an administrator or a committee manager to add you to the committee team.
        </p>
        <Link to="/decisions" className="mt-3 inline-block text-sm underline">
          Read the public decision log
        </Link>
      </div>
    );
  const role = data.access.admin
    ? "Administrator"
    : data.access.manager
      ? "Committee manager"
      : data.access.role
        ? `Committee ${data.access.role}`
        : "Committee";
  const counts: Partial<Record<GovTab, number>> = {
    pipeline: data.items.filter(isOpenItem).length,
    meetings: data.meetings.filter((m) => m.stage !== "closed").length,
    decisions: data.decisions.length,
    execution: data.actions.filter((a) => a.status !== "done" && a.status !== "cancelled").length,
  };
  const body = (
    <>
      {tab === "overview" &&
        (layout === "mission" ? (
          <MissionOverview board={data} />
        ) : layout === "boardroom" ? (
          <BoardroomOverview board={data} />
        ) : (
          <OverviewTab board={data} />
        ))}
      {tab === "pipeline" && <PipelineTab board={data} itemId={search.item} />}
      {tab === "meetings" && <MeetingsTab board={data} meetingId={search.meeting} />}
      {tab === "decisions" && <DecisionsTab board={data} />}
      {tab === "execution" && <ExecutionTab board={data} />}
      {tab === "targets" && <TargetsTab board={data} />}
      {tab === "team" && <TeamTab board={data} />}
      {tab === "reports" && <ReportsTab board={data} />}
    </>
  );

  if (layout === "mission")
    return (
      <div className="flex min-h-[calc(100vh-4rem)] flex-wrap">
        <nav
          aria-label="Committee sections"
          className="w-full shrink-0 border-border bg-card p-4 text-card-foreground lg:w-64 lg:border-e lg:py-6"
        >
          <p className="px-3 text-sm font-semibold">GovCom</p>
          <p className="px-3 pb-4 text-xs text-muted-foreground">{role}</p>
          <ul className="flex gap-1 overflow-x-auto lg:flex-col">
            {NAV.map((n) => {
              const on = tab === n.tab;
              return (
                <li key={n.tab}>
                  <Link
                    to="/manage/committee"
                    search={
                      n.tab === "overview"
                        ? { layout: search.layout }
                        : { tab: n.tab, layout: search.layout }
                    }
                    aria-current={on ? "page" : undefined}
                    className={`flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      on
                        ? "bg-primary font-semibold text-primary-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    }`}
                  >
                    <n.icon aria-hidden="true" className="size-4 shrink-0" />
                    <span className="flex-1">{n.label}</span>
                    {counts[n.tab] !== undefined && (
                      <span className="tabular-nums text-xs">{counts[n.tab]}</span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="min-w-0 flex-[999_1_640px] px-4 py-6 sm:px-8">
          <PageHeading className="text-3xl sm:text-4xl">Governance committee</PageHeading>
          <div className="mt-4">{body}</div>
        </div>
      </div>
    );

  if (layout === "boardroom")
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-muted-foreground">GovCom · {role}</p>
            <PageHeading className="text-4xl font-extrabold tracking-tight sm:text-5xl">
              Governance committee
            </PageHeading>
          </div>
          <nav aria-label="Committee sections" className="max-w-full overflow-x-auto">
            <ul className="flex min-w-max gap-1 rounded-full bg-muted/70 p-1">
              {NAV.map((n) => {
                const on = tab === n.tab;
                return (
                  <li key={n.tab}>
                    <Link
                      to="/manage/committee"
                      search={
                        n.tab === "overview"
                          ? { layout: search.layout }
                          : { tab: n.tab, layout: search.layout }
                      }
                      aria-current={on ? "page" : undefined}
                      className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        on
                          ? "bg-foreground font-semibold text-background"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {n.label}
                      {counts[n.tab] ? (
                        <span className="tabular-nums text-xs">{counts[n.tab]}</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
        <div className="mt-6">{body}</div>
      </div>
    );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <PageHeading>Governance committee</PageHeading>
        <p className="text-sm text-muted-foreground">{role}</p>
      </div>
      <nav aria-label="Committee sections" className="mt-4 overflow-x-auto">
        <ul className="flex min-w-max gap-x-1 border-b border-border">
          {NAV.map((n) => (
            <li key={n.tab}>
              <Link
                to="/manage/committee"
                search={
                  n.tab === "overview"
                    ? { layout: search.layout }
                    : { tab: n.tab, layout: search.layout }
                }
                aria-current={tab === n.tab ? "page" : undefined}
                className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  tab === n.tab
                    ? "border-primary font-medium text-foreground"
                    : "border-transparent text-muted-foreground"
                }`}
              >
                <n.icon aria-hidden="true" className="size-4" />
                {n.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-6">{body}</div>
    </div>
  );
}

export { GovLoading, GovError } from "./GovStates";
