import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { UserX, Vote as VoteIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { type MeetingDetail } from "@/lib/committee";
import {
  CIRCULATION_MAX_DAYS,
  CIRCULATION_MIN_DAYS,
  RECUSAL_MAX,
  validRecusalReason,
} from "@/lib/committee-followup";
import { type CommitteeItemPage } from "@/lib/committee-agenda.functions";
import {
  cancelCommitteeCirculation,
  declareCommitteeRecusal,
  openCommitteeCirculation,
  withdrawCommitteeRecusal,
} from "@/lib/committee-votes.functions";
import { useCommitteeAction } from "./query";
import { Panel, StatusBadge } from "./ui";
import { field, fmtDate } from "./format";

/** Opens a vote by circulation (1-14 days) so linked members vote from their own accounts. */
export function OpenCirculation({ itemId, disabled }: { itemId: string; disabled: boolean }) {
  const { tx } = useI18n();
  const open = useServerFn(openCommitteeCirculation);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [days, setDays] = useState(5);
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-border p-3 text-sm">
      {confirmationDialog}
      <p className="font-medium text-foreground">{tx("Vote by circulation")}</p>
      <p className="text-xs text-muted-foreground">
        {tx(
          "Linked voting members vote from their own account until the deadline. The outcome is recorded once everyone linked has voted or the deadline passes, if enough votes were cast to reach quorum.",
        )}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          {tx("Deadline (days)")}
          <select
            className={`${field} w-24`}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {Array.from(
              { length: CIRCULATION_MAX_DAYS - CIRCULATION_MIN_DAYS + 1 },
              (_, i) => i + CIRCULATION_MIN_DAYS,
            ).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          disabled={busy || disabled}
          onClick={async () => {
            if (
              !(await confirm(
                tx(
                  "Open a vote by circulation for {days} day(s)? The session can't open until it is decided or cancelled.",
                  { days },
                ),
                {
                  title: tx("Open vote by circulation?"),
                  confirmLabel: tx("Open vote"),
                  reversible: true,
                },
              ))
            )
              return;
            await run(() => open({ data: { itemId, days } }), "Vote by circulation opened");
          }}
        >
          <VoteIcon aria-hidden="true" /> {tx("Open vote by circulation")}
        </Button>
      </div>
      {disabled && (
        <p className="text-xs text-muted-foreground">
          {tx("Set the proposal first, and clear any votes already recorded.")}
        </p>
      )}
    </div>
  );
}

export function CirculationStatus({
  itemId,
  circ,
  phase,
}: {
  itemId: string;
  circ: NonNullable<MeetingDetail["circulations"][string]>;
  phase: "voting" | "ready" | "no_quorum";
}) {
  const { tx } = useI18n();
  const cancel = useServerFn(cancelCommitteeCirculation);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  return (
    <div
      className="mb-4 space-y-2 rounded-lg border border-info/50 bg-info/10 p-3 text-sm"
      role="status"
    >
      {confirmationDialog}
      <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
        <VoteIcon aria-hidden="true" className="size-4" /> {tx("Vote by circulation")}
        <StatusBadge
          tone={phase === "ready" ? "success" : phase === "no_quorum" ? "warning" : "info"}
        >
          {phase === "ready"
            ? tx("Ready to record")
            : phase === "no_quorum"
              ? tx("Quorum not reached")
              : tx("Voting open")}
        </StatusBadge>
      </p>
      <p className="text-foreground">
        {tx("Deadline: {date}", { date: fmtDate(circ.deadline, true) })}
      </p>
      <p className="text-foreground">
        {tx(
          "Votes cast: {cast} of {eligible} voting members ({required} needed for quorum). Linked members voted: {lv} of {linked}.",
          {
            cast: circ.cast,
            eligible: circ.eligible,
            required: circ.required,
            lv: circ.linkedVoted,
            linked: circ.linked,
          },
        )}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          if (
            !(await confirm(
              tx("Cancel this vote by circulation? Votes cast so far are discarded."),
              {
                title: tx("Cancel the circulation?"),
                confirmLabel: tx("Cancel circulation"),
              },
            ))
          )
            return;
          await run(() => cancel({ data: { itemId } }), "Circulation cancelled");
        }}
      >
        {tx("Cancel circulation")}
      </Button>
    </div>
  );
}

/** Conflicts of interest on this item: declared recusals and the automatic requester recusal. */
export function ConflictsPanel({ data }: { data: CommitteeItemPage }) {
  const { tx } = useI18n();
  const { item: a, detail: d } = data;
  const declare = useServerFn(declareCommitteeRecusal);
  const withdraw = useServerFn(withdrawCommitteeRecusal);
  const { run, busy } = useCommitteeAction();
  const [member, setMember] = useState("");
  const [reason, setReason] = useState("");
  const rows = d.recusals.filter((r) => r.agendaItemId === a.id);
  const recused = new Set(rows.map((r) => r.memberId));
  const nameOf = (id: string) => d.members.find((m) => m.id === id)?.fullName ?? "—";
  const open = !a.outcome && d.meeting.status !== "finalized";
  const candidates = d.members.filter((m) => m.active && !recused.has(m.id));
  return (
    <Panel id="it-conflicts" title={tx("Conflicts of interest")}>
      {rows.length ? (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.memberId} className="flex flex-wrap items-center gap-2 text-sm">
              <UserX aria-hidden="true" className="size-4 text-muted-foreground" />
              <span className="min-w-0 flex-1 text-foreground">
                {nameOf(r.memberId)}
                <span className="block text-xs text-muted-foreground">
                  {r.kind === "requester"
                    ? tx("Recused automatically: requested this item")
                    : r.reason}
                </span>
              </span>
              {open && r.kind === "declared" && (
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
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{tx("No conflicts of interest declared.")}</p>
      )}
      {open && (
        <form
          className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(
              () => declare({ data: { itemId: a.id, memberId: member, reason } }),
              "Conflict of interest recorded",
            );
            if (r) {
              setMember("");
              setReason("");
            }
          }}
        >
          <label className="text-sm">
            {tx("Member")}
            <select className={field} value={member} onChange={(e) => setMember(e.target.value)}>
              <option value="">{tx("Choose a member")}</option>
              {candidates.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {tx("Reason")}
            <Input
              className="mt-1"
              maxLength={RECUSAL_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <Button
            type="submit"
            variant="outline"
            disabled={busy || !member || !validRecusalReason(reason)}
          >
            {tx("Record recusal")}
          </Button>
          <p className="text-xs text-muted-foreground sm:col-span-3">
            {tx(
              "A recused member does not vote on this item and is left out of its quorum and tally; any vote already cast is removed.",
            )}
          </p>
        </form>
      )}
    </Panel>
  );
}
