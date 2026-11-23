import { AlarmClock, Check, Circle, Hourglass } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { holidaysWithin } from "@/lib/public-holidays";
import {
  SLA_CHIP_LABEL,
  slaState,
  trackerSteps,
  type SlaChip as Chip,
  type SlaTargets,
  type StepId,
  type TrackStage,
  type TrackedRequest,
} from "@/lib/request-sla";

const CHIP_TONE: Record<Chip | "waiting", string> = {
  on_track: "border-success/50 bg-success/10 text-foreground",
  due_soon: "border-warning/60 bg-warning/15 text-foreground",
  overdue: "border-destructive/60 bg-destructive/10 text-foreground",
  waiting: "border-border bg-muted text-muted-foreground",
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
  return (
    <span
      data-sla={s.chip}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${CHIP_TONE[s.chip]}`}
    >
      {s.chip === "overdue" ? (
        <AlarmClock className="size-3" aria-hidden="true" />
      ) : s.chip === "waiting" ? (
        <Hourglass className="size-3" aria-hidden="true" />
      ) : null}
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

/** Stage tracker: stepper plus current stage, stage start, expected decision and SLA chip. */
export function RequestTracker({ r, sla }: { r: TrackedRequest; sla: SlaTargets | null }) {
  const { tx, tl, fmtDate } = useI18n();
  const steps = trackerSteps(r);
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
  return (
    <section
      aria-labelledby="req-progress"
      className="space-y-4 rounded-xl border border-border bg-card p-4"
      data-testid="request-tracker"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="req-progress" className="font-semibold">
          {tx("Request progress")}
        </h3>
        {sla && <SlaChip r={r} sla={sla} />}
      </div>
      <ol className="grid gap-3 sm:auto-cols-fr sm:grid-flow-col" aria-label={tx("Request stages")}>
        {steps.map((step, i) => {
          const done = step.state === "done";
          const now = step.state === "current";
          const label =
            step.id === "decided" && step.outcome
              ? `${tl(STEP_LABEL.decided)}: ${tl(OUTCOME_LABEL[step.outcome])}`
              : tl(STEP_LABEL[step.id]);
          return (
            <li
              key={step.id}
              aria-current={now ? "step" : undefined}
              className="relative flex items-start gap-2 sm:flex-col sm:items-center sm:text-center"
            >
              {i < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`absolute hidden h-0.5 sm:block sm:top-3.5 sm:start-[calc(50%+1rem)] sm:w-[calc(100%-2rem)] ${done ? "bg-primary" : "bg-border"}`}
                />
              )}
              <span
                aria-hidden="true"
                className={`grid size-7 shrink-0 place-items-center rounded-full border-2 ${
                  done
                    ? "border-primary bg-primary text-primary-foreground"
                    : now
                      ? step.outcome === "rejected"
                        ? "border-destructive bg-destructive/10 text-destructive"
                        : "border-primary bg-background text-primary"
                      : "border-border bg-background text-muted-foreground"
                }`}
              >
                {done ? <Check className="size-4" /> : <Circle className="size-2.5 fill-current" />}
              </span>
              <span className="min-w-0">
                <span className={`block text-sm ${now ? "font-semibold" : ""}`}>{label}</span>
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
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">{tx("Current stage")}</dt>
          <dd>{tl(STAGE_LABEL[s.stage])}</dd>
          <dt className="text-muted-foreground">{tx("In this stage since")}</dt>
          <dd>
            <bdi>{fmtDate(s.enteredAt)}</bdi>
          </dd>
          {s.stageDue && current?.id !== "decided" && (
            <>
              <dt className="text-muted-foreground">{tx("Stage target")}</dt>
              <dd>
                <bdi>{fmtDate(s.stageDue.toISOString())}</bdi>
                {holidayNote && (
                  <span className="block text-xs text-muted-foreground">{holidayNote}</span>
                )}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">{tx("Expected decision")}</dt>
          <dd>
            {s.decisionDue ? (
              <bdi>{fmtDate(s.decisionDue.toISOString())}</bdi>
            ) : s.chip === "waiting" ? (
              tx("After you reply")
            ) : (
              tx("Decided")
            )}
          </dd>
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
