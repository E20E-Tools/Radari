import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import {
  OUTCOME_LABELS,
  ROLE_LABELS,
  changesRadar,
  radarEffectText,
  ringName,
  type Outcome,
  type VoteChoice,
} from "@/lib/committee";
import { applyState } from "@/lib/committee-flow";
import { circulationPhase } from "@/lib/committee-followup";
import {
  MAJORITY_LABELS,
  OVERRIDE_MIN,
  VOTE_RESULT_LABELS,
  needsOverride,
  quorumState,
  suggestedOutcome,
  validOverride,
  voteResult,
  type VoteOutcome,
} from "@/lib/committee-rules";
import { type CommitteeItemPage } from "@/lib/committee-agenda.functions";
import { applyCommitteeDecision, decideCommitteeItem } from "@/lib/committee-decisions.functions";
import { setCommitteeVote } from "@/lib/committee-votes.functions";
import { committeeHomeQuery, useCommitteeAction } from "./query";
import { ApplyBadge, OutcomeBadge, Panel, SampleBadge, StatusBadge } from "./ui";
import { CommitteeReadinessNotice } from "./CommitteeRules";
import { fmtDate } from "./format";
import { OUTCOMES, VOTE_LABELS } from "./decision-labels";
import { OpenCirculation, CirculationStatus } from "./AgendaCirculation";

/** Tally plus a plain explanation of what the majority rule makes of it. */
export function VoteResultSummary({
  vr,
  rule,
}: {
  vr: VoteOutcome;
  rule: keyof typeof MAJORITY_LABELS;
}) {
  const { tl, tx } = useI18n();
  const why =
    vr.result === "no_votes"
      ? tx("No for or against votes yet, so there is no suggested outcome.")
      : vr.tie
        ? vr.chairCasting === "for"
          ? tx("Tie: the chair voted for, so the vote passes.")
          : vr.chairCasting === "against"
            ? tx("Tie: the chair voted against, so the vote does not pass.")
            : tx("Tie without a chair vote for or against, so the vote does not pass.")
        : vr.result === "passed"
          ? tx("{rule}: the vote passes. Abstentions don't count.", {
              rule: tl(MAJORITY_LABELS[rule].label),
            })
          : tx("{rule}: the vote does not pass. Abstentions don't count.", {
              rule: tl(MAJORITY_LABELS[rule].label),
            });
  return (
    <div className="mt-2 space-y-1 text-sm text-foreground" aria-live="polite">
      <p>
        {tx("Votes: {for} for, {against} against, {abstain} abstain.", {
          for: vr.for,
          against: vr.against,
          abstain: vr.abstain,
        })}{" "}
        <StatusBadge
          tone={
            vr.result === "passed" ? "success" : vr.result === "not_passed" ? "danger" : "neutral"
          }
        >
          {tl(VOTE_RESULT_LABELS[vr.result])}
        </StatusBadge>
      </p>
      <p className="text-xs text-muted-foreground">{why}</p>
    </div>
  );
}

export function DecisionPanel({ data }: { data: CommitteeItemPage }) {
  const { tl, tx } = useI18n();
  const { item: a, detail: d } = data;
  const { data: home } = useSuspenseQuery(committeeHomeQuery());
  const vote = useServerFn(setCommitteeVote);
  const decide = useServerFn(decideCommitteeItem);
  const apply = useServerFn(applyCommitteeDecision);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [outcome, setOutcome] = useState<Outcome | "">("");
  const [touched, setTouched] = useState(false);
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState("");
  useEffect(() => {
    setOutcome("");
    setTouched(false);
    setReason("");
    setOverride("");
  }, [a.id]);
  const status = new Map(d.attendance.map((x) => [x.memberId, x.status]));
  // Recused members (declared conflicts and the automatic requester recusal) neither vote nor count.
  const recused = new Set(d.recusals.filter((r) => r.agendaItemId === a.id).map((r) => r.memberId));
  const isVoting = (m: (typeof d.members)[number]) =>
    m.active && (m.role === "chair" || m.role === "member");
  const itemVoting = d.members.filter((m) => isVoting(m) && !recused.has(m.id)).length;
  const voters = d.members.filter((m) => isVoting(m) && status.has(m.id));
  const presentVoters = voters.filter((m) => status.get(m.id) === "present" && !recused.has(m.id));
  const q = quorumState(d.rules.quorumMode, d.rules.quorum, itemVoting, presentVoters.length);
  const votes = d.votes.filter((v) => v.agendaItemId === a.id && !recused.has(v.memberId));
  const circ = d.circulations[a.id] ?? null;
  const phase = circ ? circulationPhase(circ) : null;
  const roleOf = new Map(d.members.map((m) => [m.id, m.role]));
  const vr = voteResult(
    votes.map((v) => ({ vote: v.vote, role: roleOf.get(v.memberId) ?? "member" })),
    d.rules.majorityRule,
  );
  const suggested = suggestedOutcome(vr.result);
  // Preselect the outcome the votes point to until the user picks one themselves.
  useEffect(() => {
    if (!touched)
      setOutcome(suggested && (suggested !== "approved" || a.proposal) ? suggested : "");
  }, [suggested, touched, a.proposal]);
  const overrideNeeded = needsOverride(outcome, vr.result);
  const myVote = new Map(votes.map((v) => [v.memberId, v.vote]));
  const castBy = new Map(votes.map((v) => [v.memberId, v.castBy]));
  const inSession = d.meeting.status === "held";
  const canRecord = !a.outcome && (inSession || phase === "ready");
  const quorumOk = circ ? circ.met : q.met;
  const canApproveNow = !!a.proposal;
  const effect = a.proposal
    ? a.proposal === "keep"
      ? "The radar stays as it is."
      : a.proposal === "remove"
        ? tx("{title} will be removed from the radar once applied.", { title: a.title })
        : a.proposal === "add"
          ? tx("{title} will be added to {v} once applied.", {
              title: a.title,
              v: ringName(a.proposalRing),
            })
          : tx("{title} will move from {v} to {v2} once applied.", {
              title: a.title,
              v: ringName(data.technology?.ring),
              v2: ringName(a.proposalRing),
            })
    : "";
  const st = applyState(a);
  const byCirculation = a.voteNote.endsWith("by circulation");
  const canApply =
    st === "pending" && home.canEdit && (d.meeting.status !== "draft" || byCirculation);

  return (
    <Panel id="it-decision" title={tx("Decision")} className="lg:sticky lg:top-20">
      {confirmationDialog}
      {!inSession && !a.outcome && !circ && (
        <div className="flex gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm text-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-info" />
          <p>
            {d.meeting.status === "finalized"
              ? tx("No decision was recorded for this item.")
              : tx(
                  "Votes and the decision are recorded once the session is open, or by a vote by circulation. Until then, review the item, set the proposal and discuss.",
                )}
          </p>
        </div>
      )}
      {!inSession &&
        !a.outcome &&
        !circ &&
        (d.meeting.status === "draft" || d.meeting.status === "review") && (
          <OpenCirculation itemId={a.id} disabled={!a.proposal || votes.length > 0} />
        )}
      {circ && !a.outcome && (
        <CirculationStatus itemId={a.id} circ={circ} phase={phase ?? "voting"} />
      )}

      {(inSession || circ) && !a.outcome && (
        <div className="space-y-4">
          <CommitteeReadinessNotice rules={d.rules} />
          {inSession && (
            <p className="text-sm">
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
              {recused.size > 0 && (
                <span className="mt-1 block text-xs text-muted-foreground">
                  {tx("{n} recused member(s) excluded from quorum and the tally.", {
                    n: recused.size,
                  })}
                </span>
              )}
            </p>
          )}
          <fieldset>
            <legend className="text-sm font-medium text-foreground">{tx("Votes")}</legend>
            {voters.length ? (
              <ul className="mt-2 space-y-2">
                {(circ ? d.members.filter(isVoting) : voters).map((m) => {
                  const present = status.get(m.id) === "present";
                  const isRecused = recused.has(m.id);
                  const self = castBy.get(m.id) === "self";
                  if (isRecused)
                    return (
                      <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 text-foreground">{m.fullName}</span>
                        <StatusBadge tone="neutral">{tx("Recused")}</StatusBadge>
                      </li>
                    );
                  if (circ)
                    return (
                      <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 text-foreground">
                          {m.fullName}
                          <span className="block text-xs text-muted-foreground">
                            {m.userId
                              ? tl(ROLE_LABELS[m.role])
                              : tx("Not linked: cannot vote by circulation")}
                          </span>
                        </span>
                        {myVote.get(m.id) ? (
                          <StatusBadge tone="info">
                            {tl(VOTE_LABELS[myVote.get(m.id)!])}
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="neutral">{tx("Not voted yet")}</StatusBadge>
                        )}
                      </li>
                    );
                  return (
                    <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 text-foreground">
                        <span className="flex flex-wrap items-center gap-2">
                          {m.fullName}
                          {m.isSample && <SampleBadge />}
                        </span>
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
                            disabled={!present || busy || self || !inSession}
                            aria-pressed={myVote.get(m.id) === c}
                            onClick={() =>
                              void run(() =>
                                vote({
                                  data: {
                                    itemId: a.id,
                                    memberId: m.id,
                                    vote: myVote.get(m.id) === c ? null : c,
                                  },
                                }),
                              )
                            }
                            className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-foreground"
                          >
                            {tl(VOTE_LABELS[c])}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                {tx("No voting members are on this meeting's attendance list.")}
              </p>
            )}
            <VoteResultSummary vr={vr} rule={d.rules.majorityRule} />
          </fieldset>
          {canRecord && (
            <>
              <fieldset>
                <legend className="text-sm font-medium text-foreground">{tx("Outcome")}</legend>
                <div className="mt-2 grid gap-2">
                  {OUTCOMES.map((o) => {
                    const disabled = o.id === "approved" && !canApproveNow;
                    return (
                      <label
                        key={o.id}
                        className={`flex cursor-pointer gap-2 rounded-lg border p-2 text-sm ${outcome === o.id ? "border-primary bg-primary/5" : "border-border"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                      >
                        <input
                          type="radio"
                          name={`outcome-${a.id}`}
                          className="mt-1 accent-primary"
                          disabled={disabled}
                          checked={outcome === o.id}
                          onChange={() => {
                            setTouched(true);
                            setOutcome(o.id);
                          }}
                        />
                        <span>
                          <span className="flex flex-wrap items-center gap-2 font-medium text-foreground">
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
                          <span className="block text-xs text-muted-foreground">
                            {disabled ? tx("Set the proposal first.") : tl(o.hint)}
                          </span>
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
                  <span className="font-medium text-foreground">
                    {tx("Override reason (required)")}
                  </span>
                  <span className="block text-xs text-foreground">
                    {outcome === "approved"
                      ? tx(
                          "The vote did not pass. Explain why the committee approves anyway (at least {min} characters). It is shown in the minutes and the decision register.",
                          { min: OVERRIDE_MIN },
                        )
                      : tx(
                          "The vote passed. Explain why the committee rejects anyway (at least {min} characters). It is shown in the minutes and the decision register.",
                          { min: OVERRIDE_MIN },
                        )}
                  </span>
                  <Textarea
                    className="mt-2"
                    rows={3}
                    maxLength={2000}
                    value={override}
                    aria-invalid={!validOverride(override)}
                    onChange={(e) => setOverride(e.target.value)}
                  />
                </label>
              )}
              <Button
                className="w-full"
                disabled={
                  busy ||
                  !outcome ||
                  reason.trim().length < 3 ||
                  !quorumOk ||
                  (overrideNeeded && !validOverride(override))
                }
                onClick={async () => {
                  if (!outcome) return;
                  const what =
                    `${tl(OUTCOME_LABELS[outcome])}: ${a.title}.` +
                    "\n" +
                    tx("Votes: {for} for, {against} against, {abstain} abstain.", {
                      for: vr.for,
                      against: vr.against,
                      abstain: vr.abstain,
                    }) +
                    (overrideNeeded ? "\n" + tx("Overrides the vote result.") : "") +
                    (outcome === "approved" && effect ? `\n${tl(effect)}` : "");
                  if (
                    !(await confirm(what, {
                      title: tx("Record this decision?"),
                      confirmLabel: tx("Record decision"),
                      reversible: true,
                    }))
                  )
                    return;
                  const r = await run(
                    () =>
                      decide({
                        data: {
                          id: a.id,
                          outcome,
                          rationale: reason,
                          ...(overrideNeeded ? { overrideReason: override } : {}),
                        },
                      }),
                    "Decision recorded",
                  );
                  if (r) {
                    setOutcome("");
                    setTouched(false);
                    setReason("");
                    setOverride("");
                  }
                }}
              >
                {tx("Record decision")}
              </Button>
              {!quorumOk && (
                <p className="text-xs text-muted-foreground">
                  {circ
                    ? tx(
                        "Too few votes were cast to reach quorum. Cancel the circulation and decide in session.",
                      )
                    : tx("Mark enough voting members as present to reach quorum.")}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {a.outcome && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <OutcomeBadge outcome={a.outcome} />
            <span className="text-xs text-muted-foreground">{fmtDate(a.decidedAt, true)}</span>
          </div>
          {changesRadar(a) && (
            <p className="text-sm text-foreground">
              {tx("Radar change:")} <strong>{tl(radarEffectText(a))}</strong>
            </p>
          )}
          <p className="whitespace-pre-line text-sm text-foreground">{a.rationale}</p>
          {recused.size > 0 && (
            <p className="text-xs text-muted-foreground">
              {tx("Recused:")}{" "}
              {d.recusals
                .filter((r) => r.agendaItemId === a.id)
                .map((r) => {
                  const n = d.members.find((m) => m.id === r.memberId)?.fullName ?? "—";
                  return r.kind === "requester"
                    ? `${n} (${tx("requester")})`
                    : `${n} (${r.reason})`;
                })
                .join("; ")}
            </p>
          )}
          {a.voteNote && (
            <p className="text-xs text-muted-foreground">
              {tx("Vote:")} {a.voteNote}
              {a.voteResult ? ` · ${tl(VOTE_RESULT_LABELS[a.voteResult])}` : ""}
            </p>
          )}
          {a.overrideReason && (
            <div className="rounded-lg border border-warning/60 bg-warning/10 p-2 text-sm">
              <StatusBadge tone="warning">{tx("Override of the vote result")}</StatusBadge>
              <p className="mt-1 whitespace-pre-line text-foreground">{a.overrideReason}</p>
            </div>
          )}
          {st !== "none" && <ApplyBadge state={st} />}
          {a.appliedAt && (
            <p className="text-xs text-muted-foreground">
              {tx("Applied {v}", { v: fmtDate(a.appliedAt, true) })}
              {a.appliedChangeEventId
                ? tx("· radar change #{appliedChangeEventId}", {
                    appliedChangeEventId: a.appliedChangeEventId,
                  })
                : ""}
            </p>
          )}
          {canApply && (
            <Button
              className="w-full"
              disabled={busy}
              onClick={async () => {
                if (
                  !(await confirm(
                    tx(
                      'Apply to the radar: {title} — {v}.\nThe change is recorded in the radar history with a reason referencing "{title2}".',
                      { title: a.title, v: radarEffectText(a), title2: d.meeting.title },
                    ),
                    {
                      title: tx("Apply this decision to the radar?"),
                      confirmLabel: tx("Apply to radar"),
                    },
                  ))
                )
                  return;
                await run(
                  () =>
                    apply({
                      data: { id: a.id, expectedRevision: data.technology?.revision ?? null },
                    }),
                  "Applied to the radar",
                );
              }}
            >
              {tx("Apply to radar")}
            </Button>
          )}
          {st === "pending" && !home.canEdit && (
            <p className="text-xs text-muted-foreground">
              {tx("A radar editor applies this change.")}
            </p>
          )}
          {inSession && !a.appliedAt && (
            <Button
              variant="outline"
              className="w-full"
              disabled={busy}
              onClick={async () => {
                if (
                  !(await confirm(
                    tx("Clear this decision so it can be recorded again? Votes are kept."),
                    {
                      title: tx("Change the decision?"),
                      confirmLabel: tx("Clear decision"),
                      reversible: true,
                    },
                  ))
                )
                  return;
                await run(
                  () => decide({ data: { id: a.id, outcome: null, rationale: "" } }),
                  "Decision cleared",
                );
              }}
            >
              {tx("Change decision")}
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}
