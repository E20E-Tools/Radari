import { riyadhToday } from "@/lib/riyadh-date";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, ListChecks, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import type { RadarItem } from "@/lib/radar-types";
import {
  EVENT_LABEL,
  percentComplete,
  planHealth,
  stepState,
  type PlanHealth,
  type StepState,
  type TrackedPlan,
} from "@/lib/exit-plan-tracking";
import {
  getExitPlan,
  openExitPlan,
  saveExitPlan,
  saveExitPlanStep,
} from "@/lib/exit-plan-tracking.functions";

const HEALTH: Record<PlanHealth, { label: string; tone: string }> = {
  overdue: { label: "Overdue", tone: "bg-destructive/15 text-destructive" },
  attention: { label: "Needs attention", tone: "bg-warning/15 text-foreground" },
  on_track: { label: "On track", tone: "bg-primary/10 text-foreground" },
  finished: { label: "Finished", tone: "bg-primary/15 text-foreground" },
  cancelled: { label: "Cancelled", tone: "bg-muted text-foreground" },
};
const STEP: Record<StepState, string> = {
  done: "Done",
  overdue: "Overdue",
  due_soon: "Due this week",
  open: "Open",
};

/**
 * Exit plan for a technology on Hold: owner, replacement, target date, steps with due dates and
 * a percent complete worked out from the steps. Writes go through the permission-checked
 * database functions; this panel never decides who may edit.
 */
export function ExitPlanPanel({ item }: { item: RadarItem }) {
  const { fmtDate } = useI18n();
  const { items } = useRadarStore();
  const qc = useQueryClient();
  const load = useServerFn(getExitPlan);
  const key = ["exit-plan", item.id];
  const q = useQuery({ queryKey: key, queryFn: () => load({ data: { itemId: item.id } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const open = useServerFn(openExitPlan);
  const savePlan = useServerFn(saveExitPlan);
  const saveStep = useServerFn(saveExitPlanStep);
  const onError = (e: unknown) => {
    toast.error(e instanceof Error ? e.message : "The exit plan could not be saved.");
    void refresh();
  };
  const openM = useMutation({
    mutationFn: () =>
      open({ data: { itemId: item.id, reason: "Opened from the technology page" } }),
    onSuccess: refresh,
    onError,
  });
  const planM = useMutation({
    mutationFn: (v: { plan: TrackedPlan; patch: Record<string, string>; reason: string }) =>
      savePlan({
        data: { planId: v.plan.id, revision: v.plan.revision, patch: v.patch, reason: v.reason },
      }),
    onSuccess: refresh,
    onError,
  });
  const stepM = useMutation({
    mutationFn: (v: {
      plan: TrackedPlan;
      stepId: string | null;
      patch: { title?: string; due_date?: string; done?: boolean; remove?: true };
    }) =>
      saveStep({
        data: { planId: v.plan.id, stepId: v.stepId, revision: v.plan.revision, patch: v.patch },
      }),
    onSuccess: refresh,
    onError,
  });
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [showLog, setShowLog] = useState(false);

  if (q.isError)
    return <p className="text-sm text-destructive">The exit plan could not be loaded.</p>;
  if (!q.data) return <p className="text-sm text-muted-foreground">Loading exit plan…</p>;
  if (q.data.pending)
    return (
      <p className="text-sm text-muted-foreground">
        Exit plan tracking is installed in the app but waiting for its database update.
      </p>
    );
  if (q.data.denied) return null;
  const plan = q.data.plan;
  if (!plan) {
    if (item.ring !== "hold") return null;
    return (
      <section aria-labelledby="exit-plan-title" className="space-y-2 rounded-xl border p-4">
        <h3 id="exit-plan-title" className="font-semibold">
          Exit plan
        </h3>
        <p className="text-sm text-muted-foreground">
          This technology is on Hold but has no exit plan yet.
        </p>
        <Button size="sm" onClick={() => openM.mutate()} disabled={openM.isPending}>
          Open exit plan
        </Button>
      </section>
    );
  }
  const today = riyadhToday();
  const pct = percentComplete(plan.steps);
  const health = planHealth(plan, today);
  const replacementName = plan.replacement_id
    ? (items.find((i) => i.id === plan.replacement_id)?.name ?? plan.replacement_id)
    : null;
  const active = plan.status === "active";
  const busy = planM.isPending || stepM.isPending;
  const others = items.filter((i) => i.id !== item.id && i.ring !== "hold");
  return (
    <section
      aria-labelledby="exit-plan-title"
      className="space-y-4 rounded-xl border border-border bg-card p-4 text-sm"
      data-testid="exit-plan"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="exit-plan-title" className="flex items-center gap-2 font-semibold">
          <ListChecks className="size-4 text-muted-foreground" aria-hidden />
          Exit plan
        </h3>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${HEALTH[health].tone}`}>
          {HEALTH[health].label}
        </span>
      </div>
      <dl className="grid gap-2 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Owner</dt>
          <dd>{plan.owner_label ?? "No owner yet"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Replacement</dt>
          <dd>{replacementName ?? "Not chosen"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Target date</dt>
          <dd>{plan.target_date ? fmtDate(plan.target_date) : "Not set"}</dd>
        </div>
      </dl>
      <div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Complete</span>
          <span className="font-medium tabular-nums">
            {pct === null ? "No steps yet" : `${pct}%`}
          </span>
        </div>
        <div
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Exit plan complete"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? 0}
        >
          <div className="h-full bg-primary" style={{ width: `${pct ?? 0}%` }} />
        </div>
      </div>

      <ol className="divide-y divide-border">
        {plan.steps.map((s) => {
          const state = stepState(s, today);
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
              <input
                type="checkbox"
                className="size-6 accent-primary"
                checked={!!s.done_at}
                disabled={!plan.can_edit || !active || busy}
                aria-label={`Mark "${s.title}" ${s.done_at ? "not done" : "done"}`}
                onChange={(e) =>
                  stepM.mutate({ plan, stepId: s.id, patch: { done: e.target.checked } })
                }
              />
              <span
                className={`min-w-0 flex-1 ${s.done_at ? "line-through text-muted-foreground" : ""}`}
              >
                {s.title}
              </span>
              {s.due_date && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <CalendarClock className="size-3.5" aria-hidden />
                  {fmtDate(s.due_date)}
                </span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${state === "overdue" ? "bg-destructive/15 text-destructive" : "bg-muted"}`}
              >
                {STEP[state]}
              </span>
              {plan.can_edit && active && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  disabled={busy}
                  aria-label={`Remove step "${s.title}"`}
                  onClick={() => stepM.mutate({ plan, stepId: s.id, patch: { remove: true } })}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          );
        })}
        {!plan.steps.length && (
          <li className="py-2 text-muted-foreground">No steps yet. Add the first one below.</li>
        )}
      </ol>

      {plan.can_edit && active && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            stepM.mutate(
              { plan, stepId: null, patch: { title: title.trim(), due_date: due } },
              {
                onSuccess: () => {
                  setTitle("");
                  setDue("");
                },
              },
            );
          }}
        >
          <label className="min-w-48 flex-1 space-y-1">
            <span className="text-xs text-muted-foreground">New step</span>
            <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Due date</span>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <Button type="submit" size="sm" disabled={busy || !title.trim()}>
            Add step
          </Button>
        </form>
      )}

      {plan.can_edit && (
        <PlanDetailsForm
          key={plan.revision}
          plan={plan}
          options={others}
          busy={busy}
          onSave={(patch, reason) => planM.mutate({ plan, patch, reason })}
        />
      )}

      <div>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={showLog}
          onClick={() => setShowLog((v) => !v)}
        >
          {showLog ? "Hide history" : `Show history (${plan.events.length})`}
        </Button>
        {showLog && (
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {plan.events.map((e) => (
              <li key={e.id}>
                {fmtDate(e.created_at)} · {EVENT_LABEL[e.kind] ?? e.kind}
                {e.actor_label ? ` · ${e.actor_label}` : ""}
                {e.reason ? ` — ${e.reason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function PlanDetailsForm({
  plan,
  options,
  busy,
  onSave,
}: {
  plan: TrackedPlan;
  options: RadarItem[];
  busy: boolean;
  onSave: (patch: Record<string, string>, reason: string) => void;
}) {
  const [replacement, setReplacement] = useState(plan.replacement_id ?? "");
  const [target, setTarget] = useState(plan.target_date ?? "");
  const [status, setStatus] = useState(plan.status);
  const [reason, setReason] = useState("");
  const patch: Record<string, string> = {};
  if (replacement !== (plan.replacement_id ?? "")) patch["replacement_id"] = replacement;
  if (target !== (plan.target_date ?? "")) patch["target_date"] = target;
  if (status !== plan.status) patch["status"] = status;
  const changed = Object.keys(patch).length > 0;
  const needsReason = status === "cancelled" && plan.status !== "cancelled";
  return (
    <form
      className="grid gap-2 border-t border-border pt-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) onSave(patch, reason.trim());
      }}
    >
      <label className="space-y-1">
        <span className="text-xs text-muted-foreground">Replacement technology</span>
        <select
          className="h-9 w-full rounded-md border border-input bg-background px-2"
          value={replacement}
          onChange={(e) => setReplacement(e.target.value)}
        >
          <option value="">Not chosen</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1">
        <span className="text-xs text-muted-foreground">Target date</span>
        <Input type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
      </label>
      <label className="space-y-1">
        <span className="text-xs text-muted-foreground">Status</span>
        <select
          className="h-9 w-full rounded-md border border-input bg-background px-2"
          value={status}
          onChange={(e) => setStatus(e.target.value as TrackedPlan["status"])}
        >
          <option value="active">Active</option>
          <option value="completed">Completed</option>
          {(plan.can_manage || plan.status === "cancelled") && (
            <option value="cancelled">Cancelled</option>
          )}
        </select>
      </label>
      <label className="space-y-1">
        <span className="text-xs text-muted-foreground">
          Reason{needsReason ? " (required to cancel)" : " (optional)"}
        </span>
        <Input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="sm:col-span-2">
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={busy || !changed || (needsReason && reason.trim().length < 5)}
        >
          Save plan details
        </Button>
      </div>
    </form>
  );
}
