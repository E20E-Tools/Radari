import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Circle, Pencil, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { getGovCirculation, govAiItemSummary, type GovBoard } from "@/lib/gov.functions";
import { ImpactAnalysisCard } from "@/components/ai-tools/ImpactAnalysisCard";
import { loadPublicRelations } from "@/lib/relation-data";
import { RELATION_INFO, type RelationType } from "@/lib/relations";
import {
  GOV_STATUS_LABEL,
  ITEM_KIND_LABEL,
  allowedOutcomes,
  daysUntil,
  dependentsOf,
  dueState,
  latestDecisionByItem,
  needsImpactCheck,
  requirementsProgress,
  tallyText,
  type GovItem,
} from "@/lib/gov";
import { DecisionForm } from "./DecisionForm";
import { decisionPayload } from "./decision-payload";
import { ItemDialog } from "./ItemDialog";
import { useGovMutate } from "./query";
import { Confirm, DuePill, Field, OutcomeBadge, Pill, Progress, RiskPill } from "./ui";
import { fieldClass, fmt, useNames } from "./ui-helpers";

/** Everything about one item, with the next step offered according to its status and the caller's role. */
export function ItemSheet({
  board,
  item,
  onClose,
}: {
  board: GovBoard;
  item: GovItem;
  onClose: () => void;
}) {
  const names = useNames(board);
  const acc = board.access;
  const { run, busy } = useGovMutate();
  const [editing, setEditing] = useState(false);
  const req = requirementsProgress(item.requirements);
  const due = dueState(item);
  const decisions = board.decisions.filter((d) => d.item_id === item.id);
  const latest = latestDecisionByItem(decisions).get(item.id);
  const chairOrAdmin = acc.admin || acc.role === "chair";
  const openMeetings = board.meetings.filter(
    (m) => m.stage === "planned" || m.stage === "prepared",
  );
  const [meeting, setMeeting] = useState(openMeetings[0]?.id ?? "");
  const [days, setDays] = useState(board.settings?.circulation_days ?? 5);
  const [fast, setFast] = useState(false);
  const meetingOf = board.meetings.find((m) => m.id === item.meeting_id);

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>
            GOV-{item.ref} · {item.title}
          </SheetTitle>
          <SheetDescription>
            {ITEM_KIND_LABEL[item.kind]} · {GOV_STATUS_LABEL[item.status]} · submitted{" "}
            {fmt(item.submitted_at)}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5 text-sm">
          <div className="flex flex-wrap gap-2">
            <RiskPill risk={item.risk} />
            {item.fast_track && <Pill tone="info">Fast track</Pill>}
            {due !== "closed" && <DuePill item={item} long />}
            {item.technology_id && (
              <Link
                to="/tech/$itemId"
                params={{ itemId: item.technology_id }}
                className="underline"
              >
                {names.tech(item.technology_id)} ({names.techRing(item.technology_id) || "—"}
                {item.proposed_ring ? ` → ${item.proposed_ring}` : ""})
              </Link>
            )}
            {acc.manager && (item.status === "submitted" || item.status === "in_review") && (
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="size-4" aria-hidden="true" /> Edit
              </Button>
            )}
          </div>

          {item.summary && <p className="whitespace-pre-wrap text-base">{item.summary}</p>}
          {item.presenter_member && (
            <p className="text-muted-foreground">
              Presenter: {names.member(item.presenter_member)}
            </p>
          )}

          <AiSummary item={item} canRun={acc.canRun} />
          {acc.canRun && <ImpactAnalysisCard itemId={item.id} />}

          <section aria-label="Requirements" className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Requirements</h3>
              <span className="text-xs text-muted-foreground">
                {req.done} of {req.total} done
              </span>
            </div>
            <Progress value={req.pct} label="Requirements completed" />
            <ul className="space-y-1">
              {item.requirements.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    disabled={
                      !acc.canRun ||
                      busy ||
                      item.status === "decided" ||
                      item.status === "withdrawn"
                    }
                    onClick={() =>
                      void run({ op: "item_requirement", id: item.id, key: r.key, done: !r.done })
                    }
                    className="flex items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent"
                    aria-pressed={r.done}
                  >
                    {r.done ? (
                      <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                    ) : (
                      <Circle className="size-4 text-muted-foreground" aria-hidden="true" />
                    )}
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {needsImpactCheck(item) && item.technology_id && (
            <ImpactCheck board={board} technologyId={item.technology_id} />
          )}

          {/* Next step by status */}
          <section aria-label="Next step" className="space-y-3 rounded-lg border border-border p-3">
            <h3 className="font-semibold">Next step</h3>
            {item.status === "submitted" && (
              <p className="text-muted-foreground">
                Move the item to review to start preparing it.
              </p>
            )}
            {item.status === "in_review" && !req.complete && (
              <p className="text-muted-foreground">
                Complete the requirements, then schedule it or send it to circulation.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {item.status === "submitted" && acc.manager && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(
                      { op: "item_status", id: item.id, status: "in_review" },
                      "Moved to review",
                    )
                  }
                >
                  Move to review
                </Button>
              )}
              {(item.status === "submitted" || item.status === "in_review") &&
                item.fast_track &&
                chairOrAdmin && (
                  <Button variant="outline" onClick={() => setFast((v) => !v)}>
                    Decide by fast track
                  </Button>
                )}
              {(item.status === "submitted" ||
                item.status === "in_review" ||
                item.status === "scheduled") &&
                acc.manager && (
                  <Confirm
                    title={`Withdraw GOV-${item.ref}?`}
                    body="The item leaves the pipeline and any meeting agenda. A linked request goes back to its reviewers. This cannot be undone."
                    confirmLabel="Withdraw item"
                    onConfirm={() =>
                      void run(
                        { op: "item_status", id: item.id, status: "withdrawn" },
                        "Item withdrawn",
                      )
                    }
                    trigger={(open) => (
                      <Button variant="ghost" disabled={busy} onClick={open}>
                        Withdraw
                      </Button>
                    )}
                  />
                )}
            </div>
            {fast && (
              <DecisionForm
                allowed={["approved", "rejected", "changes_requested"]}
                busy={busy}
                submitLabel="Record the fast-track decision"
                onSubmit={(d) =>
                  void run(
                    { op: "fast_track", item: item.id, p: decisionPayload(d) },
                    "Decision recorded",
                  ).then((r) => r !== false && setFast(false))
                }
              />
            )}
            {item.status === "in_review" && acc.canRun && req.complete && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Field label="Add to a meeting agenda">
                    <select
                      className={fieldClass}
                      value={meeting}
                      onChange={(e) => setMeeting(e.target.value)}
                    >
                      {openMeetings.length ? (
                        openMeetings.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title} · {fmt(m.scheduled_at)}
                          </option>
                        ))
                      ) : (
                        <option value="">No meeting open — plan one in Meetings</option>
                      )}
                    </select>
                  </Field>
                  <Button
                    disabled={busy || !meeting}
                    onClick={() =>
                      void run({ op: "item_schedule", id: item.id, meeting }, "Added to the agenda")
                    }
                  >
                    Schedule
                  </Button>
                </div>
                <div className="space-y-2">
                  <Field
                    label="Or vote by circulation (days)"
                    hint="Members vote remotely; no meeting needed."
                  >
                    <input
                      type="number"
                      min={1}
                      max={60}
                      className={fieldClass}
                      value={days}
                      onChange={(e) =>
                        setDays(Math.min(60, Math.max(1, Number(e.target.value) || 1)))
                      }
                    />
                  </Field>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        { op: "circulation_open", item: item.id, days },
                        "Circulation opened",
                      )
                    }
                  >
                    Open circulation
                  </Button>
                </div>
              </div>
            )}
            {item.status === "scheduled" && meetingOf && (
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  On the agenda of{" "}
                  <Link
                    to="/manage/committee"
                    search={{ tab: "meetings", meeting: meetingOf.id }}
                    className="underline"
                  >
                    {meetingOf.title}
                  </Link>{" "}
                  ({fmt(meetingOf.scheduled_at)}).
                </span>
                {acc.canRun &&
                  (meetingOf.stage === "planned" || meetingOf.stage === "prepared") && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          { op: "item_schedule", id: item.id, meeting: null },
                          "Taken off the agenda",
                        )
                      }
                    >
                      Take off the agenda
                    </Button>
                  )}
              </div>
            )}
            {item.status === "in_circulation" && <CirculationPanel board={board} item={item} />}
            {item.status === "decided" && latest && (
              <p className="flex flex-wrap items-center gap-2">
                <OutcomeBadge outcome={latest.outcome} /> {latest.decision}
                <Link to="/manage/committee" search={{ tab: "decisions" }} className="underline">
                  See the decision record
                </Link>
              </p>
            )}
            {item.status === "withdrawn" && (
              <p className="text-muted-foreground">This item was withdrawn.</p>
            )}
          </section>

          {acc.memberId && item.status !== "decided" && item.status !== "withdrawn" && (
            <RecusalToggle board={board} item={item} memberId={acc.memberId} />
          )}

          {decisions.length > 0 && (
            <section aria-label="Decision history" className="space-y-1">
              <h3 className="font-semibold">History</h3>
              <ul className="space-y-1 text-muted-foreground">
                {decisions.map((d) => (
                  <li key={d.id}>
                    {fmt(d.decided_at)} · <OutcomeBadge outcome={d.outcome} /> · {d.decision}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <ItemDialog board={board} item={item} open={editing} onOpenChange={setEditing} />
      </SheetContent>
    </Sheet>
  );
}

function AiSummary({ item, canRun }: { item: GovItem; canRun: boolean }) {
  const draft = useServerFn(govAiItemSummary);
  const { run, busy } = useGovMutate();
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const generate = async () => {
    setLoading(true);
    try {
      const r = await draft({ data: { id: item.id, requestId: crypto.randomUUID() } });
      if (r.ok) setText(r.text);
      else toast.error(r.error);
    } catch {
      toast.error("The AI briefing could not be generated.");
    } finally {
      setLoading(false);
    }
  };
  if (!item.ai_summary && !canRun) return null;
  return (
    <section
      aria-label="Briefing"
      className="space-y-2 rounded-lg border border-border bg-muted/30 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 font-semibold">
          <Sparkles className="size-4" aria-hidden="true" /> Briefing
        </h3>
        {canRun && text == null && (
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void generate()}>
            {loading ? "Drafting…" : item.ai_summary ? "Draft again" : "Draft with AI"}
          </Button>
        )}
      </div>
      {text != null ? (
        <>
          <textarea
            aria-label="Briefing draft"
            className={fieldClass}
            rows={6}
            maxLength={4000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">AI draft — check it before saving.</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run({ op: "item_ai_summary", id: item.id, text }, "Briefing saved").then(
                  (r) => r !== false && setText(null),
                )
              }
            >
              Save briefing
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setText(null)}>
              Discard
            </Button>
          </div>
        </>
      ) : item.ai_summary ? (
        <p className="whitespace-pre-wrap">{item.ai_summary}</p>
      ) : (
        <p className="text-muted-foreground">No briefing yet.</p>
      )}
    </section>
  );
}

/** Technologies that rely on this one: shown before deciding a move to Hold or a retirement. */
function ImpactCheck({ board, technologyId }: { board: GovBoard; technologyId: string }) {
  const names = useNames(board);
  const q = useQuery({
    queryKey: ["public-relations"],
    queryFn: loadPublicRelations,
    staleTime: 60_000,
  });
  const deps = q.data
    ? dependentsOf(
        technologyId,
        q.data.map((r) => ({ from: r.source, to: r.target, type: r.type as RelationType })),
      )
    : [];
  return (
    <section
      aria-label="Impact on dependent technologies"
      className="space-y-2 rounded-lg border border-warning/45 bg-warning/10 p-3"
    >
      <h3 className="font-semibold">Impact check</h3>
      {q.isPending ? (
        <p className="text-muted-foreground">Checking the dependency map…</p>
      ) : q.data == null ? (
        <p className="text-muted-foreground">The dependency map is not available.</p>
      ) : deps.length ? (
        <>
          <p>
            {deps.length} {deps.length === 1 ? "technology relies" : "technologies rely"} on{" "}
            {names.tech(technologyId)}. Moving it to Hold affects them:
          </p>
          <ul className="space-y-0.5">
            {deps.map((d) => (
              <li key={d.id}>
                {names.tech(d.id)} — {RELATION_INFO[d.via].word}
                {d.depth > 1 ? ` (through ${d.depth - 1} other${d.depth > 2 ? "s" : ""})` : ""}
              </li>
            ))}
          </ul>
          <Link to="/dependencies" className="text-xs underline">
            Open the dependency map
          </Link>
        </>
      ) : (
        <p>Nothing on the dependency map relies on {names.tech(technologyId)}.</p>
      )}
    </section>
  );
}

function CirculationPanel({ board, item }: { board: GovBoard; item: GovItem }) {
  const load = useServerFn(getGovCirculation);
  const names = useNames(board);
  const { run, busy } = useGovMutate();
  const q = useQuery({
    queryKey: ["gov-circulation", item.id],
    queryFn: () => load({ data: { items: [item.id] } }),
  });
  const c = q.data?.circulations[0];
  const tally = q.data?.tallies[item.id] ?? null;
  const mine = q.data?.votes.find((v) => v.member_id === board.access.memberId)?.vote;
  const me = board.members.find((m) => m.id === board.access.memberId);
  const voter = !!me && (me.role === "chair" || me.role === "member");
  return (
    <div className="space-y-3">
      {c && (
        <p>
          Voting closes {fmt(c.closes_at, true)}
          {daysUntil(c.closes_at) < 0
            ? " — the window has ended; the decision can be recorded."
            : "."}
        </p>
      )}
      {tally && <p className="text-muted-foreground">{tallyText(tally)}</p>}
      {voter && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Your vote">
          <span className="font-medium">Your vote:</span>
          {(["approve", "reject", "abstain"] as const).map((v) => (
            <Button
              key={v}
              size="sm"
              variant={mine === v ? "default" : "outline"}
              aria-pressed={mine === v}
              disabled={busy}
              onClick={() => void run({ op: "vote_cast", item: item.id, vote: v }, "Vote recorded")}
            >
              {v === "approve" ? "Approve" : v === "reject" ? "Reject" : "Abstain"}
            </Button>
          ))}
        </div>
      )}
      {board.access.canRun && q.data && (
        <details>
          <summary className="cursor-pointer font-medium">Who has voted</summary>
          <ul className="mt-1 text-muted-foreground">
            {q.data.votes.map((v) => (
              <li key={v.member_id}>
                {names.member(v.member_id)}: {v.vote}
              </li>
            ))}
            {!q.data.votes.length && <li>No votes yet.</li>}
          </ul>
        </details>
      )}
      {board.access.canRun && (
        <details className="rounded-md border border-border p-3">
          <summary className="cursor-pointer font-medium">Record the decision</summary>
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
  );
}

function RecusalToggle({
  board,
  item,
  memberId,
}: {
  board: GovBoard;
  item: GovItem;
  memberId: string;
}) {
  const { run, busy } = useGovMutate();
  const [note, setNote] = useState("");
  const self = board.members.find((m) => m.id === memberId);
  const requester = !!self?.user_id && self.user_id === item.requested_by;
  if (requester)
    return (
      <p className="text-xs text-muted-foreground">
        You requested this item, so you do not vote on it.
      </p>
    );
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">
        Declare a conflict of interest
      </summary>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <input
          aria-label="Reason (optional)"
          placeholder="Reason (optional)"
          className={`${fieldClass} mt-0 max-w-sm`}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void run(
              { op: "recusal_set", item: item.id, member: memberId, on: true, note },
              "You are recused from this item",
            )
          }
        >
          Recuse me
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void run(
              { op: "recusal_set", item: item.id, member: memberId, on: false, note: "" },
              "Recusal withdrawn",
            )
          }
        >
          Withdraw recusal
        </Button>
      </div>
    </details>
  );
}
