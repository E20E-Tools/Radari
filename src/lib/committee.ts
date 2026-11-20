/** Governance committee: types and pure helpers shared by server functions, UI and the minutes PDF. */
import type { CommitteeRules, VoteResult } from "./committee-rules";
export type Cadence = "quarterly" | "semiannual";
/** draft = Agenda, review = Review, held = in session (vote/decide), finalized = minutes locked. */
export type MeetingStatus = "draft" | "review" | "held" | "finalized";
export type AttendanceStatus = "invited" | "present" | "absent" | "apologised";
/** Chair and members vote; observers and the secretary never vote or count toward quorum. */
export type MemberRole = "chair" | "member" | "observer" | "secretary";
/** Radar effect stored on each decided item (read by apply, minutes and the technology page). */
export type Decision = "add" | "remove" | "move" | "no_change" | "defer";
export type Proposal = "add" | "move" | "remove" | "keep";
export type Outcome = "approved" | "rejected" | "deferred" | "changes_requested";
export type VoteChoice = "for" | "against" | "abstain";
export type ActionStatus = "open" | "in_progress" | "done";
export type SourceKind = "radar" | "request" | "ai" | "new";

export interface CommitteeMember {
  id: string;
  fullName: string;
  jobTitle: string;
  email: string;
  active: boolean;
  role: MemberRole;
  /** Sample member for owner testing: never emailed or notified. */
  isSample: boolean;
  /** Linked user account (votes and declares conflicts from it); never set on sample members. */
  userId: string | null;
}
export interface CommitteeMeeting {
  id: string;
  title: string;
  meetsAt: string;
  location: string;
  periodLabel: string;
  status: MeetingStatus;
  summary: string;
  finalizedAt: string | null;
}
export interface Attendance {
  memberId: string;
  status: AttendanceStatus;
}
export interface ItemLink {
  title: string;
  url: string;
}
export interface AgendaItem {
  id: string;
  sort: number;
  sourceKind: SourceKind;
  sourceRef: string | null;
  itemId: string | null;
  title: string;
  snapshot: Record<string, string | number | boolean | null>;
  proposal: Proposal | null;
  proposalQuadrant: string | null;
  proposalRing: string | null;
  proposalNote: string;
  outcome: Outcome | null;
  decision: Decision | null;
  targetQuadrant: string | null;
  fromRing: string | null;
  toRing: string | null;
  rationale: string;
  voteNote: string;
  /** Vote result recorded with the decision (null for decisions made before batch G). */
  voteResult: VoteResult | null;
  /** Reason given when the outcome departs from the vote result. */
  overrideReason: string | null;
  decidedAt: string | null;
  appliedAt: string | null;
  appliedChangeEventId: number | null;
  links: ItemLink[];
}
export interface ActionItem {
  id: string;
  description: string;
  ownerMemberId: string | null;
  ownerName: string;
  dueDate: string | null;
  status: ActionStatus;
  agendaItemId: string | null;
}
/** self = cast by the linked member from their own account; proxy = recorded by the secretary/manager. */
export type VoteCastBy = "self" | "proxy";
export interface Vote {
  agendaItemId: string;
  memberId: string;
  vote: VoteChoice;
  castBy: VoteCastBy;
}
/** Declared conflict of interest, or the automatic recusal of the member who requested the item. */
export type RecusalKind = "declared" | "requester";
export interface Recusal {
  agendaItemId: string;
  memberId: string;
  kind: RecusalKind;
  reason: string;
  declaredAt: string | null;
}
/** Open vote by circulation on an agenda item (outside a held meeting). */
export interface CirculationState {
  id: string;
  openedAt: string;
  deadline: string;
  eligible: number;
  cast: number;
  required: number;
  met: boolean;
  linked: number;
  linkedVoted: number;
  allVoted: boolean;
  deadlinePassed: boolean;
}
/** Open follow-up from an earlier meeting, shown as "Matters arising" on the next meeting. */
export interface MatterArising extends ActionItem {
  meetingId: string;
  meetingTitle: string;
  meetsAt: string;
}
export interface MeetingDetail {
  meeting: CommitteeMeeting;
  attendance: Attendance[];
  agenda: AgendaItem[];
  actions: ActionItem[];
  members: CommitteeMember[];
  votes: Vote[];
  recusals: Recusal[];
  /** Open circulations by agenda item id. */
  circulations: Record<string, CirculationState>;
  mattersArising: MatterArising[];
  /** Committee-wide required quorum (same as rules.required). */
  quorum: number;
  rules: CommitteeRules;
  commentCounts: Record<string, number>;
  /** Editable bilingual minutes draft (null until first saved, or before batch G part 3 is installed). */
  minutes: MinutesDraft | null;
}
/** Minutes text the committee edits while in session; locked once the meeting is finalized. */
export interface MinutesDraft {
  en: string;
  updatedAt: string | null;
}
export const MINUTES_MAX = 20000;

/** Earlier finalized committee decision on the same technology, shown in the pre-read pack. */
export interface PackPrevious {
  meetingTitle: string;
  decidedOn: string;
  outcome: Outcome | null;
  decision: Decision | null;
  fromRing: string | null;
  toRing: string | null;
  rationale: string;
}
export interface PackItem {
  id: string;
  sort: number;
  title: string;
  sourceKind: SourceKind;
  itemId: string | null;
  proposal: Proposal | null;
  proposalQuadrant: string | null;
  proposalRing: string | null;
  proposalNote: string;
  currentRing: string | null;
  currentQuadrant: string | null;
  assessment: { score: number | null; summary: string; updatedAt: string | null } | null;
  links: ItemLink[];
  /** Request attachments as short-lived signed download links (created after the pack RPC authorized the caller). */
  files: { name: string; url: string }[];
  previous: PackPrevious[];
}
/** Pre-read pack: agenda, proposals, current ring, assessment, links and earlier decisions — no votes or people. */
export interface MeetingPack {
  meeting: Pick<
    CommitteeMeeting,
    "id" | "title" | "meetsAt" | "location" | "periodLabel" | "status"
  >;
  manager: boolean;
  minutesPerItem: number;
  items: PackItem[];
}

export const DECISION_LABELS: Record<Decision, string> = {
  add: "Add",
  remove: "Remove",
  move: "Move",
  no_change: "No change",
  defer: "Defer",
};
export const OUTCOME_LABELS: Record<Outcome, string> = {
  approved: "Approved",
  rejected: "Rejected",
  deferred: "Deferred",
  changes_requested: "Changes requested",
};
export const PROPOSAL_LABELS: Record<Proposal, string> = {
  add: "Add to the radar",
  move: "Move to another ring",
  remove: "Remove from the radar",
  keep: "Keep as it is",
};
export const ROLE_LABELS: Record<MemberRole, string> = {
  chair: "Chair",
  member: "Member",
  observer: "Observer",
  secretary: "Secretary",
};
export const ROLE_RIGHTS: Record<MemberRole, string> = {
  chair: "Leads the session, votes, and confirms each decision and the final minutes.",
  member: "Reviews items, takes part in the discussion and votes.",
  observer: "Attends and follows the discussion, but does not vote or count toward quorum.",
  secretary: "Prepares the agenda and records attendance, votes and minutes. Does not vote.",
};
export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  done: "Done",
};
export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  invited: "Invited",
  present: "Present",
  absent: "Absent",
  apologised: "Apologised",
};
export const CADENCE_MONTHS: Record<Cadence, number> = { quarterly: 3, semiannual: 6 };
export const EMAIL_SECRETS = ["RESEND_API_KEY", "COMMITTEE_FROM_EMAIL"] as const;
export const RING_IDS = ["adopt", "trial", "assess", "hold"] as const;
export const ringName = (r: string | null | undefined) =>
  r ? r.charAt(0).toUpperCase() + r.slice(1) : "";

/** Adds calendar months in UTC, clamping to the last day of the target month. */
export function addMonthsUtc(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(y, m, Math.min(date.getUTCDate(), last), date.getUTCHours(), date.getUTCMinutes()),
  );
}

/**
 * Next suggested meeting: cadence months after the most recent held/finalized meeting;
 * with none held, today. A suggestion already in the past rolls forward to today.
 */
export function nextMeetingDate(
  cadence: Cadence,
  meetings: Pick<CommitteeMeeting, "meetsAt" | "status">[],
  now: Date = new Date(),
): Date {
  const held = meetings
    .filter((m) => m.status === "held" || m.status === "finalized")
    .map((m) => new Date(m.meetsAt))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => b.getTime() - a.getTime());
  if (!held[0]) return now;
  const next = addMonthsUtc(held[0], CADENCE_MONTHS[cadence]);
  return next.getTime() < now.getTime() ? now : next;
}

/** Period label for a date, e.g. "2026 Q4" or "2026 H2". */
export function periodLabel(cadence: Cadence, d: Date): string {
  const m = d.getUTCMonth();
  return cadence === "quarterly"
    ? `${d.getUTCFullYear()} Q${Math.floor(m / 3) + 1}`
    : `${d.getUTCFullYear()} H${m < 6 ? 1 : 2}`;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Blank or reserved *.invalid addresses (sample members) are never minutes recipients. */
const deliverable = (e: string) => {
  const d = e.toLowerCase().split("@").pop() ?? "";
  return EMAIL.test(e) && d !== "invalid" && !d.endsWith(".invalid");
};
export interface RecipientRow {
  email: string;
  fullName: string;
  active: boolean;
  isSample?: boolean;
}
/** MoM recipients: active members on this meeting's attendance list only, deduplicated, plus optional sender. */
export function selectRecipients(
  rows: RecipientRow[],
  sender?: string | null,
): { email: string; name: string }[] {
  const out = new Map<string, { email: string; name: string }>();
  for (const r of rows) {
    const e = r.email.trim();
    if (!r.active || r.isSample || !deliverable(e)) continue;
    if (!out.has(e.toLowerCase())) out.set(e.toLowerCase(), { email: e, name: r.fullName });
  }
  const s = sender?.trim();
  if (s && deliverable(s) && !out.has(s.toLowerCase()))
    out.set(s.toLowerCase(), { email: s, name: "" });
  return [...out.values()];
}

/** Human description of what a decided item does to the radar. */
export function radarEffectText(
  a: Pick<AgendaItem, "decision" | "fromRing" | "toRing" | "targetQuadrant">,
): string {
  switch (a.decision) {
    case "move":
      return `${ringName(a.fromRing)} → ${ringName(a.toRing)}`;
    case "add":
      return `→ ${ringName(a.toRing)}${a.targetQuadrant ? ` (${a.targetQuadrant})` : ""}`;
    case "remove":
      return `${ringName(a.fromRing)} →`;
    default:
      return "—";
  }
}
/** Whether a decided item changes the radar (and so needs an explicit apply). */
export const changesRadar = (a: Pick<AgendaItem, "decision">) =>
  a.decision === "add" || a.decision === "move" || a.decision === "remove";

export interface MomDocument {
  siteName: string;
  draft: boolean;
  title: string;
  date: string;
  location: string;
  period: string;
  present: string[];
  absent: string[];
  agenda: string[];
  decisions: {
    technology: string;
    decision: string;
    rings: string;
    rationale: string;
    applied: string;
  }[];
  actions: { action: string; owner: string; due: string; status: string }[];
  summary: string;
}

/** Turns meeting data into the MoM document model used by the PDF renderer. */
export function buildMomDocument(d: MeetingDetail, siteName: string): MomDocument {
  const byId = new Map(d.members.map((m) => [m.id, m]));
  const label = (id: string) => {
    const m = byId.get(id);
    if (!m) return "Unknown member";
    const extras = [m.jobTitle, m.role === "member" ? "" : ROLE_LABELS[m.role]].filter(Boolean);
    return extras.length ? `${m.fullName} (${extras.join(", ")})` : m.fullName;
  };
  const present = d.attendance.filter((a) => a.status === "present").map((a) => label(a.memberId));
  const absent = d.attendance
    .filter((a) => a.status !== "present")
    .map((a) => `${label(a.memberId)}${a.status === "apologised" ? " — apologised" : ""}`);
  const agenda = [...d.agenda].sort((a, b) => a.sort - b.sort);
  const dt = new Date(d.meeting.meetsAt);
  return {
    siteName,
    draft: d.meeting.status !== "finalized",
    title: d.meeting.title,
    date: Number.isNaN(dt.getTime())
      ? d.meeting.meetsAt
      : dt.toISOString().slice(0, 16).replace("T", " ") + " UTC",
    location: d.meeting.location || "—",
    period: d.meeting.periodLabel || "—",
    present,
    absent,
    agenda: agenda.map((a, i) => `${i + 1}. ${a.title}`),
    decisions: agenda
      .filter((a) => a.decision)
      .map((a) => ({
        technology: a.title,
        decision: a.outcome
          ? `${OUTCOME_LABELS[a.outcome]}${changesRadar(a) ? ` — ${DECISION_LABELS[a.decision as Decision]}` : ""}`
          : DECISION_LABELS[a.decision as Decision],
        rings: radarEffectText(a),
        rationale:
          (a.voteNote ? `${a.rationale} (Vote: ${a.voteNote})` : a.rationale) +
          (a.overrideReason ? ` — Override of the vote result: ${a.overrideReason}` : "") +
          recusalText(
            (d.recusals ?? []).filter((r) => r.agendaItemId === a.id),
            (id) => byId.get(id)?.fullName ?? "Unknown member",
          ),
        applied: a.appliedAt ? "Yes" : changesRadar(a) ? "No" : "—",
      })),
    actions: d.actions.map((x) => ({
      action: x.description,
      owner: x.ownerMemberId
        ? (byId.get(x.ownerMemberId)?.fullName ?? x.ownerName)
        : x.ownerName || "—",
      due: x.dueDate ?? "—",
      status: ACTION_STATUS_LABELS[x.status],
    })),
    summary: d.meeting.summary.trim(),
  };
}

/** " — Recused: Name (reason); Name (requester)" for minutes and the register; empty when nobody recused. */
export function recusalText(rows: Recusal[], nameOf: (memberId: string) => string): string {
  if (!rows.length) return "";
  const parts = rows.map(
    (r) => `${nameOf(r.memberId)} (${r.kind === "requester" ? "requester" : r.reason})`,
  );
  return ` — Recused: ${parts.join("; ")}`;
}

/** Plain decisions list used as AI context for the summary draft (no emails or personal data). */
export function decisionsDigest(d: MeetingDetail): string {
  return buildMomDocument(d, "")
    .decisions.map((x) => `- ${x.technology}: ${x.decision} ${x.rings}. ${x.rationale}`)
    .join("\n")
    .slice(0, 6000);
}

/** Unfinished follow-up whose due date (YYYY-MM-DD) is before today (UTC). */
export function isActionOverdue(
  a: { status: ActionStatus; dueDate: string | null },
  now: Date = new Date(),
): boolean {
  return a.status !== "done" && !!a.dueDate && a.dueDate < now.toISOString().slice(0, 10);
}

/** Named arguments must match the database signature can_edit_items(_user_id uuid) (DB test checks). */
export const CAN_EDIT_ITEMS_RPC = {
  fn: "can_edit_items",
  args: (userId: string) => ({ _user_id: userId }),
} as const;

export function committeeErrorText(code: string): string {
  const map: Record<string, string> = {
    not_authorized: "You do not have access to the governance committee.",
    feature_disabled: "The governance committee is switched off.",
    not_found: "This record no longer exists. Refresh the page.",
    meeting_finalized: "These minutes are finalized and can no longer be changed.",
    rationale_required: "Give a reason of at least 3 characters for the decision.",
    rationale_too_long: "Keep the reason under 2,000 characters.",
    undecided_agenda_items: "Record a decision for every agenda item before finalizing.",
    agenda_empty: "Add at least one agenda item before moving to Review.",
    invalid_status_change: "This step can't be taken from the meeting's current stage.",
    meeting_not_in_session: "Votes and decisions are recorded only while the session is open.",
    meeting_not_held: "Open the session before applying decisions.",
    member_not_present: "Mark the member as present before recording their vote.",
    not_a_voting_member: "Observers, the secretary and inactive members don't vote.",
    invalid_vote: "Choose For, Against or Abstain.",
    invalid_decision: "Choose a valid outcome.",
    invalid_cadence: "Choose quarterly or semiannual meetings.",
    member_has_votes: "This member already voted on an open item; clear the vote first.",
    quorum_not_met: "Not enough voting members are present to reach quorum.",
    no_voting_members:
      "The committee has no active voting members. Add a chair and members before opening the session.",
    voting_members_below_quorum:
      "The committee has fewer active voting members than the quorum. Add members or lower the quorum before opening the session.",
    override_required:
      "This outcome differs from the vote result. Give an override reason of at least 10 characters.",
    override_too_long: "Keep the override reason under 2,000 characters.",
    member_recused: "This member is recused from this item and cannot vote on it.",
    invalid_majority_rule: "Choose a valid majority rule.",
    invalid_role: "Choose a valid role.",
    use_item_decision: "Record the decision on the agenda item page.",
    name_required: "Enter the member's name.",
    job_title_too_long: "Keep the job title under 120 characters.",
    proposal_required: "Set the proposal in Review before approving.",
    invalid_proposal: "The proposal is incomplete. Choose a quadrant and ring.",
    already_decided: "This item is already decided. Clear the decision first.",
    already_applied: "This decision was already applied to the radar.",
    already_on_radar: "This technology is already on the radar.",
    not_on_radar: "This technology is no longer on the radar.",
    invalid_quadrant: "Choose a valid quadrant.",
    invalid_ring: "Choose a ring different from the current one.",
    invalid_links: "Links need a title and an https:// address (up to 10).",
    invalid_order: "The agenda changed meanwhile. Refresh and try again.",
    invalid_agenda_item: "Pick an agenda item from this meeting.",
    comment_length: "Write a comment between 1 and 2,000 characters.",
    stale_revision: "The technology changed since it was loaded. Refresh and try again.",
    ring_changed_since_decision: "The technology's ring changed since the decision was recorded.",
    only_draft_meetings_can_be_deleted: "Only meetings still at the Agenda stage can be deleted.",
    title_and_date_required: "Give the meeting a title and a date.",
    rate_limited: "Too many sends. Try again later.",
    meeting_not_finalized: "Only finalized minutes can be emailed. Finalize the meeting first.",
    invalid_email: "Enter a valid email address.",
    email_in_use: "Another member already uses this email.",
    invalid_quorum: "A fixed quorum must be a whole number from 1 to 50.",
    nothing_to_apply: "This decision doesn't change the radar.",
    recusal_reason_length: "Give a reason for the conflict of interest (3 to 500 characters).",
    requester_recusal:
      "This member requested the item, so they are recused automatically. This can't be withdrawn.",
    not_linked_member:
      "Your account isn't linked to a committee member. Ask an administrator to link it.",
    voting_closed: "Voting on this item is closed.",
    self_vote_locked: "This member cast their own vote, so it can't be changed on their behalf.",
    invalid_deadline: "Choose a deadline from 1 to 14 days.",
    circulation_meeting_stage:
      "A vote by circulation can only be opened while the meeting is at the Agenda or Review stage.",
    circulation_open:
      "A vote by circulation is open on this meeting's items. Close or cancel it before opening the session.",
    item_has_votes: "This item already has votes. Clear them before opening a vote by circulation.",
    circulation_still_open:
      "The circulation is still open. Record the outcome after the deadline or once every linked member has voted.",
    sample_cannot_link: "Sample members can't be linked to user accounts.",
    invalid_user: "Choose an active user account.",
    user_already_linked: "This account is already linked to another committee member.",
    item_below_quorum:
      "After recusals, too few voting members remain on this item to reach quorum.",
    no_linked_voters:
      "No voting member on this item is linked to a user account, so nobody could vote by circulation. Link members first.",
    email_held:
      "Committee email is on hold until the owner releases live notifications. Nothing was sent.",
    minutes_session_only: "The minutes draft can be edited only while the session is open.",
    minutes_too_long: "Keep each language of the minutes under 20,000 characters.",
    invalid_pack_days: "Choose from 0 to 30 days before the meeting.",
    invalid_minutes_per_item: "Choose from 1 to 120 minutes per item.",
  };
  return map[code] ?? code;
}
