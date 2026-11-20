/**
 * Generated minutes draft (pure): attendance, recusals, each item's proposal, tally, decision, override
 * and follow-ups, in English. The committee edits the text before finalizing; nothing here is
 * authoritative (the database keeps decisions, votes and recusals).
 */
import type {
  MeetingDetail,
  Outcome,
  Proposal,
  MemberRole,
  ActionStatus,
  AttendanceStatus,
} from "./committee";
import { voteResult, type VoteResult } from "./committee-rules";

export type MinutesLang = "en";

const L = {
  en: {
    title: "Minutes of meeting",
    date: "Date",
    location: "Location",
    period: "Period",
    attendance: "Attendance",
    present: "Present",
    absent: "Absent or apologised",
    apologised: "apologised",
    none: "None",
    agenda: "Agenda items and decisions",
    proposal: "Proposal",
    current: "current ring",
    recused: "Recused",
    requester: "requester",
    votes: (f: number, a: number, x: number) => `Votes: ${f} for, ${a} against, ${x} abstain`,
    decision: "Decision",
    notDecided: "Not decided yet",
    reason: "Reason",
    override: "Override of the vote result",
    followUps: "Follow-ups",
    owner: "Owner",
    due: "Due",
    summary: "Summary",
    draft: "Draft — to be confirmed by the committee before the minutes are finalized.",
  },
} as const;

const RING: Record<MinutesLang, Record<string, string>> = {
  en: { adopt: "Adopt", trial: "Trial", assess: "Assess", hold: "Hold" },
};
const OUTCOME: Record<MinutesLang, Record<Outcome, string>> = {
  en: {
    approved: "Approved",
    rejected: "Rejected",
    deferred: "Deferred",
    changes_requested: "Changes requested",
  },
};
const PROPOSAL: Record<MinutesLang, Record<Proposal, string>> = {
  en: {
    add: "Add to the radar",
    move: "Move to another ring",
    remove: "Remove from the radar",
    keep: "Keep as it is",
  },
};
const ROLE: Record<MinutesLang, Record<MemberRole, string>> = {
  en: { chair: "Chair", member: "Member", observer: "Observer", secretary: "Secretary" },
};
const RESULT: Record<MinutesLang, Record<VoteResult, string>> = {
  en: {
    passed: "Vote passed",
    not_passed: "Vote did not pass",
    no_votes: "No for or against votes",
  },
};
const ACTION: Record<MinutesLang, Record<ActionStatus, string>> = {
  en: { open: "Open", in_progress: "In progress", done: "Done" },
};

const ring = (lang: MinutesLang, r: string | null | undefined) => (r ? (RING[lang][r] ?? r) : "—");
const arrow = (_lang: MinutesLang) => "→";

/** Meeting date and time in Riyadh. */
export function minutesDate(iso: string, lang: MinutesLang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function generateMinutesDraft(d: MeetingDetail, lang: MinutesLang): string {
  const t = L[lang];
  const sep = ", ";
  const byId = new Map(d.members.map((m) => [m.id, m]));
  const who = (id: string) => {
    const m = byId.get(id);
    if (!m) return "—";
    return m.role === "member" ? m.fullName : `${m.fullName} (${ROLE[lang][m.role]})`;
  };
  const att = (s: AttendanceStatus) => d.attendance.filter((a) => a.status === s);
  const present = att("present").map((a) => who(a.memberId));
  const away = d.attendance
    .filter((a) => a.status !== "present")
    .map((a) => `${who(a.memberId)}${a.status === "apologised" ? ` — ${t.apologised}` : ""}`);
  const out: string[] = [
    `${t.title} — ${d.meeting.title}`,
    `${t.date}: ${minutesDate(d.meeting.meetsAt, lang)} (Riyadh)`,
  ];
  if (d.meeting.location) out.push(`${t.location}: ${d.meeting.location}`);
  if (d.meeting.periodLabel) out.push(`${t.period}: ${d.meeting.periodLabel}`);
  out.push(
    "",
    t.attendance,
    `${t.present}: ${present.join(sep) || t.none}`,
    `${t.absent}: ${away.join(sep) || t.none}`,
    "",
    t.agenda,
  );
  const roleOf = new Map(d.members.map((m) => [m.id, m.role]));
  [...d.agenda]
    .sort((a, b) => a.sort - b.sort)
    .forEach((a, i) => {
      out.push(`${i + 1}. ${a.title}`);
      const current = a.snapshot["ring"] as string | undefined;
      if (a.proposal) {
        const target =
          a.proposal === "move" || a.proposal === "add"
            ? ` ${arrow(lang)} ${ring(lang, a.proposalRing)}`
            : "";
        out.push(
          `   ${t.proposal}: ${PROPOSAL[lang][a.proposal]}${target}` +
            (current ? ` (${t.current}: ${ring(lang, current)})` : "") +
            (a.proposalNote.trim() ? ` — ${a.proposalNote.trim()}` : ""),
        );
      }
      const rec = d.recusals.filter((r) => r.agendaItemId === a.id);
      if (rec.length)
        out.push(
          `   ${t.recused}: ${rec
            .map(
              (r) =>
                `${byId.get(r.memberId)?.fullName ?? "—"} (${r.kind === "requester" ? t.requester : r.reason})`,
            )
            .join(sep)}`,
        );
      const recused = new Set(rec.map((r) => r.memberId));
      const votes = d.votes.filter((v) => v.agendaItemId === a.id && !recused.has(v.memberId));
      if (votes.length) {
        const vr = voteResult(
          votes.map((v) => ({ vote: v.vote, role: roleOf.get(v.memberId) ?? "member" })),
          d.rules.majorityRule,
        );
        out.push(
          `   ${t.votes(vr.for, vr.against, vr.abstain)} — ${RESULT[lang][a.voteResult ?? vr.result]}`,
        );
      }
      if (a.outcome) {
        const change =
          a.decision === "move"
            ? ` — ${ring(lang, a.fromRing)} ${arrow(lang)} ${ring(lang, a.toRing)}`
            : a.decision === "add"
              ? ` — ${arrow(lang)} ${ring(lang, a.toRing)}`
              : a.decision === "remove"
                ? ` — ${ring(lang, a.fromRing)} ${arrow(lang)}`
                : "";
        out.push(`   ${t.decision}: ${OUTCOME[lang][a.outcome]}${change}`);
        if (a.rationale.trim()) out.push(`   ${t.reason}: ${a.rationale.trim()}`);
        if (a.overrideReason?.trim()) out.push(`   ${t.override}: ${a.overrideReason.trim()}`);
      } else out.push(`   ${t.decision}: ${t.notDecided}`);
    });
  out.push("", t.followUps);
  if (d.actions.length)
    for (const x of d.actions) {
      const owner = x.ownerMemberId
        ? (byId.get(x.ownerMemberId)?.fullName ?? x.ownerName)
        : x.ownerName;
      out.push(
        `- ${x.description} — ${t.owner}: ${owner || "—"} — ${t.due}: ${x.dueDate ?? "—"} — ${ACTION[lang][x.status]}`,
      );
    }
  else out.push(t.none);
  if (d.meeting.summary.trim()) out.push("", t.summary, d.meeting.summary.trim());
  out.push("", t.draft);
  return out.join("\n");
}
