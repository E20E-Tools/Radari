import { ExecutionTimeline } from "./PartViews";
import { useGovcomParts } from "./use-govcom-parts";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GovBoard } from "@/lib/gov.functions";
import {
  ACTION_STATUS_LABEL,
  actionState,
  decisionProgress,
  type ActionStatus,
  type GovAction,
} from "@/lib/gov";
import { useGovMutate } from "./query";
import { Card, Empty, Field, OutcomeBadge, Progress, Stat, Confirm, Pill, type Tone } from "./ui";
import { fieldClass, fmt, todayIso, useNames } from "./ui-helpers";

const STATE_TONE: Record<keyof typeof STATE_LABEL, Tone> = {
  late: "bad",
  due_soon: "warn",
  on_track: "info",
  done: "good",
  cancelled: "neutral",
};

const STATE_LABEL = {
  late: "Overdue",
  due_soon: "Due this week",
  on_track: "On track",
  done: "Done",
  cancelled: "Cancelled",
} as const;

/** Follow-up actions from decisions: owners, deadlines and % done; the execution rate of each decision. */
export function ExecutionTab({ board }: { board: GovBoard }) {
  const names = useNames(board);
  const today = todayIso();
  const [filter, setFilter] = useState<"open" | "late" | "done" | "all">("open");
  const [owner, setOwner] = useState("");
  const [adding, setAdding] = useState(false);
  const parts = useGovcomParts();
  const live = board.actions.filter((a) => a.status !== "cancelled");
  const late = live.filter((a) => actionState(a, today) === "late");
  const done = live.filter((a) => a.status === "done");
  const list = board.actions.filter((a) => {
    const s = actionState(a, today);
    const okFilter =
      filter === "all" ||
      (filter === "done"
        ? s === "done"
        : filter === "late"
          ? s === "late"
          : s !== "done" && s !== "cancelled");
    return okFilter && (!owner || a.owner_member === owner);
  });
  const decisions = board.decisions
    .filter((d) => board.actions.some((a) => a.decision_id === d.id))
    .map((d) => ({
      d,
      pct: decisionProgress(board.actions.filter((a) => a.decision_id === d.id)),
    }));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat
          label="Execution rate"
          value={live.length ? `${Math.round((done.length / live.length) * 100)}%` : "—"}
          hint={`${done.length} of ${live.length} done`}
        />
        <Stat label="Overdue" value={late.length} tone={late.length ? "bad" : "good"} />
        <Stat
          label="Average progress"
          value={decisionProgress(live) == null ? "—" : `${decisionProgress(live)}%`}
        />
        <Stat
          label="Owners"
          value={new Set(live.map((a) => a.owner_member).filter(Boolean)).size}
        />
      </div>
      {parts.execution === "timeline" && list.length > 0 && (
        <Card title="Timeline">
          <ExecutionTimeline actions={list} today={today} ownerName={names.member} />
        </Card>
      )}
      <Card
        title="Actions"
        action={
          board.access.canRun && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAdding((v) => !v)}
              aria-expanded={adding}
            >
              <Plus className="size-4" aria-hidden="true" /> New action
            </Button>
          )
        }
      >
        {adding && <NewAction board={board} onDone={() => setAdding(false)} />}
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <div role="group" aria-label="Show" className="flex gap-1">
            {(["open", "late", "done", "all"] as const).map((f) => (
              <Button
                key={f}
                size="sm"
                variant={filter === f ? "default" : "outline"}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {f === "open" ? "Open" : f === "late" ? "Overdue" : f === "done" ? "Done" : "All"}
              </Button>
            ))}
          </div>
          <Field label="Owner">
            <select className={fieldClass} value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Everyone</option>
              {board.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {list.length ? (
          <ul className="divide-y divide-border">
            {list.map((a) => (
              <ActionRow key={a.id} board={board} a={a} ownerName={names.member(a.owner_member)} />
            ))}
          </ul>
        ) : (
          <Empty title="No actions here" />
        )}
      </Card>
      <Card title="Execution by decision">
        {decisions.length ? (
          <ul className="space-y-3">
            {decisions.map(({ d, pct }) => {
              const i = board.items.find((x) => x.id === d.item_id);
              return (
                <li key={d.id} className="text-sm">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <OutcomeBadge outcome={d.outcome} /> GOV-{i?.ref} {i?.title}
                    </span>
                    <span className="tabular-nums">{pct == null ? "—" : `${pct}%`}</span>
                  </div>
                  <Progress value={pct} label={`Execution of GOV-${i?.ref}`} />
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty title="No follow-up actions yet">
            Add actions to approved decisions in the Decisions screen.
          </Empty>
        )}
      </Card>
    </div>
  );
}

function ActionRow({ board, a, ownerName }: { board: GovBoard; a: GovAction; ownerName: string }) {
  const { run, busy } = useGovMutate();
  const acc = board.access;
  const state = actionState(a);
  const canUpdate = acc.canRun || (acc.memberId != null && a.owner_member === acc.memberId);
  const item = a.item_id ? board.items.find((i) => i.id === a.item_id) : null;
  const [progress, setProgress] = useState(a.progress);
  return (
    <li className="grid gap-2 py-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
      <div>
        <p className="font-medium">{a.title}</p>
        <p className="text-xs text-muted-foreground">
          {ownerName} · {a.due_on ? `due ${fmt(a.due_on)}` : "no due date"}
          {item && ` · GOV-${item.ref}`}
        </p>
        <p className="mt-1">
          <Pill tone={STATE_TONE[state]}>{STATE_LABEL[state]}</Pill>
        </p>
        <div className="mt-2 max-w-sm">
          <Progress
            value={a.status === "done" ? 100 : a.progress}
            label={`Progress of ${a.title}`}
          />
        </div>
      </div>
      {canUpdate && a.status !== "done" && a.status !== "cancelled" ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs">
            <span className="sr-only">Progress</span>
            <input
              type="range"
              min={0}
              max={100}
              step={10}
              value={progress}
              onChange={(e) => setProgress(Number(e.target.value))}
              aria-valuetext={`${progress}%`}
            />
            <span className="w-9 tabular-nums">{progress}%</span>
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || progress === a.progress}
            onClick={() =>
              void run(
                { op: "action_progress", id: a.id, progress, status: null },
                "Progress saved",
              )
            }
          >
            Save
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(
                { op: "action_progress", id: a.id, progress: 100, status: "done" },
                "Action done",
              )
            }
          >
            Done
          </Button>
          {acc.canRun && (
            <Confirm
              title={`Cancel “${a.title}”?`}
              body="The action stops counting towards execution. This cannot be undone; add a new action if the work resumes."
              confirmLabel="Cancel action"
              onConfirm={() =>
                void run(
                  { op: "action_progress", id: a.id, progress: null, status: "cancelled" },
                  "Action cancelled",
                )
              }
              trigger={(open) => (
                <Button size="sm" variant="ghost" disabled={busy} onClick={open}>
                  Cancel
                </Button>
              )}
            />
          )}
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">
          {ACTION_STATUS_LABEL[a.status as ActionStatus]}
          {a.done_at && ` ${fmt(a.done_at)}`}
        </span>
      )}
    </li>
  );
}

function NewAction({ board, onDone }: { board: GovBoard; onDone: () => void }) {
  const { run, busy } = useGovMutate();
  const [f, setF] = useState({ title: "", owner_member: "", due_on: "", decision_id: "" });
  return (
    <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-border p-3">
      <Field label="Action">
        <input
          className={`${fieldClass} w-64`}
          maxLength={300}
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
        />
      </Field>
      <Field label="Owner">
        <select
          className={fieldClass}
          value={f.owner_member}
          onChange={(e) => setF({ ...f, owner_member: e.target.value })}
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
          value={f.due_on}
          onChange={(e) => setF({ ...f, due_on: e.target.value })}
        />
      </Field>
      <Field label="Decision">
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
                GOV-{i?.ref} {i?.title}
              </option>
            );
          })}
        </select>
      </Field>
      <Button
        disabled={busy || f.title.trim().length < 3}
        onClick={() => {
          const d = board.decisions.find((x) => x.id === f.decision_id);
          void run(
            {
              op: "action_save",
              id: null,
              p: { ...f, title: f.title.trim(), item_id: d?.item_id ?? "" },
            },
            "Action added",
          ).then((r) => r !== false && onDone());
        }}
      >
        Add action
      </Button>
    </div>
  );
}
