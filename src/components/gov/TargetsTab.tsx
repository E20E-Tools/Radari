import { TargetRing } from "./PartViews";
import { useGovcomParts } from "./use-govcom-parts";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getGovMetrics, type GovBoard } from "@/lib/gov.functions";
import {
  METRIC_INFO,
  metricValue,
  quarterOf,
  quarterRange,
  recentQuarters,
  targetProgress,
  type GovTarget,
  type TargetMetric,
} from "@/lib/gov";
import { useGovMutate } from "./query";
import { Card, Confirm, Empty, Field, Pill, Progress, Stat } from "./ui";
import { fieldClass, useNames } from "./ui-helpers";

const STATE_TONE = { met: "good", close: "warn", behind: "bad", no_data: "neutral" } as const;

const STATE_TEXT = {
  met: "Met",
  close: "Close",
  behind: "Behind",
  no_data: "No data yet",
} as const;

/** Quarterly targets measured from the committee's own record. */
export function TargetsTab({ board }: { board: GovBoard }) {
  const names = useNames(board);
  const periods = recentQuarters(6);
  const [period, setPeriod] = useState(quarterOf());
  const load = useServerFn(getGovMetrics);
  const metrics = useQuery({
    queryKey: ["gov-metrics", period],
    queryFn: () => load({ data: quarterRange(period) }),
  });
  const targets = board.targets.filter((t) => t.period === period);
  const [adding, setAdding] = useState(false);
  const rows = targets.map((t) => {
    const value = metrics.data ? metricValue(metrics.data, t.metric, t.manual_value) : null;
    return { t, value, ...targetProgress(t.metric, t.target, value) };
  });
  const met = rows.filter((r) => r.state === "met").length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Field label="Quarter">
          <select className={fieldClass} value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periods.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </Field>
        {board.access.manager && (
          <Button onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
            <Plus className="size-4" aria-hidden="true" /> New target
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Targets this quarter" value={targets.length} />
        <Stat
          label="Met"
          value={`${met} of ${targets.length}`}
          tone={targets.length && met === targets.length ? "good" : "neutral"}
        />
        <Stat
          label="Overall"
          value={
            rows.length
              ? `${Math.round(rows.reduce((s, r) => s + (r.pct ?? 0), 0) / rows.length)}%`
              : "—"
          }
          hint="Average progress towards each target"
        />
      </div>
      {adding && (
        <TargetForm board={board} period={period} target={null} onDone={() => setAdding(false)} />
      )}
      <Card title={`Targets for ${period}`}>
        {rows.length ? (
          <ul className="space-y-4">
            {rows.map(({ t, value, pct, state }) => (
              <TargetRow
                key={t.id}
                board={board}
                t={t}
                value={value}
                pct={pct}
                state={state}
                owner={names.member(t.owner_member)}
              />
            ))}
          </ul>
        ) : (
          <Empty title="No targets for this quarter">
            Set targets such as “decide within 10 days” or “complete 80% of follow-up actions”.
          </Empty>
        )}
      </Card>
    </div>
  );
}

function TargetRow({
  board,
  t,
  value,
  pct,
  state,
  owner,
}: {
  board: GovBoard;
  t: GovTarget;
  value: number | null;
  pct: number | null;
  state: keyof typeof STATE_TEXT;
  owner: string;
}) {
  const info = METRIC_INFO[t.metric];
  const rings = useGovcomParts().targets === "rings";
  const { run, busy } = useGovMutate();
  const [editing, setEditing] = useState(false);
  const show = (v: number | null) =>
    v == null ? "—" : `${v}${info.unit === "%" ? "%" : info.unit ? ` ${info.unit}` : ""}`;
  return (
    <li>
      <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
        <div>
          <p className="font-medium">{t.title}</p>
          <p className="text-xs text-muted-foreground">
            {info.label} · target {info.better === "lower" ? "at most" : "at least"}{" "}
            {show(t.target)} · now {show(value)}
            {t.owner_member && ` · owner ${owner}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Pill tone={STATE_TONE[state]}>{STATE_TEXT[state]}</Pill>
          {board.access.manager && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setEditing((v) => !v)}>
                Edit
              </Button>
              <Confirm
                title={`Delete the target “${t.title}”?`}
                body="The target and its history for this quarter are removed. This cannot be undone."
                confirmLabel="Delete target"
                onConfirm={() => void run({ op: "target_delete", id: t.id }, "Target deleted")}
                trigger={(open) => (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete target ${t.title}`}
                    disabled={busy}
                    onClick={open}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                )}
              />
            </>
          )}
        </div>
      </div>
      <div className="mt-2">
        {rings ? (
          <TargetRing value={pct} label={`Progress towards ${t.title}`} />
        ) : (
          <Progress value={pct} label={`Progress towards ${t.title}`} />
        )}
      </div>
      {editing && (
        <TargetForm board={board} period={t.period} target={t} onDone={() => setEditing(false)} />
      )}
    </li>
  );
}

function TargetForm({
  board,
  period,
  target,
  onDone,
}: {
  board: GovBoard;
  period: string;
  target: GovTarget | null;
  onDone: () => void;
}) {
  const { run, busy } = useGovMutate();
  const [f, setF] = useState({
    title: target?.title ?? "",
    metric: (target?.metric ?? "decision_lead_time") as TargetMetric,
    target: target?.target ?? 10,
    manual_value: target?.manual_value ?? ("" as number | ""),
    owner_member: target?.owner_member ?? "",
  });
  const info = METRIC_INFO[f.metric];
  return (
    <div className="mt-3 grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
      <Field label="Title">
        <input
          className={fieldClass}
          maxLength={200}
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
        />
      </Field>
      <Field label="Measure" hint={info.hint}>
        <select
          className={fieldClass}
          value={f.metric}
          onChange={(e) => setF({ ...f, metric: e.target.value as TargetMetric })}
        >
          {Object.entries(METRIC_INFO).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label={`Target (${info.better === "lower" ? "at most" : "at least"}${info.unit ? `, ${info.unit}` : ""})`}
      >
        <input
          type="number"
          min={0}
          className={fieldClass}
          value={f.target}
          onChange={(e) => setF({ ...f, target: Math.max(0, Number(e.target.value) || 0) })}
        />
      </Field>
      {f.metric === "manual" && (
        <Field label="Current value">
          <input
            type="number"
            min={0}
            className={fieldClass}
            value={f.manual_value}
            onChange={(e) =>
              setF({
                ...f,
                manual_value: e.target.value === "" ? "" : Math.max(0, Number(e.target.value)),
              })
            }
          />
        </Field>
      )}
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
      <div className="flex items-end gap-2 sm:col-span-2">
        <Button
          disabled={busy || f.title.trim().length < 3}
          onClick={() =>
            void run(
              {
                op: "target_save",
                id: target?.id ?? null,
                p: {
                  period,
                  title: f.title.trim(),
                  metric: f.metric,
                  target: f.target,
                  manual_value: f.metric === "manual" ? f.manual_value : "",
                  owner_member: f.owner_member,
                },
              },
              "Target saved",
            ).then((r) => r !== false && onDone())
          }
        >
          Save target
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
