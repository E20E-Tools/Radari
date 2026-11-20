import { useI18n } from "@/lib/i18n";
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { MEETING_STATUS, OUTCOME_TONE, type Tone } from "./format";
import {
  ACTION_STATUS_LABELS,
  OUTCOME_LABELS,
  type ActionStatus,
  type MeetingStatus,
  type Outcome,
} from "@/lib/committee";
import { STAGES, stageIndex, type ApplyState, type StageId } from "@/lib/committee-flow";

const TONE: Record<Tone, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  info: "border-info/50 bg-info/10 text-foreground",
  progress: "border-primary/50 bg-primary/10 text-foreground",
  success: "border-success/50 bg-success/15 text-foreground",
  warning: "border-warning/60 bg-warning/15 text-foreground",
  danger: "border-destructive/50 bg-destructive/10 text-foreground",
};
const DOT: Record<Tone, string> = {
  neutral: "bg-muted-foreground",
  info: "bg-info",
  progress: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
};

/** One badge style for every committee status, so colours mean the same thing everywhere. */
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        TONE[tone],
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}

export const MeetingBadge = ({ status }: { status: MeetingStatus }) => {
  const { tl } = useI18n();
  return (
    <StatusBadge tone={MEETING_STATUS[status].tone}>{tl(MEETING_STATUS[status].label)}</StatusBadge>
  );
};
export const OutcomeBadge = ({ outcome }: { outcome: Outcome | null }) => {
  const { tl, tx } = useI18n();
  return outcome ? (
    <StatusBadge tone={OUTCOME_TONE[outcome]}>{tl(OUTCOME_LABELS[outcome])}</StatusBadge>
  ) : (
    <StatusBadge tone="neutral">{tx("Not decided")}</StatusBadge>
  );
};
export const ActionBadge = ({ status, overdue }: { status: ActionStatus; overdue?: boolean }) => {
  const { tl, tx } = useI18n();
  return overdue ? (
    <StatusBadge tone="danger">{tx("Overdue")}</StatusBadge>
  ) : (
    <StatusBadge
      tone={status === "done" ? "success" : status === "in_progress" ? "progress" : "neutral"}
    >
      {tl(ACTION_STATUS_LABELS[status])}
    </StatusBadge>
  );
};
export const ApplyBadge = ({ state }: { state: ApplyState }) => {
  const { tx } = useI18n();
  return state === "applied" ? (
    <StatusBadge tone="success">{tx("Applied to radar")}</StatusBadge>
  ) : state === "pending" ? (
    <StatusBadge tone="warning">{tx("Waiting to apply")}</StatusBadge>
  ) : (
    <StatusBadge tone="neutral">{tx("No radar change")}</StatusBadge>
  );
};

/** Visible workflow: Agenda → Review → Vote & decide → Finalize → Apply to radar → Follow-up. */
export function Stepper({ current }: { current: StageId }) {
  const { tl, tx } = useI18n();
  const at = stageIndex(current);
  return (
    <ol
      aria-label={tx("Meeting stages")}
      className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
    >
      {STAGES.map((s, i) => {
        const done = i < at;
        const now = i === at;
        return (
          <li
            key={s.id}
            aria-current={now ? "step" : undefined}
            className={cn(
              "flex min-w-0 items-center gap-2 rounded-lg border px-2 py-2 text-xs",
              now ? "border-primary bg-primary/10 font-semibold text-foreground" : "border-border",
              done ? "text-foreground" : !now && "text-muted-foreground",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px]",
                done && "border-success bg-success text-success-foreground",
                now && "border-primary bg-primary text-primary-foreground",
              )}
            >
              {done ? <Check className="size-3" /> : i + 1}
            </span>
            <span className="min-w-0 leading-tight">{tl(s.label)}</span>
            <span className="sr-only">
              {done ? tx("(done)") : now ? tx("(current)") : tx("(upcoming)")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function Panel({
  title,
  id,
  actions,
  children,
  className,
}: {
  title: string;
  id: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn("rounded-xl border border-border bg-card p-4 shadow-sm", className)}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 id={id} className="font-display text-base font-semibold text-foreground">
          {title}
        </h2>
        {actions && <div className="ms-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Marks sample members added for owner testing (never emailed or notified). */
export const SampleBadge = () => {
  const { tx } = useI18n();
  return <StatusBadge tone="warning">{tx("Sample")}</StatusBadge>;
};
