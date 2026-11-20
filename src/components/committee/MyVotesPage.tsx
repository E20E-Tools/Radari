import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { FileText, UserX, Vote as VoteIcon } from "lucide-react";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/analyze/AnalyzePage";
import {
  PROPOSAL_LABELS,
  ROLE_LABELS,
  isActionOverdue,
  ringName,
  type VoteChoice,
} from "@/lib/committee";
import { RECUSAL_MAX, validRecusalReason } from "@/lib/committee-followup";
import {
  castMyCommitteeVote,
  declareCommitteeRecusal,
  withdrawCommitteeRecusal,
  type BallotItem,
} from "@/lib/committee-votes.functions";
import { useI18n } from "@/lib/i18n";
import { committeeBallotQuery, useCommitteeAction } from "./query";
import { ActionBadge, Panel, StatusBadge } from "./ui";
import { fmtDate } from "./format";

const CHOICES: { id: VoteChoice; label: string }[] = [
  { id: "for", label: "For" },
  { id: "against", label: "Against" },
  { id: "abstain", label: "Abstain" },
];

/** A linked committee member's own ballot: open items, their own vote, conflicts and follow-ups. */
export function MyVotesPage() {
  const { tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeBallotQuery());
  const m = data.member;
  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <PageHeading>{tx("My committee votes")}</PageHeading>
      {!m ? (
        <EmptyState
          title={tx("Your account isn't linked to a committee member")}
          body={tx(
            "Committee members vote and declare conflicts of interest here once an administrator links their account in Committee → Members.",
          )}
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {tx("Signed in as committee {role}: {name}. Only your own vote is recorded here.", {
              role: tl(ROLE_LABELS[m.role]),
              name: m.fullName,
            })}
          </p>
          <PackLinks items={data.items} />
          {data.items.length ? (
            <ul className="space-y-3">
              {data.items.map((i) => (
                <BallotCard
                  key={i.id}
                  item={i}
                  canVote={m.role === "chair" || m.role === "member"}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              title={tx("Nothing to vote on")}
              body={tx(
                "Items appear here when a meeting is in review, in session or out for a vote by circulation.",
              )}
            />
          )}
          <Panel
            id="my-follow"
            title={tx("My follow-ups ({length})", { length: data.actions.length })}
          >
            {data.actions.length ? (
              <ul className="space-y-2">
                {data.actions.map((a) => {
                  const overdue = isActionOverdue(a);
                  return (
                    <li
                      key={a.id}
                      className={`flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm ${overdue ? "border-destructive/50 bg-destructive/5" : "border-border"}`}
                    >
                      <span className="min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]">
                        {tl(a.description)}
                        <span className="block text-xs text-muted-foreground">
                          {a.meetingTitle}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {a.dueDate ? fmtDate(a.dueDate) : "—"}
                      </span>
                      <ActionBadge status={a.status} overdue={overdue} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {tx("No open follow-ups assigned to you.")}
              </p>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

/** Pre-read packs for meetings that have items on this ballot (meetings past the Agenda stage). */
function PackLinks({ items }: { items: BallotItem[] }) {
  const { tl, tx } = useI18n();
  const meetings = [
    ...new Map(
      items
        .filter((i) => i.meetingStatus !== "draft")
        .map((i) => [i.meetingId, { id: i.meetingId, title: i.meetingTitle, meetsAt: i.meetsAt }]),
    ).values(),
  ].sort((a, b) => a.meetsAt.localeCompare(b.meetsAt));
  if (!meetings.length) return null;
  return (
    <Panel id="my-packs" title={tx("Pre-read packs")}>
      <ul className="space-y-2">
        {meetings.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {tl(m.title)}
              <span className="block text-xs text-muted-foreground">
                {fmtDate(m.meetsAt, true)}
              </span>
            </span>
            <Button asChild size="sm" variant="outline">
              <Link to="/committee-pack/$meetingId" params={{ meetingId: m.id }}>
                <FileText aria-hidden="true" /> {tx("Open the pre-read pack")}
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function BallotCard({ item: i, canVote }: { item: BallotItem; canVote: boolean }) {
  const { tl, tx } = useI18n();
  const cast = useServerFn(castMyCommitteeVote);
  const declare = useServerFn(declareCommitteeRecusal);
  const withdraw = useServerFn(withdrawCommitteeRecusal);
  const { run, busy } = useCommitteeAction();
  const [declaring, setDeclaring] = useState(false);
  const [reason, setReason] = useState("");
  const ballot = useSuspenseQuery(committeeBallotQuery()).data;
  const memberId = ballot.member?.id ?? "";
  const recused = i.requester || i.declared !== null;
  const open = i.mode === "circulation" || (i.mode === "session" && i.present);
  const votable = canVote && !recused && open;
  const proposal = i.proposal
    ? `${tl(PROPOSAL_LABELS[i.proposal])}${i.proposalRing ? `: ${tl(ringName(i.proposalRing))}` : ""}`
    : tx("No proposal yet");
  return (
    <li className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 font-medium text-foreground [overflow-wrap:anywhere]">
          {tl(i.title)}
        </h2>
        {i.mode === "session" ? (
          <StatusBadge tone="progress">{tx("In session")}</StatusBadge>
        ) : i.mode === "circulation" ? (
          <StatusBadge tone="info">
            {tx("By circulation until {date}", { date: fmtDate(i.deadline, true) })}
          </StatusBadge>
        ) : (
          <StatusBadge tone="neutral">{tx("Upcoming")}</StatusBadge>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {tl(i.meetingTitle)} · {fmtDate(i.meetsAt)}
        {i.currentRing
          ? ` · ${tx("Current ring: {ring}", { ring: tl(ringName(i.currentRing)) })}`
          : ""}
      </p>
      <p className="mt-2 text-sm text-foreground">{proposal}</p>
      {i.proposalNote && (
        <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{i.proposalNote}</p>
      )}

      {recused ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-foreground">
          <UserX aria-hidden="true" className="size-4 text-muted-foreground" />
          {i.requester
            ? tx("You requested this item, so you are recused automatically.")
            : tx("You declared a conflict of interest: {reason}", { reason: i.declared ?? "" })}
          {i.declared !== null && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(
                  () => withdraw({ data: { itemId: i.id, memberId } }),
                  "Declaration withdrawn",
                )
              }
            >
              {tx("Withdraw")}
            </Button>
          )}
        </p>
      ) : canVote ? (
        <div className="mt-3 space-y-2">
          <div
            role="group"
            aria-label={tx("Your vote on {title}", { title: i.title })}
            className="flex flex-wrap gap-2"
          >
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={!votable || busy}
                aria-pressed={i.myVote === c.id}
                onClick={() =>
                  void run(
                    () => cast({ data: { itemId: i.id, vote: i.myVote === c.id ? null : c.id } }),
                    i.myVote === c.id ? "Vote cleared" : "Vote recorded",
                  )
                }
                className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-foreground"
              >
                <VoteIcon aria-hidden="true" className="size-4" /> {tl(c.label)}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {i.myVote
              ? i.castBy === "proxy"
                ? tx("Recorded by the secretary: {vote}.", {
                    vote: tl(
                      i.myVote === "for" ? "For" : i.myVote === "against" ? "Against" : "Abstain",
                    ),
                  })
                : tx("Your vote: {vote}.", {
                    vote: tl(
                      i.myVote === "for" ? "For" : i.myVote === "against" ? "Against" : "Abstain",
                    ),
                  })
              : !open
                ? i.mode === "session"
                  ? tx("You can vote once the secretary marks you present.")
                  : tx("Voting opens when the session starts or a vote by circulation is opened.")
                : tx("You haven't voted yet.")}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">{tx("Your role does not vote.")}</p>
      )}

      {!recused && (
        <div className="mt-3">
          {declaring ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await run(
                  () => declare({ data: { itemId: i.id, memberId, reason } }),
                  "Conflict of interest recorded",
                );
                if (r) {
                  setDeclaring(false);
                  setReason("");
                }
              }}
            >
              <label className="min-w-0 flex-1 text-sm">
                {tx("Reason for the conflict of interest")}
                <Input
                  className="mt-1"
                  maxLength={RECUSAL_MAX}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <Button type="submit" disabled={busy || !validRecusalReason(reason)}>
                {tx("Declare and recuse")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDeclaring(false)}>
                {tx("Cancel")}
              </Button>
            </form>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setDeclaring(true)}>
              <UserX aria-hidden="true" /> {tx("Declare a conflict of interest")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
