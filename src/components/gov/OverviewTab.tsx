import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, CalendarDays } from "lucide-react";
import type { GovBoard } from "@/lib/gov.functions";
import {
  actionState,
  daysUntil,
  decisionProgress,
  dueState,
  isOpenItem,
  latestDecisionByItem,
  MEETING_STEPS,
  requirementsProgress,
  stepIndex,
} from "@/lib/gov";
import { Card, Empty, Pill, Progress, Stat, fmt, todayIso, useNames } from "./ui";

type Attention = {
  label: string;
  key: string;
  text: string;
  tab: string;
  item?: string;
  meeting?: string;
  tone: "bad" | "warn";
};

/** What needs attention now, the journey at a glance, and the next meeting. */
export function OverviewTab({ board }: { board: GovBoard }) {
  const names = useNames(board);
  const today = todayIso();
  const now = new Date();
  const open = board.items.filter(isOpenItem);
  const late = open.filter((i) => dueState(i, now) === "late");
  const liveActions = board.actions.filter((a) => a.status !== "cancelled");
  const overdue = liveActions.filter((a) => actionState(a, today) === "late");
  const latest = latestDecisionByItem(board.decisions);
  const approvals = [...latest.values()].filter(
    (d) => d.outcome === "approved" || d.outcome === "approved_with_conditions",
  );
  const unapplied = approvals.filter((d) => !d.applied_at);
  const reviewsDue = approvals.filter(
    (d) => d.review_on && d.review_on <= today && !d.impact_status,
  );
  const expiring = [
    ...approvals
      .filter((d) => d.outcome === "approved_with_conditions" && d.condition_expires)
      .filter((d) => daysUntil(d.condition_expires as string, now) <= 30)
      .map((d) => ({
        when: d.condition_expires as string,
        text: `Conditions end for ${itemTitle(board, d.item_id)}`,
      })),
    ...board.exceptions
      .filter((e) => e.status === "active" && daysUntil(e.expires_on, now) <= 30)
      .map((e) => ({ when: e.expires_on, text: `Exception “${e.title}” expires` })),
  ];
  const nextMeeting = board.meetings
    .filter((m) => m.stage !== "closed")
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0];
  const ready = open.filter(
    (i) => i.status === "in_review" && requirementsProgress(i.requirements).complete,
  );
  const execution = decisionProgress(liveActions);
  const myOpenVotes = board.items.filter((i) => i.status === "in_circulation");

  const attention: Attention[] = [
    ...late.map((i) => ({
      key: `late-${i.id}`,
      text: `GOV-${i.ref} “${i.title}” is ${-daysUntil(i.due_at, now)} days past its decision deadline`,
      tab: "pipeline",
      item: i.id,
      label: "Past deadline",
      tone: "bad" as const,
    })),
    ...overdue.slice(0, 10).map((a) => ({
      key: `act-${a.id}`,
      text: `Action “${a.title}” (${names.member(a.owner_member)}) was due ${fmt(a.due_on)}`,
      tab: "execution",
      label: "Overdue action",
      tone: "bad" as const,
    })),
    ...unapplied.map((d) => ({
      key: `apply-${d.id}`,
      text: `Approved but not yet applied: ${itemTitle(board, d.item_id)}`,
      tab: "decisions",
      label: "Not applied",
      tone: "warn" as const,
    })),
    ...reviewsDue.map((d) => ({
      key: `rev-${d.id}`,
      text: `Impact review due: did “${itemTitle(board, d.item_id)}” achieve its aim?`,
      tab: "decisions",
      label: "Review due",
      tone: "warn" as const,
    })),
    ...expiring.map((e, i) => ({
      key: `exp-${i}`,
      text: `${e.text} on ${fmt(e.when)}`,
      tab: "decisions",
      label: "Expiring",
      tone: "warn" as const,
    })),
  ];

  const journey = [
    {
      label: "Request",
      count: board.items.filter((i) => i.status === "submitted").length,
      tab: "pipeline",
    },
    {
      label: "Prepare",
      count: board.items.filter((i) => i.status === "in_review").length,
      tab: "pipeline",
    },
    {
      label: "Meeting",
      count: board.items.filter((i) => i.status === "scheduled" || i.status === "in_circulation")
        .length,
      tab: "meetings",
    },
    { label: "Decision", count: board.decisions.length, tab: "decisions" },
    {
      label: "Execution",
      count: liveActions.filter((a) => a.status !== "done").length,
      tab: "execution",
    },
    { label: "Measure", count: board.targets.length, tab: "targets" },
  ];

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
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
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

const itemTitle = (board: GovBoard, id: string) => {
  const i = board.items.find((x) => x.id === id);
  return i ? `GOV-${i.ref} ${i.title}` : "an item";
};
