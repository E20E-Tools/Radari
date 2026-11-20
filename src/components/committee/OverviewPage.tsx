import { useI18n } from "@/lib/i18n";
import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, CircleDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kpi, EmptyState } from "@/components/analyze/AnalyzePage";
import { ROLE_LABELS, isActionOverdue, nextMeetingDate } from "@/lib/committee";
import { STAGES, needsAction, stageFromCounts, type ViewerRole } from "@/lib/committee-flow";
import { committeeHomeQuery } from "./query";
import { MeetingBadge, Panel, Stepper, StatusBadge } from "./ui";
import { fmtDate } from "./format";
import { CommitteeSummary } from "./CommitteeSummary";
import { CommitteeKpis } from "./CommitteeKpis";
import { CommitteeReadinessNotice } from "./CommitteeRules";
import { UnappliedPanel } from "./UnappliedPanel";
import { useAuth } from "@/lib/auth";

/** Committee home: what waits for a decision, the next meeting, overdue follow-ups and your own to-dos. */
export function OverviewPage() {
  const { tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeHomeQuery());
  const { user } = useAuth();
  const linked = !!user && data.members.some((m) => m.active && m.userId === user.id);
  const role: ViewerRole = data.me.role ?? "secretary";
  const open = data.meetings.filter((m) => m.status !== "finalized");
  const waiting = open
    .filter((m) => m.status === "review" || m.status === "held")
    .reduce((n, m) => n + m.counts.undecided, 0);
  const pendingApply = data.meetings.reduce((n, m) => n + m.counts.pendingApply, 0);
  const overdue = data.actions.filter((a) => isActionOverdue(a)).length;
  const next = [...open].sort((a, b) => a.meetsAt.localeCompare(b.meetsAt))[0];
  const suggested = nextMeetingDate(data.cadence, data.meetings);
  const needs = needsAction({
    role,
    memberId: data.me.memberId,
    canEdit: data.canEdit,
    meetings: data.meetings,
    actions: data.actions,
    tr: tl,
  });

  if (!data.members.length && !data.meetings.length)
    return (
      <EmptyState
        title={tx("Set up your committee")}
        body={tx(
          "Start by adding the committee members and their roles, then plan the first meeting.",
        )}
        action={
          <Button asChild>
            <Link to="/manage/committee/members">
              {tx("Add members")} <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        }
      />
    );

  return (
    <div className="space-y-6">
      <CommitteeReadinessNotice rules={data.rules} />
      <div
        role="list"
        aria-label={tx("Committee at a glance")}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Kpi
          label={tx("Waiting for a decision")}
          value={waiting}
          hint={tx("Items in review or in session")}
        />
        <Kpi
          label={tx("Next meeting")}
          value={next ? fmtDate(next.meetsAt) : tx("None planned")}
          hint={
            next ? next.title : tx("Suggested: {date}", { date: fmtDate(suggested.toISOString()) })
          }
        />
        <Kpi
          label={tx("Overdue follow-ups")}
          value={overdue}
          hint={overdue ? tx("Need chasing") : tx("All on time")}
        />
        <Kpi
          label={tx("Waiting to apply")}
          value={pendingApply}
          hint={tx("Approved radar changes")}
        />
      </div>

      {linked && (
        <p className="text-sm">
          <Button asChild size="sm" variant="outline">
            <Link to="/committee-votes">
              {tx("My committee votes")} <ArrowRight aria-hidden="true" className="" />
            </Link>
          </Button>
        </p>
      )}
      <UnappliedPanel />

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel
          id="cm-needs"
          title={tx("Needs your action")}
          className="lg:col-span-2"
          actions={
            <span className="text-xs text-muted-foreground">
              {tx("Viewing as")}{" "}
              <strong className="text-foreground">
                {role === "secretary" ? tx("committee secretary") : tl(ROLE_LABELS[role])}
              </strong>
            </span>
          }
        >
          {needs.length ? (
            <ul className="divide-y divide-border">
              {needs.map((n) => (
                <li key={n.key} className="flex items-start gap-3 py-3">
                  {n.tone === "urgent" ? (
                    <AlertTriangle
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-destructive"
                    />
                  ) : (
                    <CircleDot aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{tl(n.title)}</p>
                    <p className="text-xs text-muted-foreground">{tl(n.detail)}</p>
                  </div>
                  {n.link === "meeting" && n.meetingId ? (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to="/manage/committee/meetings/$meetingId"
                        params={{ meetingId: n.meetingId }}
                      >
                        {tx("Open")} <span className="sr-only">{tl(n.title)}</span>
                      </Link>
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="outline">
                      <Link to="/manage/committee/actions">
                        {tx("Open")} <span className="sr-only">{tl(n.title)}</span>
                      </Link>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <CheckCircle2 aria-hidden="true" className="size-4 text-success" />
              {tx("Nothing needs your action right now.")}
            </p>
          )}
        </Panel>

        <Panel id="cm-next" title={tx("Next meeting")}>
          {next ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium text-foreground">{tl(next.title)}</p>
                <MeetingBadge status={next.status} />
              </div>
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <CalendarClock aria-hidden="true" className="size-4" />
                {fmtDate(next.meetsAt, true)}
                {next.location ? ` · ${next.location}` : ""}
              </p>
              <p className="text-sm text-foreground">
                {tx("Stage:")}{" "}
                <strong>
                  {tl(
                    STAGES.find((s) => s.id === stageFromCounts(next.status, next.counts))?.label ??
                      "",
                  )}
                </strong>{" "}
                ·{" "}
                {next.counts.items === 1
                  ? tx("{n} item", { n: next.counts.items })
                  : tx("{n} items", { n: next.counts.items })}
              </p>
              <Button asChild className="w-full">
                <Link to="/manage/committee/meetings/$meetingId" params={{ meetingId: next.id }}>
                  {tx("Open meeting")} <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>
                {tx("No meeting is planned. Based on the")}{" "}
                {tx("{v} cadence, the next one is suggested for", {
                  v: data.cadence === "quarterly" ? "quarterly" : tx("half-yearly"),
                })}{" "}
                <strong className="text-foreground">{fmtDate(suggested.toISOString())}</strong>.
              </p>
              <Button asChild className="w-full">
                <Link to="/manage/committee/meetings">{tx("Plan a meeting")}</Link>
              </Button>
            </div>
          )}
        </Panel>
      </div>

      {open.length > 0 && (
        <Panel id="cm-progress" title={tx("Meetings in progress")}>
          <ul className="space-y-4">
            {open.map((m) => (
              <li key={m.id} className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to="/manage/committee/meetings/$meetingId"
                    params={{ meetingId: m.id }}
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    {tl(m.title)}
                  </Link>
                  <span className="text-xs text-muted-foreground">{fmtDate(m.meetsAt)}</span>
                  {m.counts.undecided > 0 && m.status !== "draft" && (
                    <StatusBadge tone="warning">
                      {tx("{n} undecided", { n: m.counts.undecided })}
                    </StatusBadge>
                  )}
                </div>
                <Stepper current={stageFromCounts(m.status, m.counts)} />
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <CommitteeKpis />
      <CommitteeSummary />
    </div>
  );
}
