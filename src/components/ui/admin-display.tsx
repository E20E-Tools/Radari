import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small display pieces for admin and analysis pages (metrics bar, change badge, status badge,
 * partition bar, filter chip, empty state, timeline). Patterns taken from the 21st.dev
 * shortlist and rebuilt on the app's own tokens; meaning never rests on colour alone.
 */

export type Tone = "neutral" | "success" | "warning" | "danger" | "info";

const TONE: Record<Tone, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  success: "border-success/40 bg-success/10 text-foreground",
  warning: "border-warning/50 bg-warning/15 text-foreground",
  danger: "border-destructive/50 bg-destructive/10 text-foreground",
  info: "border-info/40 bg-info/10 text-foreground",
};
const DOT: Record<Tone, string> = {
  neutral: "bg-muted-foreground",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  info: "bg-info",
};

/** Pill with a tone dot and a text label (the label carries the meaning). */
export function StatusBadge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-tone={tone}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}

/** Change against an earlier period: arrow plus signed text, tone says whether it is good. */
export function DeltaBadge({
  value,
  label,
  good,
}: {
  value: number;
  /** Text after the number, e.g. "moved in · 90 days". */
  label: string;
  /** Whether this direction is good; omitted = neutral. */
  good?: boolean;
}) {
  const tone: Tone = good === undefined || value === 0 ? "neutral" : good ? "success" : "danger";
  const arrow = value > 0 ? "↑" : value < 0 ? "↓" : "→";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return (
    <span
      data-tone={tone}
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium",
        TONE[tone],
      )}
    >
      <span aria-hidden="true">{arrow}</span>
      {`${sign}${Math.abs(value)} ${label}`}
    </span>
  );
}

export type Stat = { label: ReactNode; value: ReactNode; extra?: ReactNode; marker?: string };

/** One bordered row of figures with dividers; wraps to two columns on phones. */
export function StatBar({ stats, label }: { stats: Stat[]; label: string }) {
  return (
    <dl
      aria-label={label}
      className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]"
    >
      {stats.map((s, i) => (
        <div
          key={i}
          className="flex flex-col gap-1 border-border p-4 [&:not(:last-child)]:border-e max-sm:[&:nth-child(2n)]:border-e-0 max-sm:[&:nth-child(n+3)]:border-t"
        >
          <dt className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            {s.marker && (
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full"
                style={{ backgroundColor: s.marker }}
              />
            )}
            {s.label}
          </dt>
          <dd className="m-0 font-display text-2xl font-semibold">{s.value}</dd>
          {s.extra && <dd className="m-0">{s.extra}</dd>}
        </div>
      ))}
    </dl>
  );
}

export type Part = { key: string; label: string; value: number; color: string };

/** Horizontal bar split into proportional parts; read out as text, drawn for sighted users. */
export function PartitionBar({
  title,
  parts,
  summary,
}: {
  title: string;
  parts: Part[];
  summary?: string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const text = `${title}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{title}</span>
        {summary && <span className="text-xs text-muted-foreground">{summary}</span>}
      </div>
      <div
        role="img"
        aria-label={text}
        className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted"
      >
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => (
              <span
                key={p.key}
                className="h-full"
                style={{ flex: `${p.value} 1 0`, backgroundColor: p.color }}
              />
            ))}
      </div>
    </div>
  );
}

/** Active filter as a removable chip ("Ring: Adopt ×"). */
export function FilterChip({
  name,
  value,
  onRemove,
}: {
  name: string;
  value: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center rounded-md border border-dashed border-border bg-card ps-2.5 text-xs">
      <span className="text-muted-foreground">{name}:</span>
      <span className="ms-1 font-medium">{value}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter ${name}: ${value}`}
        className="ms-0.5 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

/** Empty list or no results: icon, heading, one line and the next useful actions. */
export function EmptyState({
  icon,
  title,
  children,
  actions,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center",
        className,
      )}
    >
      {icon && (
        <span
          aria-hidden="true"
          className="mb-1 inline-flex size-11 items-center justify-center rounded-xl bg-accent text-primary"
        >
          {icon}
        </span>
      )}
      <p className="font-display text-base font-semibold text-foreground">{title}</p>
      {children && <p className="max-w-md text-sm text-muted-foreground">{children}</p>}
      {actions && <div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

export type TimelineEvent = {
  key: string;
  title: ReactNode;
  detail?: ReactNode;
  when: string;
  color?: string;
};

/** Vertical list of dated events joined by a line. */
export function Timeline({ events, label }: { events: TimelineEvent[]; label: string }) {
  return (
    <ol aria-label={label} className="m-0 list-none p-0">
      {events.map((e, i) => (
        <li key={e.key} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-3">
          <span className="flex flex-col items-center" aria-hidden="true">
            <span
              className="mt-1.5 size-2.5 rounded-full border-2 bg-card"
              style={{ borderColor: e.color ?? "var(--primary)" }}
            />
            {i < events.length - 1 && <span className="mt-1 w-0.5 flex-1 bg-border" />}
          </span>
          <div className="min-w-0 pb-4 text-sm">
            <div className="font-medium text-foreground">{e.title}</div>
            {e.detail && <div className="text-xs text-muted-foreground">{e.detail}</div>}
          </div>
          <span className="pt-0.5 text-xs whitespace-nowrap text-muted-foreground">{e.when}</span>
        </li>
      ))}
    </ol>
  );
}
