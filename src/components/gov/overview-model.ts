import type { GovBoard } from "@/lib/gov.functions";
import {
  actionState,
  daysUntil,
  decisionProgress,
  dueState,
  isOpenItem,
  latestDecisionByItem,
  requirementsProgress,
} from "@/lib/gov";
import { type useNames } from "./ui-helpers";
import { fmt, todayIso } from "./ui-helpers";

export type Attention = {
  label: string;
  key: string;
  text: string;
  tab: string;
  item?: string;
  meeting?: string;
  tone: "bad" | "warn";
};

/** Everything the GovCom overview shows, computed once for every layout. */
export function overviewModel(board: GovBoard, names: ReturnType<typeof useNames>) {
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

  const agenda = nextMeeting
    ? board.items
        .filter((i) => i.meeting_id === nextMeeting.id)
        .sort((a, b) => a.agenda_order - b.agenda_order)
    : [];
  const notOnAgenda = open.filter((i) => !i.meeting_id);
  const recentDecisions = [...board.decisions]
    .sort((a, b) => b.decided_at.localeCompare(a.decided_at))
    .slice(0, 4);
  return {
    today,
    now,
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
    agenda,
    notOnAgenda,
    recentDecisions,
  };
}

export const itemTitle = (board: GovBoard, id: string) => {
  const i = board.items.find((x) => x.id === id);
  return i ? `GOV-${i.ref} ${i.title}` : "an item";
};
