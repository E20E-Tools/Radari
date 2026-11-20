/**
 * Governance committee workflow rules (pure): the visible stage of a meeting, the single next step,
 * the "Needs your action" list and decision-register filtering. Display only — every step is
 * re-checked by the server functions and database.
 */
import {
  changesRadar,
  isActionOverdue,
  type ActionStatus,
  type AgendaItem,
  type CommitteeMeeting,
  type Decision,
  type MeetingStatus,
  type MemberRole,
  type Outcome,
  type Vote,
} from "./committee";

export type StageId = "agenda" | "review" | "decide" | "finalize" | "apply" | "followup";
export interface StageDef {
  id: StageId;
  label: string;
  owner: string;
  need: string;
}
export const STAGES: StageDef[] = [
  {
    id: "agenda",
    label: "Agenda",
    owner: "Committee secretary",
    need: "Add the technologies and requests to discuss, invite members and set the order.",
  },
  {
    id: "review",
    label: "Review",
    owner: "Chair and members",
    need: "Read each item, set the proposal and discuss before the session.",
  },
  {
    id: "decide",
    label: "Vote & decide",
    owner: "Chair",
    need: "Mark attendance, record votes and a reasoned decision for every item.",
  },
  {
    id: "finalize",
    label: "Finalize",
    owner: "Chair",
    need: "Check the summary and lock the minutes. Nothing can be edited afterwards.",
  },
  {
    id: "apply",
    label: "Apply to radar",
    owner: "Radar editor",
    need: "Apply each approved radar change. Every change is recorded in the radar history.",
  },
  {
    id: "followup",
    label: "Follow-up",
    owner: "Follow-up owners",
    need: "Track follow-ups to completion.",
  },
];
export const stageIndex = (id: StageId) => STAGES.findIndex((s) => s.id === id);

type ItemState = Pick<AgendaItem, "outcome" | "decision" | "appliedAt" | "proposal">;

/** Items approved with a radar change that have not been applied yet. */
export const pendingApply = <T extends ItemState>(agenda: T[]) =>
  agenda.filter((a) => a.outcome === "approved" && changesRadar(a) && !a.appliedAt);

export function currentStage(status: MeetingStatus, agenda: ItemState[]): StageId {
  if (status === "draft") return "agenda";
  if (status === "review") return "review";
  if (status === "held") return agenda.some((a) => !a.outcome) ? "decide" : "finalize";
  return pendingApply(agenda).length ? "apply" : "followup";
}

export type PrimaryStep =
  | { kind: "add_item"; label: string }
  | { kind: "to_review"; label: string }
  | { kind: "open_session"; label: string; warning?: string }
  | { kind: "decide_item"; label: string; itemId: string }
  | { kind: "finalize"; label: string }
  | { kind: "apply_item"; label: string; itemId: string }
  | { kind: "followups"; label: string };

/** The one primary button for the meeting's current stage. */
export function primaryStep(
  status: MeetingStatus,
  agenda: (ItemState & { id: string; sort: number })[],
): PrimaryStep {
  const ordered = [...agenda].sort((a, b) => a.sort - b.sort);
  const stage = currentStage(status, ordered);
  switch (stage) {
    case "agenda":
      return ordered.length
        ? { kind: "to_review", label: "Send agenda to review" }
        : { kind: "add_item", label: "Add the first agenda item" };
    case "review": {
      const missing = ordered.filter((a) => !a.proposal).length;
      return {
        kind: "open_session",
        label: "Open the session",
        ...(missing
          ? {
              warning: `${missing} item${missing === 1 ? " has" : "s have"} no proposal yet; they can only be rejected, deferred or sent back.`,
            }
          : {}),
      };
    }
    case "decide": {
      const next = ordered.find((a) => !a.outcome)!;
      return { kind: "decide_item", label: "Decide the next item", itemId: next.id };
    }
    case "finalize":
      return { kind: "finalize", label: "Finalize the minutes" };
    case "apply": {
      const next = pendingApply(ordered)[0]!;
      return { kind: "apply_item", label: "Apply the next approved change", itemId: next.id };
    }
    default:
      return { kind: "followups", label: "Track follow-ups" };
  }
}

export interface Tally {
  for: number;
  against: number;
  abstain: number;
  total: number;
}
export function tally(votes: Pick<Vote, "vote">[]): Tally {
  const t = { for: 0, against: 0, abstain: 0, total: votes.length };
  for (const v of votes) t[v.vote] += 1;
  return t;
}

/** Quorum display: present voting members against the required number (rules in committee-rules.ts). */
export function quorumState(presentVoters: number, quorum: number) {
  return { met: quorum > 0 && presentVoters >= quorum, present: presentVoters, quorum };
}

export interface MeetingCounts {
  items: number;
  undecided: number;
  noProposal: number;
  pendingApply: number;
}
export interface MeetingSummary extends CommitteeMeeting {
  counts: MeetingCounts;
}
export function meetingCounts(agenda: ItemState[]): MeetingCounts {
  return {
    items: agenda.length,
    undecided: agenda.filter((a) => !a.outcome).length,
    noProposal: agenda.filter((a) => !a.proposal && !a.outcome).length,
    pendingApply: pendingApply(agenda).length,
  };
}

/** Same stage rule as currentStage, from the per-meeting counts the overview loads. */
export function stageFromCounts(status: MeetingStatus, c: MeetingCounts): StageId {
  if (status === "draft") return "agenda";
  if (status === "review") return "review";
  if (status === "held") return c.undecided ? "decide" : "finalize";
  return c.pendingApply ? "apply" : "followup";
}

export type ViewerRole = MemberRole | "secretary";
export interface ActionNeed {
  key: string;
  tone: "urgent" | "normal";
  title: string;
  detail: string;
  meetingId?: string;
  itemId?: string;
  link: "meeting" | "actions" | "meetings";
}
export interface BoardActionLite {
  id: string;
  description: string;
  ownerMemberId: string | null;
  dueDate: string | null;
  status: ActionStatus;
  meetingId: string;
  meetingTitle: string;
}

type Translate = (text: string, vars?: Record<string, string | number>) => string;
/** English fallback: fills {placeholders}; the UI passes its translator (tl) instead. */
const fillEn: Translate = (text, vars) =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (vars && k in vars ? String(vars[k]) : m));

/**
 * "Needs your action" for the signed-in viewer. Committee role (matched by email) shapes the list:
 * chair → decisions and finalizing; members → reviewing; observers → information only;
 * secretary (admin/manager without a member record) → running every stage. Radar editors also apply.
 */
export function needsAction(input: {
  role: ViewerRole;
  memberId: string | null;
  canEdit: boolean;
  meetings: MeetingSummary[];
  actions: BoardActionLite[];
  now?: Date;
  /** Translator for the visible text; English when omitted. */
  tr?: Translate;
}): ActionNeed[] {
  const now = input.now ?? new Date();
  const t = input.tr ?? fillEn;
  const count = (
    n: number,
    one: string,
    many: string,
    vars: Record<string, string | number> = {},
  ) => t(n === 1 ? one : many, { n, ...vars });
  const out: ActionNeed[] = [];
  const runs = input.role === "secretary" || input.role === "chair";
  for (const m of input.meetings) {
    const c = m.counts;
    const soon = new Date(m.meetsAt).getTime() - now.getTime() < 14 * 86_400_000;
    if (m.status === "draft" && runs && (c.items === 0 || soon)) {
      out.push({
        key: `agenda-${m.id}`,
        tone: c.items === 0 && soon ? "urgent" : "normal",
        title: c.items
          ? t('Send "{title}" to review', { title: m.title })
          : t('Build the agenda for "{title}"', { title: m.title }),
        detail: c.items
          ? count(c.items, "{n} item on the agenda", "{n} items on the agenda")
          : t("No agenda items yet"),
        meetingId: m.id,
        link: "meeting",
      });
    }
    if (m.status === "review") {
      if (input.role !== "observer" && c.items) {
        out.push({
          key: `review-${m.id}`,
          tone: soon ? "urgent" : "normal",
          title: count(c.items, 'Review {n} item for "{title}"', 'Review {n} items for "{title}"', {
            title: m.title,
          }),
          detail: c.noProposal
            ? count(
                c.noProposal,
                "{n} item still needs a proposal",
                "{n} items still need a proposal",
              )
            : t("All items have a proposal"),
          meetingId: m.id,
          link: "meeting",
        });
      }
    }
    if (m.status === "held" && runs) {
      out.push(
        c.undecided
          ? {
              key: `decide-${m.id}`,
              tone: "urgent",
              title: count(
                c.undecided,
                'Record {n} decision in "{title}"',
                'Record {n} decisions in "{title}"',
                {
                  title: m.title,
                },
              ),
              detail: t("The session is open"),
              meetingId: m.id,
              link: "meeting",
            }
          : {
              key: `finalize-${m.id}`,
              tone: "urgent",
              title: t('Finalize the minutes of "{title}"', { title: m.title }),
              detail: t("Every item is decided"),
              meetingId: m.id,
              link: "meeting",
            },
      );
    }
    if (m.status === "finalized" && c.pendingApply && input.canEdit) {
      out.push({
        key: `apply-${m.id}`,
        tone: "normal",
        title: count(
          c.pendingApply,
          "Apply {n} approved change to the radar",
          "Apply {n} approved changes to the radar",
        ),
        detail: t('From "{title}"', { title: m.title }),
        meetingId: m.id,
        link: "meeting",
      });
    }
  }
  const mine = input.actions.filter(
    (a) => a.status !== "done" && input.memberId && a.ownerMemberId === input.memberId,
  );
  for (const a of mine) {
    const late = isActionOverdue(a, now);
    out.push({
      key: `action-${a.id}`,
      tone: late ? "urgent" : "normal",
      title: t("Your follow-up: {description}", { description: a.description }),
      detail: late
        ? t("Overdue since {date}", { date: a.dueDate ?? "" })
        : a.dueDate
          ? t("Due {date}", { date: a.dueDate })
          : t("No due date"),
      meetingId: a.meetingId,
      link: "actions",
    });
  }
  if (runs) {
    const lateOthers = input.actions.filter(
      (a) => isActionOverdue(a, now) && !(input.memberId && a.ownerMemberId === input.memberId),
    ).length;
    if (lateOthers)
      out.push({
        key: "overdue",
        tone: "urgent",
        title: count(lateOthers, "{n} follow-up overdue", "{n} follow-ups overdue"),
        detail: t("Chase the owners or update the status"),
        link: "actions",
      });
  }
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "urgent" ? -1 : 1));
}

export interface DecisionRecusal {
  name: string;
  kind: "declared" | "requester";
  reason: string;
}
export interface DecisionRow {
  id: string;
  meetingId: string;
  meetingTitle: string;
  meetsAt: string;
  meetingStatus: MeetingStatus;
  title: string;
  itemId: string | null;
  outcome: Outcome | null;
  decision: Decision | null;
  fromRing: string | null;
  toRing: string | null;
  targetQuadrant: string | null;
  rationale: string;
  voteNote: string;
  voteResult: AgendaItem["voteResult"];
  overrideReason: string | null;
  decidedAt: string | null;
  appliedAt: string | null;
  recusals: DecisionRecusal[];
}
export type ApplyState = "applied" | "pending" | "none";
export const applyState = (
  r: Pick<DecisionRow, "outcome" | "decision" | "appliedAt">,
): ApplyState =>
  r.appliedAt ? "applied" : r.outcome === "approved" && changesRadar(r) ? "pending" : "none";

export interface DecisionFilter {
  text: string;
  meetingId: string;
  outcome: Outcome | "";
  apply: ApplyState | "";
  from: string;
  to: string;
  /** Technology: radar item id, or the agenda title for items not (yet) on the radar. */
  technology: string;
}
export const EMPTY_DECISION_FILTER: DecisionFilter = {
  text: "",
  meetingId: "",
  outcome: "",
  apply: "",
  from: "",
  to: "",
  technology: "",
};
/** Technology filter key: the radar item id when known, otherwise the agenda title. */
export const decisionTechKey = (r: Pick<DecisionRow, "itemId" | "title">) =>
  r.itemId ? `item:${r.itemId}` : `title:${r.title.trim().toLowerCase()}`;
/** Filters the decision register; dates compare the decision day (YYYY-MM-DD, inclusive). */
export function filterDecisions(rows: DecisionRow[], f: DecisionFilter): DecisionRow[] {
  const q = f.text.trim().toLowerCase();
  return rows.filter((r) => {
    const day = (r.decidedAt ?? r.meetsAt).slice(0, 10);
    return (
      (!q || r.title.toLowerCase().includes(q) || r.rationale.toLowerCase().includes(q)) &&
      (!f.meetingId || r.meetingId === f.meetingId) &&
      (!f.outcome || r.outcome === f.outcome) &&
      (!f.apply || applyState(r) === f.apply) &&
      (!f.from || day >= f.from) &&
      (!f.to || day <= f.to) &&
      (!f.technology || decisionTechKey(r) === f.technology)
    );
  });
}
