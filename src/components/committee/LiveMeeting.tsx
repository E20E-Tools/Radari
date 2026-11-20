import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowRight,
  Keyboard,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  ATTENDANCE_LABELS,
  PROPOSAL_LABELS,
  ROLE_LABELS,
  ringName,
  type AgendaItem,
  type AttendanceStatus,
  type MeetingDetail,
  type Outcome,
  type VoteChoice,
} from "@/lib/committee";
import {
  OVERRIDE_MIN,
  needsOverride,
  quorumState,
  suggestedOutcome,
  validOverride,
  voteResult,
} from "@/lib/committee-rules";
import { LIVE_SHORTCUTS, liveShortcut, timerText } from "@/lib/committee-live";
import { RECUSAL_MAX, validRecusalReason } from "@/lib/committee-followup";
import {
  declareCommitteeRecusal,
  setCommitteeVote,
  withdrawCommitteeRecusal,
} from "@/lib/committee-votes.functions";
import { decideCommitteeItem } from "@/lib/committee-decisions.functions";
import { markCommitteeAttendance } from "@/lib/committee-meetings.functions";
import { committeeMeetingQuery, useCommitteeAction } from "./query";
import { MeetingBadge, OutcomeBadge, SampleBadge, StatusBadge } from "./ui";
import { VoteResultSummary } from "./AgendaDecisionPanel";
import { OUTCOMES, VOTE_LABELS } from "./decision-labels";

const REFRESH_MS = 5000;
const ATT: AttendanceStatus[] = ["present", "absent", "apologised"];

/**
 * Live meeting mode (managers, meeting in session): item navigator, attendance, recusals, proxy votes with
 * linked members' own votes refreshed every few seconds, the suggested outcome, the decision with reason and
 * override, a per-item timer and keyboard shortcuts. Every write goes through the same audited committee RPCs.
 */
export function LiveMeeting({ id }: { id: string }) {
  const { tx, tl } = useI18n();
  const qc = useQueryClient();
  const { data: d } = useSuspenseQuery(committeeMeetingQuery(id));
  const live = useQuery({
    ...committeeMeetingQuery(id),
    refetchInterval: d.meeting.status === "held" ? REFRESH_MS : false,
    refetchIntervalInBackground: false,
  });
  const detail = live.data ?? d;
  const ordered = useMemo(
    () => [...detail.agenda].sort((a, b) => a.sort - b.sort),
    [detail.agenda],
  );
  const firstOpen = Math.max(
    0,
    ordered.findIndex((a) => !a.outcome),
  );
  const [index, setIndex] = useState(firstOpen);
  const at = Math.min(index, Math.max(0, ordered.length - 1));
  const item = ordered[at];
  const limit = detail.rules.minutesPerItem;
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [help, setHelp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  // A new item starts a fresh timer.
  useEffect(() => {
    setElapsed(0);
    setRunning(false);
  }, [item?.id]);

  const go = useCallback(
    (delta: number) =>
      setIndex((i) => Math.min(Math.max(0, i + delta), Math.max(0, ordered.length - 1))),
    [ordered.length],
  );
  const refresh = useCallback(
    () => void qc.invalidateQueries({ queryKey: ["committee", "meeting", id] }),
    [qc, id],
  );
  const fullscreen = useCallback(() => {
    if (typeof document === "undefined") return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void rootRef.current?.requestFullscreen?.().catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = liveShortcut(e);
      if (!a) return;
      e.preventDefault();
      if (a === "next") go(1);
      else if (a === "prev") go(-1);
      else if (a === "timer") setRunning((r) => !r);
      else if (a === "resetTimer") setElapsed(0);
      else if (a === "refresh") refresh();
      else if (a === "fullscreen") fullscreen();
      else setHelp((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, refresh, fullscreen]);

  const clock = timerText(elapsed, limit);
  const Prev = ArrowLeft;
  const Next = ArrowRight;
  const inSession = detail.meeting.status === "held";

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background text-foreground"
      role="region"
      aria-label={tx("Live meeting mode")}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2 sm:px-4">
        <Link
          to="/manage/committee/meetings/$meetingId"
          params={{ meetingId: id }}
          className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-4" /> {tx("Exit live mode")}
        </Link>
        <h1 className="min-w-0 flex-1 truncate font-display text-base font-semibold sm:text-lg">
          {tl(detail.meeting.title)}
        </h1>
        <MeetingBadge status={detail.meeting.status} />
        <div
          className={`flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-sm tabular-nums ${clock.over ? "border-destructive/60 bg-destructive/10 text-destructive" : "border-border"}`}
          aria-label={tx("Item timer: {time} of {limit} minutes", { time: clock.text, limit })}
          role="timer"
        >
          {clock.text}
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            onClick={() => setRunning((r) => !r)}
            aria-label={running ? tx("Pause timer") : tx("Start timer")}
          >
            {running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" className="" />}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            onClick={() => setElapsed(0)}
            aria-label={tx("Reset timer")}
          >
            <RotateCcw aria-hidden="true" />
          </Button>
        </div>
        <Button
          size="icon"
          variant="outline"
          className="size-9"
          onClick={refresh}
          aria-label={tx("Refresh votes now")}
        >
          <RefreshCw
            aria-hidden="true"
            className={live.isFetching ? "motion-safe:animate-spin" : ""}
          />
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="hidden size-9 sm:inline-flex"
          onClick={fullscreen}
          aria-label={tx("Full screen")}
        >
          <Maximize2 aria-hidden="true" />
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="size-9"
          onClick={() => setHelp((h) => !h)}
          aria-expanded={help}
          aria-controls="live-shortcuts"
          aria-label={tx("Keyboard shortcuts")}
        >
          <Keyboard aria-hidden="true" />
        </Button>
      </header>
      {help && (
        <div id="live-shortcuts" className="border-b border-border bg-muted/40 px-4 py-2 text-sm">
          <ul className="flex flex-wrap gap-x-6 gap-y-1">
            {LIVE_SHORTCUTS.map((s) => (
              <li key={s.keys}>
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-xs">
                  {s.keys}
                </kbd>{" "}
                {tl(s.label)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!inSession && (
        <p className="border-b border-warning/60 bg-warning/10 px-4 py-2 text-sm" role="status">
          {tx(
            "Live mode records votes and decisions only while the session is open. Open the session from the meeting page.",
          )}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <nav
          aria-label={tx("Agenda items")}
          className="shrink-0 overflow-x-auto border-b border-border bg-card lg:w-72 lg:overflow-y-auto lg:border-b-0 lg:border-e"
        >
          <ol className="flex gap-1 p-2 lg:flex-col">
            {ordered.map((a, i) => (
              <li key={a.id} className="shrink-0 lg:shrink">
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-current={i === at ? "step" : undefined}
                  className="flex min-h-11 w-full max-w-[16rem] items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-start text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 lg:max-w-none"
                >
                  <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{tl(a.title)}</span>
                  {a.outcome ? <OutcomeBadge outcome={a.outcome} /> : null}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <main className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
          {item ? (
            <LiveItem key={item.id} d={detail} item={item} at={at} total={ordered.length} />
          ) : (
            <p className="text-muted-foreground">{tx("This meeting has no agenda items.")}</p>
          )}
          <div className="mx-auto mt-6 flex max-w-4xl items-center justify-between gap-2">
            <Button variant="outline" onClick={() => go(-1)} disabled={at === 0}>
              <Prev aria-hidden="true" /> {tx("Previous")}
            </Button>
            <Button variant="outline" onClick={() => go(1)} disabled={at >= ordered.length - 1}>
              {tx("Next")} <Next aria-hidden="true" />
            </Button>
          </div>
        </main>
      </div>
    </div>
  );
}

function LiveItem({
  d,
  item: a,
  at,
  total,
}: {
  d: MeetingDetail;
  item: AgendaItem;
  at: number;
  total: number;
}) {
  const { tx, tl } = useI18n();
  const vote = useServerFn(setCommitteeVote);
  const decide = useServerFn(decideCommitteeItem);
  const mark = useServerFn(markCommitteeAttendance);
  const declare = useServerFn(declareCommitteeRecusal);
  const withdraw = useServerFn(withdrawCommitteeRecusal);
  const { run, busy } = useCommitteeAction();
  const [outcome, setOutcome] = useState<Outcome | "">("");
  const [touched, setTouched] = useState(false);
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState("");
  const [recuseMember, setRecuseMember] = useState("");
  const [recuseReason, setRecuseReason] = useState("");

  const status = new Map(d.attendance.map((x) => [x.memberId, x.status]));
  const recusals = d.recusals.filter((r) => r.agendaItemId === a.id);
  const recused = new Set(recusals.map((r) => r.memberId));
  const isVoting = (m: MeetingDetail["members"][number]) =>
    m.active && (m.role === "chair" || m.role === "member");
  const voting = d.members.filter(isVoting);
  const itemVoting = voting.filter((m) => !recused.has(m.id)).length;
  const presentVoters = voting.filter((m) => status.get(m.id) === "present" && !recused.has(m.id));
  const q = quorumState(d.rules.quorumMode, d.rules.quorum, itemVoting, presentVoters.length);
  const votes = d.votes.filter((v) => v.agendaItemId === a.id && !recused.has(v.memberId));
  const roleOf = new Map(d.members.map((m) => [m.id, m.role]));
  const vr = voteResult(
    votes.map((v) => ({ vote: v.vote, role: roleOf.get(v.memberId) ?? "member" })),
    d.rules.majorityRule,
  );
  const suggested = suggestedOutcome(vr.result);
  useEffect(() => {
    if (!touched)
      setOutcome(suggested && (suggested !== "approved" || a.proposal) ? suggested : "");
  }, [suggested, touched, a.proposal]);
  const voteOf = new Map(votes.map((v) => [v.memberId, v]));
  const inSession = d.meeting.status === "held";
  const overrideNeeded = needsOverride(outcome, vr.result);
  const canDecide =
    inSession &&
    !a.outcome &&
    !!outcome &&
    reason.trim().length >= 3 &&
    (!overrideNeeded || validOverride(override)) &&
    (outcome !== "approved" || !!a.proposal);
  const current = a.snapshot["ring"] as string | undefined;
  const people = d.members.filter((m) => m.active && m.role !== "observer");

  return (
    <article className="mx-auto max-w-4xl space-y-5" aria-labelledby="live-item-title">
      <div>
        <p className="text-sm text-muted-foreground">
          {tx("Item {v} of {length}", { v: at + 1, length: total })}
        </p>
        <h2
          id="live-item-title"
          className="font-display text-2xl font-semibold [overflow-wrap:anywhere] sm:text-3xl"
        >
          {tl(a.title)}
        </h2>
        <p className="mt-2 text-base">
          {a.proposal ? (
            <>
              <span className="font-medium">{tl(PROPOSAL_LABELS[a.proposal])}</span>
              {(a.proposal === "move" || a.proposal === "add") && a.proposalRing
                ? ` · ${tx("to {v}", { v: ringName(a.proposalRing) })}`
                : ""}
              {current ? ` · ${tx("current ring: {v}", { v: ringName(current) })}` : ""}
            </>
          ) : (
            <span className="text-muted-foreground">{tx("No proposal set yet.")}</span>
          )}
        </p>
        {a.proposalNote.trim() && (
          <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{a.proposalNote}</p>
        )}
      </div>

      <section aria-labelledby="live-att" className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="live-att" className="font-medium">
            {tx("Attendance")}
          </h3>
          <StatusBadge tone={q.met ? "success" : "warning"}>
            {q.met
              ? tx("Quorum met: {present} voting members present, {required} required", {
                  present: q.present,
                  required: q.required,
                })
              : tx("Quorum not met: {present} voting members present, {required} required", {
                  present: q.present,
                  required: q.required,
                })}
          </StatusBadge>
        </div>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {people.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  {m.fullName} {m.isSample && <SampleBadge />}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {tl(ROLE_LABELS[m.role])}
                </span>
              </span>
              <div
                role="group"
                aria-label={tx("Attendance of {fullName}", { fullName: m.fullName })}
                className="flex gap-1"
              >
                {ATT.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={!inSession || busy}
                    aria-pressed={status.get(m.id) === s}
                    onClick={() =>
                      void run(() =>
                        mark({ data: { meetingId: d.meeting.id, memberId: m.id, status: s } }),
                      )
                    }
                    className="min-h-9 rounded-md border border-border px-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-foreground"
                  >
                    {tl(ATTENDANCE_LABELS[s])}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="live-rec" className="rounded-xl border border-border bg-card p-4">
        <h3 id="live-rec" className="font-medium">
          {tx("Conflicts of interest")}
        </h3>
        {recusals.length ? (
          <ul className="mt-2 space-y-1 text-sm">
            {recusals.map((r) => {
              const m = d.members.find((x) => x.id === r.memberId);
              return (
                <li key={r.memberId} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    {m?.fullName ?? "—"} —{" "}
                    {r.kind === "requester"
                      ? tx("Recused automatically: requested this item")
                      : r.reason}
                  </span>
                  {r.kind === "declared" && !a.outcome && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () => withdraw({ data: { itemId: a.id, memberId: r.memberId } }),
                          "Declaration withdrawn",
                        )
                      }
                    >
                      {tx("Withdraw")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            {tx("No conflicts of interest declared.")}
          </p>
        )}
        {!a.outcome && (
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
            <label className="text-sm">
              <span className="sr-only">{tx("Choose a member")}</span>
              <select
                value={recuseMember}
                onChange={(e) => setRecuseMember(e.target.value)}
                className="h-10 w-full rounded-md border border-border bg-background px-2 text-sm"
              >
                <option value="">{tx("Choose a member")}</option>
                {voting
                  .filter((m) => !recused.has(m.id))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="sr-only">{tx("Reason for the conflict of interest")}</span>
              <Input
                value={recuseReason}
                maxLength={RECUSAL_MAX}
                placeholder={tx("Reason for the conflict of interest")}
                onChange={(e) => setRecuseReason(e.target.value)}
              />
            </label>
            <Button
              variant="outline"
              disabled={busy || !recuseMember || !validRecusalReason(recuseReason)}
              onClick={async () => {
                const r = await run(
                  () =>
                    declare({
                      data: { itemId: a.id, memberId: recuseMember, reason: recuseReason.trim() },
                    }),
                  "Conflict of interest recorded",
                );
                if (r) {
                  setRecuseMember("");
                  setRecuseReason("");
                }
              }}
            >
              {tx("Record recusal")}
            </Button>
          </div>
        )}
      </section>

      <section aria-labelledby="live-votes" className="rounded-xl border border-border bg-card p-4">
        <h3 id="live-votes" className="font-medium">
          {tx("Votes")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {tx("Own votes from linked members appear here automatically every few seconds.")}
        </p>
        <ul className="mt-3 space-y-2">
          {voting.map((m) => {
            if (recused.has(m.id))
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1">{m.fullName}</span>
                  <StatusBadge tone="neutral">{tx("Recused")}</StatusBadge>
                </li>
              );
            const present = status.get(m.id) === "present";
            const v = voteOf.get(m.id);
            const self = v?.castBy === "self";
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">
                  {m.fullName}
                  <span className="block text-xs text-muted-foreground">
                    {tl(ROLE_LABELS[m.role])}
                    {present ? "" : tx(" · not present")}
                    {self ? tx(" · own vote") : ""}
                  </span>
                </span>
                <div
                  role="group"
                  aria-label={tx("Vote of {fullName}", { fullName: m.fullName })}
                  className="flex gap-1"
                >
                  {(["for", "against", "abstain"] as VoteChoice[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={!present || busy || self || !inSession || !!a.outcome}
                      aria-pressed={v?.vote === c}
                      onClick={() =>
                        void run(() =>
                          vote({
                            data: { itemId: a.id, memberId: m.id, vote: v?.vote === c ? null : c },
                          }),
                        )
                      }
                      className="min-h-10 rounded-md border border-border px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-foreground"
                    >
                      {tl(VOTE_LABELS[c])}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
        <VoteResultSummary vr={vr} rule={d.rules.majorityRule} />
      </section>

      <section aria-labelledby="live-dec" className="rounded-xl border border-border bg-card p-4">
        <h3 id="live-dec" className="font-medium">
          {tx("Decision")}
        </h3>
        {a.outcome ? (
          <div className="mt-2 space-y-1 text-sm">
            <OutcomeBadge outcome={a.outcome} />
            {a.rationale && <p className="whitespace-pre-line">{a.rationale}</p>}
            {a.overrideReason && (
              <p className="text-xs text-muted-foreground">
                {tx("Override of the vote result")}: {a.overrideReason}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-2 space-y-3">
            <fieldset>
              <legend className="sr-only">{tx("Outcome")}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {OUTCOMES.map((o) => {
                  const disabled = !inSession || (o.id === "approved" && !a.proposal);
                  return (
                    <label
                      key={o.id}
                      className={`flex cursor-pointer gap-2 rounded-lg border p-2 text-sm ${outcome === o.id ? "border-primary bg-primary/5" : "border-border"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                    >
                      <input
                        type="radio"
                        name={`live-outcome-${a.id}`}
                        className="mt-1 accent-primary"
                        disabled={disabled}
                        checked={outcome === o.id}
                        onChange={() => {
                          setTouched(true);
                          setOutcome(o.id);
                        }}
                      />
                      <span className="flex flex-wrap items-center gap-2 font-medium">
                        {o.id === "approved"
                          ? tx("Approve")
                          : o.id === "rejected"
                            ? tx("Reject")
                            : o.id === "deferred"
                              ? tx("Defer")
                              : tx("Request changes")}
                        {suggested === o.id && (
                          <StatusBadge tone="info">{tx("Suggested by the vote")}</StatusBadge>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <label className="block text-sm">
              {tx("Reason (required)")}
              <Textarea
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {overrideNeeded && (
              <label className="block rounded-lg border border-warning/60 bg-warning/10 p-3 text-sm">
                <span className="font-medium">{tx("Override reason (required)")}</span>
                <span className="block text-xs">
                  {tx(
                    "The outcome differs from the vote result. At least {min} characters; shown in the minutes and the decision register.",
                    { min: OVERRIDE_MIN },
                  )}
                </span>
                <Textarea
                  className="mt-1"
                  rows={2}
                  maxLength={2000}
                  value={override}
                  onChange={(e) => setOverride(e.target.value)}
                />
              </label>
            )}
            <Button
              disabled={!canDecide || busy}
              onClick={() =>
                void run(
                  () =>
                    decide({
                      data: {
                        id: a.id,
                        outcome: outcome || null,
                        rationale: reason.trim(),
                        ...(overrideNeeded ? { overrideReason: override.trim() } : {}),
                      },
                    }),
                  "Decision recorded",
                )
              }
            >
              {tx("Record decision")}
            </Button>
          </div>
        )}
      </section>
    </article>
  );
}
