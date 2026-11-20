import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { GovBoard } from "@/lib/gov.functions";
import { OUTCOME_LABEL, OUTCOME_TONE, type Outcome } from "@/lib/gov";

export const fieldClass =
  "mt-1 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground aria-[invalid=true]:border-destructive";

export const fmt = (v: string | null | undefined, withTime = false) =>
  v
    ? new Intl.DateTimeFormat(
        "en-GB",
        withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" },
      ).format(new Date(v))
    : "—";

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Member and technology names for display (ids never shown on their own). */
export function useNames(board: GovBoard) {
  const members = new Map(board.members.map((m) => [m.id, m]));
  const tech = new Map(board.technologies.map((t) => [t.id, t]));
  return {
    member: (id: string | null | undefined) =>
      id ? (members.get(id)?.name ?? "Former member") : "—",
    tech: (id: string | null | undefined) => (id ? (tech.get(id)?.name ?? id) : null),
    techRing: (id: string | null | undefined) => (id ? (tech.get(id)?.ring ?? null) : null),
  };
}

export function Stat({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "neutral" | "good" | "warn" | "bad";
}) {
  const ring = {
    neutral: "border-border",
    good: "border-emerald-500/40",
    warn: "border-amber-500/50",
    bad: "border-destructive/50",
  }[tone];
  return (
    <div className={`rounded-xl border bg-card p-4 ${ring}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Accessible progress bar: the value is also given in words. */
export function Progress({ value, label }: { value: number | null; label: string }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const color =
    value == null
      ? "bg-muted"
      : v >= 100
        ? "bg-emerald-500"
        : v >= 60
          ? "bg-primary"
          : "bg-amber-500";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value == null ? "No data yet" : `${v}%`}
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className={`h-full rounded-full ${color}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export function OutcomeBadge({ outcome }: { outcome: Outcome | string }) {
  const tone = OUTCOME_TONE[outcome as Outcome] ?? "neutral";
  const cls = {
    good: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    warn: "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
    bad: "border-destructive/40 bg-destructive/10 text-destructive",
    neutral: "",
  }[tone];
  return (
    <Badge variant="outline" className={cls}>
      {OUTCOME_LABEL[outcome] ?? outcome}
    </Badge>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border p-6 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export function Card({
  title,
  action,
  children,
  id,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} aria-label={title} className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      {children}
      {hint && <span className="mt-1 block text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}
