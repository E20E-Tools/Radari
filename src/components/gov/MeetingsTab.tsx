import { AttendanceFaces, MeetingTrack } from "./PartViews";
import { useGovcomParts } from "./use-govcom-parts";
import { CommitteeCalendar } from "./CommitteeCalendar";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { applyFormat, type MinutesFormat } from "@/lib/minutes-format";

const MinutesMarkdown = lazy(() => import("./MinutesMarkdown"));

const FORMAT_BUTTONS: { kind: MinutesFormat; label: string; text: string }[] = [
  { kind: "heading", label: "Heading", text: "H" },
  { kind: "bold", label: "Bold", text: "B" },
  { kind: "italic", label: "Italic", text: "I" },
  { kind: "bullets", label: "Bulleted list", text: "• List" },
  { kind: "numbers", label: "Numbered list", text: "1. List" },
  { kind: "quote", label: "Quote", text: "“ Quote" },
  { kind: "link", label: "Link", text: "Link" },
];
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarPlus,
  Check,
  Printer,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getGovMeeting,
  govAiMeetingPrep,
  govAiMinutesDraft,
  type GovBoard,
} from "@/lib/gov.functions";
import {
  MEETING_STEPS,
  allowedOutcomes,
  requirementsProgress,
  stepIndex,
  tallyText,
  type GovItem,
  type GovMeeting,
  voteResultsText,
} from "@/lib/gov";
import { DecisionForm } from "./DecisionForm";
import { decisionPayload } from "./decision-payload";
import { useGovMutate } from "./query";
import {
  Card,
  Confirm,
  Empty,
  Field,
  LoadError,
  OutcomeBadge,
  Pill,
  Segmented,
  type Tone,
} from "./ui";
import { fieldClass, fmt, useNames } from "./ui-helpers";

const STAGE_TONE: Record<GovMeeting["stage"], Tone> = {
  planned: "neutral",
  prepared: "info",
  in_session: "warn",
  minutes: "info",
  closed: "good",
};
const ATTENDANCE = [
  { value: "present" as const, label: "Present", tone: "good" as const },
  { value: "absent" as const, label: "Absent", tone: "bad" as const },
  { value: "excused" as const, label: "Excused", tone: "warn" as const },
];
const VOTES = [
  { value: "approve" as const, label: "Approve", tone: "good" as const },
  { value: "reject" as const, label: "Reject", tone: "bad" as const },
  { value: "abstain" as const, label: "Abstain", tone: "neutral" as const },
];

export function MeetingsTab({
  board,
  meetingId,
}: {
  board: GovBoard;
  meetingId: string | undefined;
}) {
  const meeting = meetingId ? board.meetings.find((m) => m.id === meetingId) : undefined;
  if (meeting) return <MeetingView board={board} meeting={meeting} />;
  return <MeetingList board={board} />;
}

function MeetingList({ board }: { board: GovBoard }) {
  const [planning, setPlanning] = useState(false);
  const upcoming = board.meetings
    .filter((m) => m.stage !== "closed")
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  const past = board.meetings.filter((m) => m.stage === "closed");
  const row = (m: GovMeeting) => {
    const count = board.items.filter((i) => i.meeting_id === m.id).length;
    const s = stepIndex(m.stage);
    return (
      <li key={m.id}>
        <Link
          to="/manage/committee"
          search={{ tab: "meetings", meeting: m.id }}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 hover:border-primary"
        >
          <span>
            <span className="block font-medium">{m.title}</span>
            <span className="block text-xs text-muted-foreground">
              {fmt(m.scheduled_at, true)}
              {m.location && ` · ${m.location}`} · {count} agenda items
            </span>
          </span>
          <Pill tone={STAGE_TONE[m.stage]}>
            Step {s + 1} of {MEETING_STEPS.length}: {MEETING_STEPS[s]?.label}
          </Pill>
        </Link>
      </li>
    );
  };
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        {board.access.canRun && (
          <Button onClick={() => setPlanning(true)}>
            <CalendarPlus className="size-4" aria-hidden="true" /> Plan a meeting
          </Button>
        )}
      </div>
      <CommitteeCalendar board={board} />
      <Card title="Upcoming and in progress">
        {upcoming.length ? (
          <ul className="space-y-2">{upcoming.map(row)}</ul>
        ) : (
          <Empty title="No meetings planned" />
        )}
      </Card>
      <Card title="Closed meetings">
        {past.length ? (
          <ul className="space-y-2">{past.map(row)}</ul>
        ) : (
          <Empty title="No closed meetings yet" />
        )}
      </Card>
      <MeetingDialog open={planning} onOpenChange={setPlanning} meeting={null} />
    </div>
  );
}

function MeetingDialog({
  open,
  onOpenChange,
  meeting,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  meeting: GovMeeting | null;
}) {
  const navigate = useNavigate();
  const { run, busy } = useGovMutate();
  const toLocal = (iso: string) => {
    const d = new Date(iso);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const [f, setF] = useState({ title: "", when: "", location: "" });
  useEffect(() => {
    if (open)
      setF(
        meeting
          ? {
              title: meeting.title,
              when: toLocal(meeting.scheduled_at),
              location: meeting.location,
            }
          : { title: "", when: "", location: "" },
      );
  }, [open, meeting]);
  const save = async () => {
    const id = await run(
      {
        op: "meeting_save",
        id: meeting?.id ?? null,
        p: {
          title: f.title.trim(),
          scheduled_at: new Date(f.when).toISOString(),
          location: f.location.trim(),
        },
      },
      meeting ? "Meeting updated" : "Meeting planned",
    );
    if (id !== false) {
      onOpenChange(false);
      if (id && !meeting)
        void navigate({ to: "/manage/committee", search: { tab: "meetings", meeting: id } });
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{meeting ? "Edit meeting" : "Plan a meeting"}</DialogTitle>
          <DialogDescription>Times are shown in your local time zone.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Title">
            <input
              className={fieldClass}
              maxLength={160}
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </Field>
          <Field label="Date and time">
            <input
              type="datetime-local"
              className={fieldClass}
              value={f.when}
              onChange={(e) => setF({ ...f, when: e.target.value })}
            />
          </Field>
          <Field label="Place or video link">
            <input
              className={fieldClass}
              maxLength={300}
              value={f.location}
              onChange={(e) => setF({ ...f, location: e.target.value })}
            />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy || !f.title.trim() || !f.when} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One meeting as five steps: plan → prepare → session → minutes → closed. */
function MeetingView({ board, meeting }: { board: GovBoard; meeting: GovMeeting }) {
  const navigate = useNavigate();
  const { run, busy } = useGovMutate();
  const [editing, setEditing] = useState(false);
  const acc = board.access;
  const agenda = useMemo(
    () =>
      board.items
        .filter((i) => i.meeting_id === meeting.id)
        .sort((a, b) => a.agenda_order - b.agenda_order),
    [board.items, meeting.id],
  );
  const load = useServerFn(getGovMeeting);
  const detail = useQuery({
    queryKey: ["gov-meeting", meeting.id, agenda.map((i) => i.id).join(",")],
    queryFn: () => load({ data: { id: meeting.id, items: agenda.map((i) => i.id) } }),
  });
  const step = stepIndex(meeting.stage);
  const parts = useGovcomParts();
  const current = MEETING_STEPS[step];
  const meetingDecisions = board.decisions.filter((d) => d.meeting_id === meeting.id);
  const voters = board.members.filter(
    (m) => m.active && (m.role === "chair" || m.role === "member"),
  );
  const present = (detail.data?.attendance ?? []).filter(
    (a) => a.status === "present" && voters.some((v) => v.id === a.member_id),
  ).length;
  const editable = meeting.stage === "planned" || meeting.stage === "prepared";
  const ready = board.items.filter(
    (i) => i.status === "in_review" && requirementsProgress(i.requirements).complete,
  );

  const move = (i: number, dir: -1 | 1) => {
    const ids = agenda.map((a) => a.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
    void run({ op: "agenda_order", meeting: meeting.id, ids });
  };

  return (
    <div className="space-y-4">
      <Link
        to="/manage/committee"
        search={{ tab: "meetings" }}
        className="inline-flex items-center gap-1 text-sm underline print:hidden"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All meetings
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">{meeting.title}</h2>
          <p className="text-sm text-muted-foreground">
            {fmt(meeting.scheduled_at, true)}
            {meeting.location && ` · ${meeting.location}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {editable && acc.canRun && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
          )}
          {editable && acc.manager && (
            <Confirm
              title="Delete this meeting?"
              body="The meeting is removed and its agenda items go back to review. This cannot be undone."
              confirmLabel="Delete meeting"
              onConfirm={() =>
                void run(
                  { op: "meeting_delete", id: meeting.id },
                  "Meeting deleted; its items went back to review",
                ).then(
                  (r) =>
                    r !== false &&
                    void navigate({ to: "/manage/committee", search: { tab: "meetings" } }),
                )
              }
              trigger={(open) => (
                <Button variant="ghost" size="sm" disabled={busy} onClick={open}>
                  <Trash2 className="size-4" aria-hidden="true" /> Delete
                </Button>
              )}
            />
          )}
          <Button variant="ghost" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden="true" /> Print
          </Button>
        </div>
      </div>

      {parts.meetingSteps === "track" ? (
        <MeetingTrack steps={MEETING_STEPS} step={step} />
      ) : (
        <ol aria-label="Meeting steps" className="grid grid-cols-5 gap-1 print:hidden">
          {MEETING_STEPS.map((s, i) => (
            <li
              key={s.stage}
              aria-current={i === step ? "step" : undefined}
              className={`rounded-lg border p-2 text-center text-xs ${
                i < step
                  ? "border-success/35 bg-success/10"
                  : i === step
                    ? "border-primary bg-primary/10 font-semibold"
                    : "border-border text-muted-foreground"
              }`}
            >
              <span className="flex items-center justify-center gap-1">
                {i < step && <Check className="size-3" aria-hidden="true" />}
                {i + 1}. {s.label}
              </span>
            </li>
          ))}
        </ol>
      )}

      {current && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 print:hidden">
          <p className="text-sm">{current.hint}</p>
          {current.next && acc.canRun && (
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  {
                    op: "meeting_advance",
                    id: meeting.id,
                    to: current.next?.to as "prepared" | "in_session" | "minutes" | "closed",
                  },
                  `${current.next?.label} — done`,
                )
              }
            >
              {current.next.label}
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={`Agenda (${agenda.length})`}>
            {detail.isError && (
              <div className="mb-3">
                <LoadError what="Votes and attendance" onRetry={() => void detail.refetch()} />
              </div>
            )}
            {agenda.length ? (
              <ol className="space-y-3">
                {agenda.map((i, idx) => (
                  <AgendaRow
                    key={i.id}
                    board={board}
                    item={i}
                    index={idx}
                    meeting={meeting}
                    detail={detail.data}
                    onMove={editable && acc.canRun ? (dir) => move(idx, dir) : undefined}
                    last={idx === agenda.length - 1}
                  />
                ))}
              </ol>
            ) : (
              <Empty title="The agenda is empty">
                Add items that are ready (requirements complete).
              </Empty>
            )}
            {editable && acc.canRun && ready.length > 0 && (
              <div className="mt-4 border-t border-border pt-3 print:hidden">
                <p className="text-sm font-medium">Ready to add</p>
                <ul className="mt-1 space-y-1">
                  {ready.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>
                        GOV-{i.ref} {i.title}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            { op: "item_schedule", id: i.id, meeting: meeting.id },
                            "Added to the agenda",
                          )
                        }
                      >
                        Add
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          {agenda.length > 0 && meeting.stage !== "closed" && (
            <MeetingPrepCard meetingId={meeting.id} title={meeting.title} />
          )}
          {meetingDecisions.length > 0 && (
            <Card title="Decisions in this meeting">
              <ul className="space-y-2 text-sm">
                {meetingDecisions.map((d) => {
                  const it = board.items.find((x) => x.id === d.item_id);
                  return (
                    <li key={d.id}>
                      <OutcomeBadge outcome={d.outcome} />{" "}
                      <span className="font-medium">
                        GOV-{it?.ref} {it?.title}
                      </span>{" "}
                      — {d.decision} ({d.votes_for}–{d.votes_against}–{d.votes_abstain})
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
          {(meeting.stage === "in_session" ||
            meeting.stage === "minutes" ||
            meeting.stage === "closed") && (
            <MinutesPanel
              board={board}
              meeting={meeting}
              minutes={detail.data?.minutes ?? null}
              voteText={voteResultsText(agenda, detail.data?.tallies ?? {})}
            />
          )}
        </div>

        <Card title="Attendance">
          <p className="mb-2 text-xs text-muted-foreground">
            {present} of {voters.length} voting members present
            {meeting.quorum_required != null
              ? ` · quorum at opening: ${meeting.quorum_required}`
              : ""}
          </p>
          {parts.attendance === "faces" && (
            <AttendanceFaces
              members={board.members.filter((m) => m.active)}
              attendance={detail.data?.attendance ?? []}
            />
          )}
          <ul className="space-y-2">
            {board.members
              .filter((m) => m.active)
              .map((m) => {
                const status = detail.data?.attendance.find((a) => a.member_id === m.id)?.status;
                const canEdit =
                  acc.canRun && meeting.stage !== "minutes" && meeting.stage !== "closed";
                return (
                  <li key={m.id} className="text-sm">
                    <span className="block">
                      {m.name}{" "}
                      <span className="text-xs capitalize text-muted-foreground">· {m.role}</span>
                    </span>
                    <span className="mt-1 block">
                      <Segmented
                        label={`Attendance of ${m.name}`}
                        value={status}
                        options={ATTENDANCE}
                        disabled={!canEdit || busy}
                        onChange={(v) =>
                          void run({
                            op: "attendance_set",
                            meeting: meeting.id,
                            member: m.id,
                            status: v,
                          })
                        }
                      />
                    </span>
                  </li>
                );
              })}
          </ul>
          {!board.members.length && (
            <p className="text-sm text-muted-foreground">Add members in the Team screen.</p>
          )}
        </Card>
      </div>
      <MeetingDialog open={editing} onOpenChange={setEditing} meeting={meeting} />
    </div>
  );
}

type Detail = Awaited<ReturnType<typeof getGovMeeting>>;

function AgendaRow({
  board,
  item,
  index,
  meeting,
  detail,
  onMove,
  last,
}: {
  board: GovBoard;
  item: GovItem;
  index: number;
  meeting: GovMeeting;
  detail: Detail | undefined;
  onMove: ((dir: -1 | 1) => void) | undefined;
  last: boolean;
}) {
  const names = useNames(board);
  const { run, busy } = useGovMutate();
  const acc = board.access;
  const tally = detail?.tallies[item.id] ?? null;
  const voters = board.members.filter(
    (m) => m.active && (m.role === "chair" || m.role === "member"),
  );
  const recused = new Set(
    (detail?.recusals ?? []).filter((r) => r.item_id === item.id).map((r) => r.member_id),
  );
  const votes = new Map(
    (detail?.votes ?? []).filter((v) => v.item_id === item.id).map((v) => [v.member_id, v.vote]),
  );
  const live = meeting.stage === "in_session" && item.status === "scheduled";
  return (
    <li className="rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {index + 1}. GOV-{item.ref} {item.title}
          </p>
          <p className="text-xs text-muted-foreground">
            {item.technology_id
              ? `${names.tech(item.technology_id)}${item.proposed_ring ? ` → ${item.proposed_ring}` : ""} · `
              : ""}
            {item.presenter_member
              ? `Presenter: ${names.member(item.presenter_member)}`
              : "No presenter"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1 print:hidden">
          <Link
            to="/manage/committee"
            search={{ tab: "pipeline", item: item.id }}
            className="text-xs underline"
          >
            Details
          </Link>
          {onMove && (
            <>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Move up"
                disabled={index === 0}
                onClick={() => onMove(-1)}
              >
                <ArrowUp className="size-4" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Move down"
                disabled={last}
                onClick={() => onMove(1)}
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </div>
      {item.ai_summary && (
        <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{item.ai_summary}</p>
      )}
      {live && (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          {tally && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Pill tone={!tally.quorum_met ? "warn" : tally.passed ? "good" : "bad"}>
                {!tally.quorum_met ? "No quorum yet" : tally.passed ? "Passes" : "Does not pass"}
              </Pill>
              {tallyText(tally)}
            </p>
          )}
          {acc.canRun && (
            <ul className="space-y-1" aria-label="Votes">
              {voters.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-40 truncate">{m.name}</span>
                  {recused.has(m.id) || (m.user_id && m.user_id === item.requested_by) ? (
                    <Pill>Recused</Pill>
                  ) : (
                    <Segmented
                      label={`Vote of ${m.name}`}
                      value={votes.get(m.id) as "approve" | "reject" | "abstain" | undefined}
                      options={VOTES}
                      disabled={busy}
                      onChange={(v) =>
                        void run({ op: "vote_record", item: item.id, member: m.id, vote: v })
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {acc.canRun && (
            <details className="rounded-md border border-border p-3">
              <summary className="cursor-pointer text-sm font-medium">Record the decision</summary>
              <div className="mt-3">
                <DecisionForm
                  allowed={allowedOutcomes(tally)}
                  busy={busy}
                  onSubmit={(d) =>
                    void run(
                      { op: "decide", item: item.id, p: decisionPayload(d) },
                      "Decision recorded",
                    )
                  }
                />
              </div>
            </details>
          )}
        </div>
      )}
      {item.status === "decided" && (
        <p className="mt-2 text-sm">
          <OutcomeBadge
            outcome={
              board.decisions.find((d) => d.item_id === item.id && d.meeting_id === meeting.id)
                ?.outcome ?? "approved"
            }
          />
        </p>
      )}
    </li>
  );
}

function MinutesPanel({
  board,
  meeting,
  minutes,
  voteText,
}: {
  board: GovBoard;
  meeting: GovMeeting;
  minutes: Detail["minutes"];
  voteText: string;
}) {
  const draft = useServerFn(govAiMinutesDraft);
  const { run, busy } = useGovMutate();
  const [body, setBody] = useState(minutes?.body ?? "");
  const [drafting, setDrafting] = useState(false);
  const formatted = useGovcomParts().minutes === "formatted";
  const [previewing, setPreviewing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const format = (kind: MinutesFormat) => {
    const el = area.current;
    if (!el) return;
    const next = applyFormat(body, el.selectionStart, el.selectionEnd, kind);
    setBody(next.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  };
  const shown = (text: string) =>
    formatted ? (
      <Suspense fallback={<p className="whitespace-pre-wrap text-sm">{text}</p>}>
        <MinutesMarkdown text={text} />
      </Suspense>
    ) : (
      <p className="whitespace-pre-wrap text-sm">{text}</p>
    );
  useEffect(() => setBody(minutes?.body ?? ""), [minutes?.body]);
  const locked = minutes?.status === "approved" || meeting.stage === "closed";
  const canWrite = board.access.canRun && !locked;
  const canApprove =
    (board.access.manager || board.access.role === "chair") &&
    meeting.stage === "minutes" &&
    !locked;
  const aiDraft = async () => {
    setDrafting(true);
    try {
      const r = await draft({ data: { meeting: meeting.id, requestId: crypto.randomUUID() } });
      if (r.ok) setBody(r.text);
      else toast.error(r.error);
    } catch {
      toast.error("The AI draft could not be generated.");
    } finally {
      setDrafting(false);
    }
  };
  return (
    <Card
      title="Minutes"
      action={
        locked ? (
          <Pill tone="good">Approved {fmt(minutes?.approved_at)}</Pill>
        ) : canWrite ? (
          <Button
            size="sm"
            variant="outline"
            disabled={drafting}
            onClick={() => void aiDraft()}
            className="print:hidden"
          >
            <Sparkles className="size-4" aria-hidden="true" />{" "}
            {drafting ? "Drafting…" : "Draft with AI"}
          </Button>
        ) : undefined
      }
    >
      {canWrite ? (
        <>
          {formatted && (
            <div className="mb-2 flex flex-wrap items-center gap-1 print:hidden">
              <div role="toolbar" aria-label="Format minutes" className="flex flex-wrap gap-1">
                {FORMAT_BUTTONS.map((b) => (
                  <Button
                    key={b.kind}
                    size="sm"
                    variant="outline"
                    type="button"
                    aria-label={b.label}
                    title={b.label}
                    disabled={previewing}
                    onClick={() => format(b.kind)}
                  >
                    <span aria-hidden="true">{b.text}</span>
                  </Button>
                ))}
              </div>
              <div role="group" aria-label="Minutes view" className="ms-auto flex gap-1">
                <Button
                  size="sm"
                  variant={previewing ? "outline" : "default"}
                  type="button"
                  aria-pressed={!previewing}
                  onClick={() => setPreviewing(false)}
                >
                  Write
                </Button>
                <Button
                  size="sm"
                  variant={previewing ? "default" : "outline"}
                  type="button"
                  aria-pressed={previewing}
                  onClick={() => setPreviewing(true)}
                >
                  Preview
                </Button>
              </div>
            </div>
          )}
          {formatted && previewing ? (
            <div className="min-h-48 rounded-md border border-border p-3">
              {body.trim() ? (
                shown(body)
              ) : (
                <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
              )}
            </div>
          ) : (
            <textarea
              ref={area}
              aria-label="Minutes"
              className={fieldClass}
              rows={12}
              maxLength={50000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            AI drafts use only the agenda, attendance and recorded decisions. Check before saving.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run({ op: "minutes_save", meeting: meeting.id, body }, "Minutes saved")
              }
            >
              Save minutes
            </Button>
            {voteText && (
              <Button
                size="sm"
                variant="outline"
                disabled={body.includes(voteText)}
                onClick={() =>
                  setBody((b) => (b.trim() ? `${b.trimEnd()}\n\n${voteText}` : voteText))
                }
              >
                Insert vote results
              </Button>
            )}
            {canApprove && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !minutes?.body.trim() || body !== minutes.body}
                onClick={() =>
                  void run({ op: "minutes_approve", meeting: meeting.id }, "Minutes approved")
                }
              >
                Approve minutes
              </Button>
            )}
          </div>
        </>
      ) : body ? (
        shown(body)
      ) : (
        <p className="text-sm text-muted-foreground">No minutes yet.</p>
      )}
    </Card>
  );
}

/** Briefing pack before the meeting: one brief per agenda item plus earlier decisions as precedents. */
function MeetingPrepCard({ meetingId, title }: { meetingId: string; title: string }) {
  const prep = useServerFn(govAiMeetingPrep);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await prep({ data: { meeting: meetingId, requestId: crypto.randomUUID() } });
      if (r.ok) setText(r.text);
      else toast.error(r.error);
    } catch {
      toast.error("The briefing pack could not be prepared.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      title="Briefing pack"
      description="One short brief per agenda item, with earlier committee decisions on the same topic."
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run()}
          className="print:hidden"
        >
          <Sparkles className="size-4" aria-hidden="true" />{" "}
          {busy ? "Preparing…" : text ? "Prepare again" : "Prepare with AI"}
        </Button>
      }
    >
      {text ? (
        <>
          <div className="whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm">
            {text}
          </div>
          <div className="mt-2 flex flex-wrap gap-2 print:hidden">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void navigator.clipboard
                  .writeText(`${title}\n\n${text}`)
                  .then(() => toast.success("Briefing pack copied."))
                  .catch(() => toast.error("Could not copy. Select the text instead."))
              }
            >
              Copy text
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            AI draft from the agenda and earlier recorded decisions only. Check it before you share
            it. Nothing is saved.
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Prepare a short brief of every agenda item for members to read before the meeting.
        </p>
      )}
    </Card>
  );
}
