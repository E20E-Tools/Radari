import { DecisionQuarters } from "./PartViews";
import { useGovcomParts } from "./use-govcom-parts";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Clock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { GovBoard } from "@/lib/gov.functions";
import {
  CHANNEL_LABEL,
  IMPACT_LABEL,
  OUTCOME_LABEL,
  OUTCOME_TONE,
  daysUntil,
  decisionProgress,
  type GovDecision,
  type ImpactStatus,
} from "@/lib/gov";
import { useGovMutate } from "./query";

const IMPACT_TONE = { achieved: "good", partly: "warn", not_achieved: "bad" } as const;
import { Card, Empty, Field, OutcomeBadge, Progress, Confirm, Pill } from "./ui";
import { fieldClass, fmt, todayIso, useNames, TONE_EDGE } from "./ui-helpers";

/** Decision record (ADR log), applying approvals to the radar, impact reviews and exceptions. */
export function DecisionsTab({ board }: { board: GovBoard }) {
  const [outcome, setOutcome] = useState("");
  const [channel, setChannel] = useState("");
  const [q, setQ] = useState("");
  const items = useMemo(() => new Map(board.items.map((i) => [i.id, i])), [board.items]);
  const list = board.decisions.filter((d) => {
    const i = items.get(d.item_id);
    return (
      (!outcome || d.outcome === outcome) &&
      (!channel || d.channel === channel) &&
      (!q.trim() ||
        `GOV-${i?.ref} ${i?.title} ${d.decision}`.toLowerCase().includes(q.trim().toLowerCase()))
    );
  });
  const quarters = useGovcomParts().decisionQuarters;
  return (
    <div className="space-y-4">
      {quarters && <DecisionQuarters board={board} />}
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Search">
          <input
            className={`${fieldClass} w-56`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field label="Outcome">
          <select
            className={fieldClass}
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
          >
            <option value="">All</option>
            {Object.entries(OUTCOME_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Decided by">
          <select
            className={fieldClass}
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
          >
            <option value="">All</option>
            {Object.entries(CHANNEL_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Link to="/decisions" className="ml-auto text-sm underline">
          Public decision log
        </Link>
      </div>
      {list.length ? (
        <ul className="space-y-3">
          {list.map((d) => (
            <DecisionCard key={d.id} board={board} d={d} />
          ))}
        </ul>
      ) : (
        <Empty title="No decisions match">
          Decisions appear here once the committee records them.
        </Empty>
      )}
      <ExceptionsCard board={board} />
    </div>
  );
}

function DecisionCard({ board, d }: { board: GovBoard; d: GovDecision }) {
  const names = useNames(board);
  const { run, busy } = useGovMutate();
  const acc = board.access;
  const item = board.items.find((i) => i.id === d.item_id);
  const actions = board.actions.filter((a) => a.decision_id === d.id);
  const progress = decisionProgress(actions);
  const approves = d.outcome === "approved" || d.outcome === "approved_with_conditions";
  const [review, setReview] = useState<ImpactStatus>("achieved");
  const [note, setNote] = useState("");
  const [action, setAction] = useState({ title: "", owner: "", due: "" });
  const reviewDue = approves && d.review_on && d.review_on <= todayIso() && !d.impact_status;
  const [reviewing, setReviewing] = useState(false);
  return (
    <li
      className={`rounded-xl border border-l-4 border-border bg-card p-4 shadow-sm ${TONE_EDGE[OUTCOME_TONE[d.outcome]]}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            GOV-{item?.ref} · {fmt(d.decided_at)} · {CHANNEL_LABEL[d.channel]}
            {d.channel !== "fast_track" &&
              ` · ${d.votes_for} for, ${d.votes_against} against, ${d.votes_abstain} abstain`}
            {!d.is_public && " · not public"}
          </p>
          <p className="font-medium">{item?.title}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OutcomeBadge outcome={d.outcome} />
          {approves &&
            (d.applied_at ? (
              <Pill tone="good" icon={CheckCircle2}>
                Applied {fmt(d.applied_at)}
              </Pill>
            ) : (
              <Pill tone="warn" icon={Clock}>
                Not applied yet
              </Pill>
            ))}
          {d.impact_status && (
            <Pill tone={IMPACT_TONE[d.impact_status]}>Impact: {IMPACT_LABEL[d.impact_status]}</Pill>
          )}
          {reviewDue && (
            <Pill tone="warn" icon={Clock}>
              Impact review due
            </Pill>
          )}
        </div>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-base">{d.decision}</p>
      {d.conditions && (
        <p className="mt-1 text-sm">
          <span className="font-medium">Conditions:</span> {d.conditions}{" "}
          {d.condition_expires && (
            <Pill
              tone={
                daysUntil(d.condition_expires) < 0
                  ? "bad"
                  : daysUntil(d.condition_expires) <= 30
                    ? "warn"
                    : "neutral"
              }
            >
              {daysUntil(d.condition_expires) < 0 ? "Ended" : "Until"} {fmt(d.condition_expires)}
            </Pill>
          )}
        </p>
      )}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted-foreground">
          Decision record and follow-up
        </summary>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2">
          {(
            [
              ["Context", d.context],
              ["Options considered", d.options],
              ["Consequences", d.consequences],
            ] as const
          ).map(([k, v]) =>
            v ? (
              <div key={k}>
                <dt className="font-medium">{k}</dt>
                <dd className="whitespace-pre-wrap text-muted-foreground">{v}</dd>
              </div>
            ) : null,
          )}
          {d.review_on && (
            <div>
              <dt className="font-medium">Impact review</dt>
              <dd className="text-muted-foreground">
                {fmt(d.review_on)}
                {d.impact_note && ` — ${d.impact_note}`}
              </dd>
            </div>
          )}
        </dl>
        {approves && (
          <div className="mt-3 space-y-2">
            <p className="font-medium">
              Follow-up actions {progress != null && `· ${progress}% done`}
            </p>
            {progress != null && <Progress value={progress} label="Execution of this decision" />}
            <ul className="space-y-1">
              {actions.map((a) => (
                <li key={a.id}>
                  {a.title} — {names.member(a.owner_member)} ·{" "}
                  {a.status === "done" ? "done" : `${a.progress}%`}
                  {a.due_on && ` · due ${fmt(a.due_on)}`}
                </li>
              ))}
            </ul>
            {acc.canRun && (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="New action">
                  <input
                    className={`${fieldClass} w-64`}
                    maxLength={300}
                    value={action.title}
                    onChange={(e) => setAction({ ...action, title: e.target.value })}
                  />
                </Field>
                <Field label="Owner">
                  <select
                    className={fieldClass}
                    value={action.owner}
                    onChange={(e) => setAction({ ...action, owner: e.target.value })}
                  >
                    <option value="">Not set</option>
                    {board.members
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Due">
                  <input
                    type="date"
                    className={fieldClass}
                    value={action.due}
                    onChange={(e) => setAction({ ...action, due: e.target.value })}
                  />
                </Field>
                <Button
                  size="sm"
                  disabled={busy || action.title.trim().length < 3}
                  onClick={() =>
                    void run(
                      {
                        op: "action_save",
                        id: null,
                        p: {
                          title: action.title.trim(),
                          decision_id: d.id,
                          item_id: d.item_id,
                          owner_member: action.owner,
                          due_on: action.due,
                        },
                      },
                      "Action added",
                    ).then((r) => r !== false && setAction({ title: "", owner: "", due: "" }))
                  }
                >
                  <Plus className="size-4" aria-hidden="true" /> Add
                </Button>
              </div>
            )}
          </div>
        )}
      </details>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        {approves && !d.applied_at && acc.manager && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(
                { op: "decision_apply", id: d.id },
                item?.proposed_ring && item.technology_id
                  ? "Ring change applied to the radar"
                  : "Marked as carried out",
              )
            }
          >
            {item?.proposed_ring && item.technology_id
              ? `Apply: move ${names.tech(item.technology_id)} to ${item.proposed_ring}`
              : "Mark as carried out"}
          </Button>
        )}
        {approves && acc.canRun && d.applied_at && !d.impact_status && !reviewDue && !reviewing && (
          <Button size="sm" variant="ghost" onClick={() => setReviewing(true)}>
            Record the impact
          </Button>
        )}
        {approves && acc.canRun && (reviewDue || (reviewing && !d.impact_status)) && (
          <div
            className={`flex flex-wrap items-end gap-2 rounded-md p-2 ${reviewDue ? "border border-warning/50 bg-warning/5" : ""}`}
          >
            <Field label={reviewDue ? "Impact review is due" : "Record the impact"}>
              <select
                className={fieldClass}
                value={review}
                onChange={(e) => setReview(e.target.value as ImpactStatus)}
              >
                {Object.entries(IMPACT_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Note">
              <input
                className={`${fieldClass} w-64`}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(
                  { op: "decision_review", id: d.id, status: review, note },
                  "Impact review saved",
                )
              }
            >
              Save review
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

function ExceptionsCard({ board }: { board: GovBoard }) {
  const names = useNames(board);
  const { run, busy } = useGovMutate();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    title: "",
    technology_id: "",
    standard: "",
    rationale: "",
    expires_on: "",
    decision_id: "",
  });
  const save = async () => {
    const r = await run({ op: "exception_save", id: null, p: f }, "Exception recorded");
    if (r !== false) {
      setOpen(false);
      setF({
        title: "",
        technology_id: "",
        standard: "",
        rationale: "",
        expires_on: "",
        decision_id: "",
      });
    }
  };
  return (
    <Card
      title="Exceptions to standards"
      action={
        board.access.manager && (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            <Plus className="size-4" aria-hidden="true" /> New exception
          </Button>
        )
      }
    >
      {board.exceptions.length ? (
        <ul className="divide-y divide-border text-sm">
          {board.exceptions.map((e) => {
            const left = daysUntil(e.expires_on);
            const expired = e.status === "active" && left < 0;
            return (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{e.title}</span>
                  {e.technology_id && ` · ${names.tech(e.technology_id)}`}
                  {e.standard && (
                    <span className="block text-xs text-muted-foreground">
                      Standard: {e.standard}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <Pill
                    tone={
                      e.status === "revoked"
                        ? "neutral"
                        : expired
                          ? "bad"
                          : left <= 30
                            ? "warn"
                            : "good"
                    }
                  >
                    {e.status === "revoked"
                      ? "Revoked"
                      : expired
                        ? `Expired ${fmt(e.expires_on)}`
                        : `Until ${fmt(e.expires_on)}`}
                  </Pill>
                  {board.access.manager && e.status === "active" && (
                    <Confirm
                      title={`Revoke “${e.title}”?`}
                      body="The exception ends now and the standard applies again. This cannot be undone; a new exception needs a new decision."
                      confirmLabel="Revoke exception"
                      onConfirm={() =>
                        void run(
                          { op: "exception_save", id: e.id, p: { status: "revoked" } },
                          "Exception revoked",
                        )
                      }
                      trigger={(open) => (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={open}>
                          Revoke
                        </Button>
                      )}
                    />
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty title="No exceptions">
          Approved departures from a standard, each with an end date.
        </Empty>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New exception</DialogTitle>
            <DialogDescription>
              A time-limited permission to depart from a standard.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Field label="Title">
              <input
                className={fieldClass}
                maxLength={200}
                value={f.title}
                onChange={(e) => setF({ ...f, title: e.target.value })}
              />
            </Field>
            <Field label="Technology">
              <select
                className={fieldClass}
                value={f.technology_id}
                onChange={(e) => setF({ ...f, technology_id: e.target.value })}
              >
                <option value="">None</option>
                {board.technologies.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Standard it departs from">
              <input
                className={fieldClass}
                maxLength={500}
                value={f.standard}
                onChange={(e) => setF({ ...f, standard: e.target.value })}
              />
            </Field>
            <Field label="Why">
              <textarea
                className={fieldClass}
                rows={3}
                maxLength={2000}
                value={f.rationale}
                onChange={(e) => setF({ ...f, rationale: e.target.value })}
              />
            </Field>
            <Field label="Decision it comes from">
              <select
                className={fieldClass}
                value={f.decision_id}
                onChange={(e) => setF({ ...f, decision_id: e.target.value })}
              >
                <option value="">None</option>
                {board.decisions.map((d) => {
                  const i = board.items.find((x) => x.id === d.item_id);
                  return (
                    <option key={d.id} value={d.id}>
                      GOV-{i?.ref} {i?.title} ({fmt(d.decided_at)})
                    </option>
                  );
                })}
              </select>
            </Field>
            <Field label="Expires on">
              <input
                type="date"
                className={fieldClass}
                value={f.expires_on}
                onChange={(e) => setF({ ...f, expires_on: e.target.value })}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy || f.title.trim().length < 3 || !f.expires_on}
              onClick={() => void save()}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
