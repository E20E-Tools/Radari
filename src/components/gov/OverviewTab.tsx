import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, CalendarDays } from "lucide-react";
import type { GovBoard } from "@/lib/gov.functions";
import { MEETING_STEPS, stepIndex } from "@/lib/gov";
import { Card, Empty, Pill, Progress, Stat } from "./ui";
import { fmt, useNames } from "./ui-helpers";
import { overviewModel } from "./overview-model";

/** What needs attention now, the journey at a glance, and the next meeting. */
export function OverviewTab({ board }: { board: GovBoard }) {
  const names = useNames(board);
  const {
    open,
    late,
    liveActions,
    overdue,
    unapplied,
    nextMeeting,
    ready,
    execution,
    myOpenVotes,
    attention,
    journey,
  } = overviewModel(board, names);

  return (
    <div className="space-y-6">
      <ol
        aria-label="Committee journey"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
      >
        {journey.map((j, i) => (
          <li key={j.label}>
            <Link
              to="/manage/committee"
              search={{ tab: j.tab as never }}
              className="flex h-full items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-sm transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary-ink">
                {i + 1}
              </span>
              <span>
                <span className="block text-sm font-medium">{j.label}</span>
                <span className="block font-display text-lg font-semibold tabular-nums leading-tight">
                  {j.count}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Waiting for a decision"
          value={open.length}
          hint={`${ready.length} ready to schedule`}
        />
        <Stat
          label="Past the deadline"
          value={late.length}
          tone={late.length ? "bad" : "good"}
          hint={`Deadline ${board.settings?.decision_sla_days ?? 14} days from submission`}
        />
        <Stat
          label="Execution"
          value={execution == null ? "—" : `${execution}%`}
          hint={`${overdue.length} overdue of ${liveActions.length} actions`}
          tone={overdue.length ? "warn" : "neutral"}
        />
        <Stat
          label="Decisions recorded"
          value={board.decisions.length}
          hint={`${unapplied.length} approvals not yet applied`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Needs attention">
            {attention.length ? (
              <ul className="divide-y divide-border">
                {attention.map((a) => (
                  <li key={a.key} className="flex flex-wrap items-start gap-2 py-2.5 text-sm">
                    <Pill tone={a.tone} icon={AlertTriangle} className="mt-0.5 w-32 justify-center">
                      {a.label}
                    </Pill>
                    <span className="min-w-0 flex-1">{a.text}</span>
                    <Link
                      to="/manage/committee"
                      search={{ tab: a.tab as never, ...(a.item ? { item: a.item } : {}) }}
                      className="shrink-0 text-xs underline"
                    >
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Nothing overdue">
                Deadlines, actions, reviews and expiries are all in order.
              </Empty>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Next meeting">
            {nextMeeting ? (
              <div className="space-y-2 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  <CalendarDays className="size-4" aria-hidden="true" /> {nextMeeting.title}
                </p>
                <p className="text-muted-foreground">
                  {fmt(nextMeeting.scheduled_at, true)}
                  {nextMeeting.location && ` · ${nextMeeting.location}`}
                </p>
                <p>
                  Step {stepIndex(nextMeeting.stage) + 1} of {MEETING_STEPS.length}:{" "}
                  {MEETING_STEPS[stepIndex(nextMeeting.stage)]?.label} ·{" "}
                  {board.items.filter((i) => i.meeting_id === nextMeeting.id).length} agenda items
                </p>
                <Progress
                  value={Math.round(
                    (stepIndex(nextMeeting.stage) / (MEETING_STEPS.length - 1)) * 100,
                  )}
                  label="Meeting progress"
                />
                <Link
                  to="/manage/committee"
                  search={{ tab: "meetings", meeting: nextMeeting.id }}
                  className="inline-flex items-center gap-1 text-sm underline"
                >
                  Open the meeting <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <Empty title="No meeting planned">Plan one from the Meetings screen.</Empty>
            )}
          </Card>
          {myOpenVotes.length > 0 && (
            <Card title="Voting by circulation">
              <ul className="space-y-1 text-sm">
                {myOpenVotes.map((i) => (
                  <li key={i.id}>
                    <Link
                      to="/manage/committee"
                      search={{ tab: "pipeline", item: i.id }}
                      className="underline"
                    >
                      GOV-{i.ref} {i.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
