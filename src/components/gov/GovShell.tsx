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

/** Committee workspace: heading, section navigation and the access check (the server re-checks every call). */
export function GovShell() {
  const { data } = useSuspenseQuery(govBoardQuery());
  const search = useSearch({ from: "/_authenticated/manage_/committee" });
  const tab: GovTab = search.tab ?? "overview";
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
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <PageHeading>Governance committee</PageHeading>
        <p className="text-sm text-muted-foreground">
          {data.access.admin
            ? "Administrator"
            : data.access.manager
              ? "Committee manager"
              : data.access.role
                ? `Committee ${data.access.role}`
                : "Committee"}
        </p>
      </div>
      <nav aria-label="Committee sections" className="mt-4 overflow-x-auto">
        <ul className="flex min-w-max gap-x-1 border-b border-border">
          {NAV.map((n) => (
            <li key={n.tab}>
              <Link
                to="/manage/committee"
                search={n.tab === "overview" ? {} : { tab: n.tab }}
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
      <div className="mt-6">
        {tab === "overview" && <OverviewTab board={data} />}
        {tab === "pipeline" && <PipelineTab board={data} itemId={search.item} />}
        {tab === "meetings" && <MeetingsTab board={data} meetingId={search.meeting} />}
        {tab === "decisions" && <DecisionsTab board={data} />}
        {tab === "execution" && <ExecutionTab board={data} />}
        {tab === "targets" && <TargetsTab board={data} />}
        {tab === "team" && <TeamTab board={data} />}
        {tab === "reports" && <ReportsTab board={data} />}
      </div>
    </div>
  );
}

export { GovLoading, GovError } from "./GovStates";
