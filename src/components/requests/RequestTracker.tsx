import {
  AlarmClock,
  CalendarClock,
  Check,
  CircleDot,
  Flag,
  Gavel,
  Hourglass,
  Rocket,
  ScanSearch,
  Send,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { holidaysWithin } from "@/lib/public-holidays";
import { displayStatus } from "@/lib/requests";
import {
  SLA_CHIP_LABEL,
  slaState,
  trackerSteps,
  type SlaChip as Chip,
  type SlaTargets,
  type StepId,
  type TrackStage,
  type TrackStep,
  type TrackedRequest,
} from "@/lib/request-sla";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { STATUS_TONE, type RqTone } from "./request-ui";

const CHIP_TONE: Record<Chip | "waiting", RqTone> = {
  on_track: "approved",
  due_soon: "info",
  overdue: "rejected",
  waiting: "neutral",
};
const CHIP_LABEL: Record<Chip | "waiting", string> = {
  ...SLA_CHIP_LABEL,
  waiting: "Waiting for you",
};

/** On track / Due soon / Overdue for the current stage (nothing once decided). */
export function SlaChip({ r, sla }: { r: TrackedRequest; sla: SlaTargets }) {
  const { tl } = useI18n();
  const s = slaState(r, sla);
  if (!s.chip) return null;
  const Icon = s.chip === "overdue" ? AlarmClock : s.chip === "waiting" ? Hourglass : CalendarClock;
  return (
    <span
      data-sla={s.chip}
      data-rq={CHIP_TONE[s.chip]}
      className="rq-badge inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {tl(CHIP_LABEL[s.chip])}
    </span>
  );
}

const STEP_LABEL: Record<StepId, string> = {
  submitted: "Submitted",
  in_review: "In review",
  committee: "Committee",
  decided: "Decided",
  applied: "Applied to radar",
};
const STEP_ICON: Record<StepId, LucideIcon> = {
  submitted: Send,
  in_review: ScanSearch,
  committee: Users,
  decided: Gavel,
  applied: Rocket,
};
const OUTCOME_LABEL = {
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes requested",
} as const;
const STAGE_LABEL: Record<TrackStage, string> = {
  submitted: "Submitted",
  in_review: "In review",
  committee: "With the committee",
  changes_requested: "Changes requested",
  approved: "Approved",
  rejected: "Rejected",
  applied: "Applied to radar",
  withdrawn: "Withdrawn",
};

/** Tone of a step node: the request's own status hue, red for a rejection, amber when returned. */
function stepTone(step: TrackStep, statusTone: RqTone): RqTone {
  if (step.outcome === "rejected") return "rejected";
  if (step.outcome === "changes_requested") return "info";
  return statusTone;
}

/**
 * Compact journey for list cards: one segment per stage, filled to the current one, plus the
 * "Step 2 of 4 · In review" text so the bar is never the only signal.
 */
export function JourneyRail({ r, className = "" }: { r: TechnologyRequest; className?: string }) {
  const { tx, tl } = useI18n();
  const steps = trackerSteps(r);
  const status = displayStatus(r);
  const withdrawn = status === "withdrawn";
  const at = Math.max(
    0,
    steps.findIndex((s) => s.state === "current"),
  );
  const done = steps.every((s) => s.state === "done");
  const pos = done ? steps.length : at + 1;
  const current = steps[at];
  const label = done
    ? tl(STEP_LABEL.applied)
    : current?.outcome
      ? tl(OUTCOME_LABEL[current.outcome])
      : tl(STEP_LABEL[current?.id ?? "submitted"]);
  return (
    <span data-rq={STATUS_TONE[status]} className={`flex min-w-0 items-center gap-2 ${className}`}>
      <span aria-hidden="true" className="flex w-24 shrink-0 gap-1 sm:w-32">
        {steps.map((s) => (
          <span
            key={s.id}
            data-state={withdrawn ? "upcoming" : s.state}
            className="rq-seg h-1.5 flex-1 rounded-full"
          />
        ))}
      </span>
      <span className="truncate text-xs text-muted-foreground">
        {withdrawn
          ? tx("Stopped")
          : tx("Step {n} of {total} · {stage}", { n: pos, total: steps.length, stage: label })}
      </span>
    </span>
  );
}

/** Stage tracker: journey with a node per stage, then current stage, targets and SLA chip. */
export function RequestTracker({ r, sla }: { r: TrackedRequest; sla: SlaTargets | null }) {
  const { tx, tl, fmtDate } = useI18n();
  const steps = trackerSteps(r);
  const statusTone = STATUS_TONE[displayStatus(r)];
  const s = sla ? slaState(r, sla) : null;
  // Which listed holidays pushed the stage target out ("2 days later for Eid al-Fitr").
  const pushed =
    s?.stageDue && sla?.holidays?.length
      ? holidaysWithin(sla.holidays, s.enteredAt, s.stageDue)
      : [];
  const holidayNote = pushed.length
    ? tx("Includes {list}.", {
        list: pushed
          .map((g) =>
            g.days.length === 1
              ? tx("1 holiday for {name}", { name: g.name })
              : tx("{n} holidays for {name}", { n: g.days.length, name: g.name }),
          )
          .join(", "),
      })
    : null;
  const current = steps.find((x) => x.state === "current");
  const doneCount = steps.filter((x) => x.state === "done").length;
  const pct = Math.min(
    100,
    Math.round(((doneCount + (current ? 0.5 : 0)) / Math.max(1, steps.length)) * 100),
  );
  const status = displayStatus(r);
  // Finished requests say how they ended; a percentage only describes work still moving.
  const progressNote =
    status === "applied"
      ? tx("Complete: applied to the radar")
      : status === "rejected"
        ? tx("Closed: rejected")
        : status === "withdrawn"
          ? tx("Closed: withdrawn")
          : tx("{n}% of the way", { n: pct });
  const daysLeft = s?.decisionDue
    ? Math.ceil((s.decisionDue.getTime() - Date.now()) / 86_400_000)
    : null;
  const fact = "rounded-xl border border-border bg-card/80 p-3";
  return (
    <section
      aria-labelledby="req-progress"
      data-rq={statusTone}
      className="rq-wash space-y-5 rounded-2xl border border-border p-4 shadow-sm sm:p-5"
      data-testid="request-tracker"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="rq-chip grid size-9 place-items-center rounded-xl">
            <Flag className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h3 id="req-progress" className="font-display font-semibold leading-tight">
              {tx("Request progress")}
            </h3>
            <p className="text-xs text-muted-foreground">{progressNote}</p>
          </div>
        </div>
        {sla && <SlaChip r={r} sla={sla} />}
      </div>
      <ol className="grid @lg:auto-cols-fr @lg:grid-flow-col" aria-label={tx("Request stages")}>
        {steps.map((step, i) => {
          const done = step.state === "done";
          const now = step.state === "current";
          const tone = stepTone(step, statusTone);
          const label =
            step.id === "decided" && step.outcome
              ? `${tl(STEP_LABEL.decided)}: ${tl(OUTCOME_LABEL[step.outcome])}`
              : tl(STEP_LABEL[step.id]);
          const Icon =
            step.outcome === "rejected" ? X : done ? Check : now ? STEP_ICON[step.id] : CircleDot;
          return (
            <li
              key={step.id}
              aria-current={now ? "step" : undefined}
              data-rq={tone}
              className="relative flex items-start gap-3 pb-5 last:pb-0 @lg:flex-col @lg:items-center @lg:pb-0 @lg:text-center"
            >
              {i < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  data-state={done ? "done" : "upcoming"}
                  className="rq-seg absolute start-4 top-10 bottom-1 w-1 rounded-full @lg:start-[calc(50%+1.6rem)] @lg:top-4 @lg:bottom-auto @lg:h-1 @lg:w-[calc(100%-3.2rem)]"
                />
              )}
              <span
                aria-hidden="true"
                className={`relative z-10 grid size-9 shrink-0 place-items-center rounded-full border-2 ${
                  done
                    ? "border-transparent bg-[var(--rq)] text-[var(--rq-ink-on-solid)]"
                    : now
                      ? "rq-node-now rq-chip border-[var(--rq)]"
                      : "border-border bg-card text-muted-foreground"
                }`}
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 pt-1 @lg:pt-2">
                <span
                  className={`block text-sm ${now ? "font-semibold" : done ? "font-medium" : "text-muted-foreground"}`}
                >
                  {label}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {step.date ? (
                    <bdi>{fmtDate(step.date)}</bdi>
                  ) : now ? (
                    tx("Current stage")
                  ) : (
                    tx("Not yet")
                  )}
                </span>
                <span className="sr-only">
                  {done ? tx("Completed") : now ? tx("Current stage") : tx("Upcoming")}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      {s && (
        <dl className="grid gap-2 text-sm @md:grid-cols-2 @3xl:grid-cols-4">
          <div className={fact}>
            <dt className="text-xs text-muted-foreground">{tx("Current stage")}</dt>
            <dd className="mt-0.5 font-semibold">{tl(STAGE_LABEL[s.stage])}</dd>
          </div>
          <div className={fact}>
            <dt className="text-xs text-muted-foreground">{tx("In this stage since")}</dt>
            <dd className="mt-0.5 font-semibold">
              <bdi>{fmtDate(s.enteredAt)}</bdi>
            </dd>
          </div>
          {s.stageDue && current?.id !== "decided" && (
            <div className={fact}>
              <dt className="text-xs text-muted-foreground">{tx("Stage target")}</dt>
              <dd className="mt-0.5 font-semibold">
                <bdi>{fmtDate(s.stageDue.toISOString())}</bdi>
                {holidayNote && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {holidayNote}
                  </span>
                )}
              </dd>
            </div>
          )}
          <div className={fact}>
            <dt className="text-xs text-muted-foreground">{tx("Expected decision")}</dt>
            <dd className="mt-0.5 font-semibold">
              {s.decisionDue ? (
                <>
                  <bdi>{fmtDate(s.decisionDue.toISOString())}</bdi>
                  {daysLeft !== null && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {daysLeft > 1
                        ? tx("in {n} days", { n: daysLeft })
                        : daysLeft === 1
                          ? tx("tomorrow")
                          : daysLeft === 0
                            ? tx("today")
                            : tx("{n} days late", { n: -daysLeft })}
                    </span>
                  )}
                </>
              ) : s.chip === "waiting" ? (
                tx("After you reply")
              ) : (
                tx("Decided")
              )}
            </dd>
          </div>
        </dl>
      )}
      {sla && (
        <p className="text-xs text-muted-foreground">
          {tx(
            "Targets count working days (Sunday–Thursday, Riyadh time, excluding public holidays).",
          )}
        </p>
      )}
    </section>
  );
}
