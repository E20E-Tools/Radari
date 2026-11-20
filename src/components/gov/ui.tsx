import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Clock, ShieldAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button-variants";
import type { GovBoard } from "@/lib/gov.functions";
import {
  OUTCOME_LABEL,
  OUTCOME_TONE,
  RISK_LABEL,
  daysUntil,
  dueState,
  type GovItem,
  type Outcome,
  type Risk,
} from "@/lib/gov";

// Committee design layer (design guide): one soft-pill palette on the app's semantic tokens
// (success / warning / destructive / info / muted). Light-mode text uses darker shades of the
// same hues so every pill passes WCAG AA (≥ 5.9:1 measured on the card colour); dark mode uses
// the theme tokens directly (≥ 5.5:1). State is never shown by colour alone: pills carry text.

export type Tone = "good" | "warn" | "bad" | "info" | "neutral";

const PILL: Record<Tone, string> = {
  good: "border-success/35 bg-success/12 text-[oklch(0.45_0.12_155)] dark:text-success",
  warn: "border-warning/45 bg-warning/15 text-[oklch(0.45_0.1_75)] dark:text-warning",
  bad: "border-destructive/35 bg-destructive/10 text-[oklch(0.48_0.19_27)] dark:text-destructive",
  info: "border-info/35 bg-info/10 text-[oklch(0.45_0.11_240)] dark:text-info",
  neutral: "border-border bg-muted text-muted-foreground",
};

/** Bar and accent colours per tone (decorative; the text next to them carries the meaning). */
export const TONE_BAR: Record<Tone, string> = {
  good: "bg-success",
  warn: "bg-warning",
  bad: "bg-destructive",
  info: "bg-info",
  neutral: "bg-muted-foreground/40",
};

export const TONE_EDGE: Record<Tone, string> = {
  good: "border-l-success",
  warn: "border-l-warning",
  bad: "border-l-destructive",
  info: "border-l-info",
  neutral: "border-l-border",
};

export function Pill({
  tone = "neutral",
  icon: Icon,
  children,
  className = "",
}: {
  tone?: Tone;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${PILL[tone]} ${className}`}
    >
      {Icon && <Icon className="size-3" aria-hidden="true" />}
      {children}
    </span>
  );
}

export const fieldClass =
  "mt-1 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground aria-[invalid=true]:border-destructive";

/** Date-only for date fields; time only for real event times (meetings). */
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

/** KPI tile in the same style as the Analyze pages' Kpi (font, shadow, tone dot). */
export function Stat({
  label,
  value,
  hint,
  tone = "neutral",
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
  icon?: LucideIcon;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {Icon ? (
          <Icon className="size-3.5" aria-hidden="true" />
        ) : (
          <span className={`size-2 rounded-full ${TONE_BAR[tone]}`} aria-hidden="true" />
        )}
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-foreground">
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Accessible progress bar: the value is also given in words. Colour follows the semantic mapping. */
export function Progress({ value, label }: { value: number | null; label: string }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const tone: Tone = value == null ? "neutral" : v >= 100 ? "good" : v >= 50 ? "info" : "warn";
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
      <div className={`h-full rounded-full ${TONE_BAR[tone]}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export function OutcomeBadge({ outcome }: { outcome: Outcome | string }) {
  const tone = OUTCOME_TONE[outcome as Outcome] ?? "neutral";
  return <Pill tone={tone}>{OUTCOME_LABEL[outcome] ?? outcome}</Pill>;
}

/** Deadline of an open item: late (red), due within 3 days (amber) or days left (grey). */
export function DuePill({
  item,
  long = false,
}: {
  item: Pick<GovItem, "due_at" | "status">;
  long?: boolean;
}) {
  const due = dueState(item);
  if (due === "closed") return null;
  const d = daysUntil(item.due_at);
  if (due === "late")
    return (
      <Pill tone="bad" icon={AlertTriangle}>
        {-d} {-d === 1 ? "day" : "days"} late
      </Pill>
    );
  return (
    <Pill tone={due === "soon" ? "warn" : "neutral"} icon={Clock}>
      {long ? `Decide by ${fmt(item.due_at)}` : `${d} ${d === 1 ? "day" : "days"} left`}
    </Pill>
  );
}

export function RiskPill({ risk }: { risk: Risk }) {
  return (
    <Pill tone={risk === "high" ? "bad" : risk === "medium" ? "warn" : "good"} icon={ShieldAlert}>
      {RISK_LABEL[risk]} risk
    </Pill>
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

/** Shown instead of an empty view when a read fails, so a failure never looks like "no data". */
export function LoadError({ what, onRetry }: { what: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/35 bg-destructive/10 p-3 text-sm text-[oklch(0.48_0.19_27)] dark:text-destructive"
    >
      <AlertTriangle className="size-4" aria-hidden="true" />
      <span>{what} could not be loaded.</span>
      {onRetry && (
        <button type="button" className="underline" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** Card in the same style as the Analyze pages' AnalyzeCard. */
export function Card({
  title,
  description,
  action,
  children,
  id,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold text-card-foreground">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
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

/**
 * Destructive actions always confirm first: a warning dialog with a danger-coloured confirm
 * button. `trigger` receives the function that opens the dialog.
 */
export function Confirm({
  title,
  body,
  confirmLabel,
  onConfirm,
  trigger,
  danger = true,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  trigger: (open: () => void) => ReactNode;
  /** Warning icon and red confirm button (default); false for a safe, reversible confirm. */
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {trigger(() => setOpen(true))}
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              {danger && <AlertTriangle className="size-5 text-destructive" aria-hidden="true" />}
              {title}
            </AlertDialogTitle>
            <AlertDialogDescription>{body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: danger ? "destructive" : "default" })}
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Segmented choice (attendance, votes): the pressed option shows its tone, the rest stay quiet. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: { value: T; label: string; tone: Tone }[];
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <span role="group" aria-label={label} className="inline-flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${
            value === o.value
              ? PILL[o.tone]
              : "border-border text-muted-foreground hover:bg-accent disabled:hover:bg-transparent"
          }`}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}
