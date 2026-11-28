import { Check } from "lucide-react";
import type { GovBoard } from "@/lib/gov.functions";
import type { GovAction, GovMember, MeetingStep } from "@/lib/gov";
import { actionTimeline, decisionsByQuarter, initials } from "@/lib/govcom-parts";
import { Card, OutcomeBadge } from "./ui";

/**
 * Alternative GovCom part views (Settings › Appearance › GovCom parts). Display only: they show
 * the rows the classic views show and call no committee action themselves.
 */

/** Meeting steps as one line with milestone dots that fills up to the current step. */
export function MeetingTrack({ steps, step }: { steps: MeetingStep[]; step: number }) {
  const pct = steps.length > 1 ? (Math.min(step, steps.length - 1) / (steps.length - 1)) * 100 : 0;
  return (
    <div className="px-3 pt-1 pb-2 print:hidden">
      <div className="relative mx-3 h-1 rounded-full bg-muted" aria-hidden="true">
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <ol aria-label="Meeting steps" className="-mt-3 flex justify-between">
        {steps.map((s, i) => (
          <li
            key={s.stage}
            aria-current={i === step ? "step" : undefined}
            className="flex w-16 flex-col items-center gap-1 text-center text-xs"
          >
            <span
              className={`grid size-5 place-items-center rounded-full border-2 bg-card ${
                i < step
                  ? "border-primary bg-primary text-primary-foreground"
                  : i === step
                    ? "border-primary"
                    : "border-border"
              }`}
            >
              {i < step && <Check className="size-3" aria-hidden="true" />}
            </span>
            <span className={i === step ? "font-semibold" : "text-muted-foreground"}>
              {s.label}
              <span className="sr-only">
                {i < step ? " (done)" : i === step ? " (current)" : ""}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const FACE = {
  present: "border-success bg-success/15",
  absent: "border-destructive bg-destructive/10",
  excused: "border-warning bg-warning/15",
  none: "border-dashed border-border bg-muted",
} as const;
const FACE_TEXT = {
  present: "present",
  absent: "absent",
  excused: "excused",
  none: "not set",
} as const;

/** Row of member initials ringed by attendance; the list below stays the place to change it. */
export function AttendanceFaces({
  members,
  attendance,
}: {
  members: GovMember[];
  attendance: { member_id: string; status: "present" | "absent" | "excused" }[];
}) {
  return (
    <ul aria-label="Attendance at a glance" className="mb-3 flex flex-wrap gap-1.5">
      {members.map((m) => {
        const s = attendance.find((a) => a.member_id === m.id)?.status ?? "none";
        return (
          <li key={m.id}>
            <span
              title={`${m.name}: ${FACE_TEXT[s]}`}
              className={`grid size-9 place-items-center rounded-full border-2 text-xs font-semibold ${FACE[s]}`}
            >
              <span aria-hidden="true">{initials(m.name)}</span>
              <span className="sr-only">
                {m.name}: {FACE_TEXT[s]}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Actions as bars from start to due date with progress fill and a today line (text kept). */
export function ExecutionTimeline({
  actions,
  today,
  ownerName,
}: {
  actions: GovAction[];
  today: string;
  ownerName: (id: string | null) => string;
}) {
  const t = actionTimeline(actions, today);
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span>{t.from}</span>
        <span>{t.to}</span>
      </div>
      <ul className="space-y-2">
        {t.rows.map(({ action: a, bar }) => (
          <li
            key={a.id}
            className="grid gap-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-3"
          >
            <span className="text-sm">
              <span className="font-medium [overflow-wrap:anywhere]">{a.title}</span>
              <span className="block text-xs text-muted-foreground">
                {ownerName(a.owner_member) || "No owner"} ·{" "}
                {a.due_on ? `due ${a.due_on}` : "no due date"} · {a.progress}%
                {a.status === "done" ? " · done" : ""}
              </span>
            </span>
            <span className="relative block h-6 rounded-md bg-muted/60" aria-hidden="true">
              <span
                className="absolute inset-y-0 w-px bg-destructive/70"
                style={{ left: `${t.today}%` }}
              />
              {bar && (
                <span
                  className={`absolute inset-y-1 overflow-hidden rounded border ${a.status === "done" ? "border-success/60 bg-success/10" : "border-primary/50 bg-primary/10"}`}
                  style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                >
                  <span
                    className={`block h-full ${a.status === "done" ? "bg-success/50" : "bg-primary/40"}`}
                    style={{ width: `${Math.max(0, Math.min(100, a.progress))}%` }}
                  />
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        The red line is today. Bars run from when the action was added to its due date; the fill is
        its progress.
      </p>
    </div>
  );
}

/** Circular progress (no animation); the number in the middle carries the value. */
export function TargetRing({ value, label }: { value: number | null; label: string }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const r = 22;
  const c = 2 * Math.PI * r;
  const tone =
    value == null
      ? "text-muted-foreground"
      : v >= 100
        ? "text-success"
        : v >= 50
          ? "text-info"
          : "text-warning";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value == null ? "No data yet" : `${v}%`}
      className="relative size-16 shrink-0"
    >
      <svg viewBox="0 0 56 56" className="size-16 -rotate-90" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" className="stroke-muted" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          stroke="currentColor"
          className={tone}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-xs font-semibold tabular-nums">
        {value == null ? "—" : `${v}%`}
      </span>
    </div>
  );
}

/** The last four quarters as columns of decisions with their outcome. */
export function DecisionQuarters({ board }: { board: GovBoard }) {
  const quarters = decisionsByQuarter(board.decisions, board.items);
  if (!quarters.length) return null;
  return (
    <Card title="Decisions by quarter">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {quarters.map((q) => (
          <section key={q.quarter} aria-label={q.quarter} className="rounded-lg bg-muted/40 p-2">
            <h4 className="mb-2 flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
              {q.quarter}
              <span className="tabular-nums">{q.rows.length}</span>
            </h4>
            <ul className="space-y-1.5">
              {q.rows.map(({ decision: d, item }) => (
                <li key={d.id} className="rounded-md border border-border bg-card p-2 text-sm">
                  <span className="block font-medium [overflow-wrap:anywhere]">
                    GOV-{item?.ref} {item?.title}
                  </span>
                  <span className="mt-1 block">
                    <OutcomeBadge outcome={d.outcome} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Card>
  );
}
