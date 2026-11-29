import type { LucideIcon } from "lucide-react";
import {
  AlarmClock,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Inbox,
  Layers,
  Rocket,
  Timer,
  Undo2,
  XCircle,
} from "lucide-react";
import { Card } from "@/components/gov/ui";
import { REQUEST_KINDS, type DisplayStatus, type RequestStats } from "@/lib/requests";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { useI18n } from "@/lib/i18n";
import { KIND_ICON } from "./request-ui";
import { RowStatus } from "./RequestBits";
import { STATUS_ICON, STATUS_TONE, type RqTone } from "./request-ui";

export type OverviewFilter = DisplayStatus | "open" | "all";

/** Pipeline stages, left to right; each count is exactly what its queue filter shows. */
const PIPELINE: { label: string; statuses: DisplayStatus[]; filter: OverviewFilter }[] = [
  { label: "Submitted", statuses: ["submitted"], filter: "submitted" },
  { label: "In review", statuses: ["in_review"], filter: "in_review" },
  { label: "Needs info", statuses: ["needs_info"], filter: "needs_info" },
  { label: "With committee", statuses: ["with_committee"], filter: "with_committee" },
  { label: "Ready to apply", statuses: ["approved"], filter: "approved" },
  { label: "Applied", statuses: ["applied"], filter: "applied" },
];

/** Request figures at a glance; every tile opens the queue filtered to the matching requests. */
export function RequestsOverview({
  stats,
  counts,
  attention,
  onFilter,
  onOpen,
}: {
  stats: RequestStats;
  counts: Record<DisplayStatus, number>;
  attention: TechnologyRequest[];
  onFilter: (f: OverviewFilter) => void;
  onOpen: (id: string) => void;
}) {
  const { tx, tl, fmtDate } = useI18n();
  const tiles: {
    label: string;
    value: string | number;
    hint: string;
    icon: LucideIcon;
    tone: RqTone;
    filter?: OverviewFilter;
  }[] = [
    {
      label: tx("All requests"),
      value: stats.total,
      hint: tx("{n} withdrawn", { n: stats.withdrawn }),
      icon: Layers,
      tone: "submitted",
      filter: "all",
    },
    {
      label: tx("Awaiting decision"),
      value: stats.awaiting,
      hint: stats.overdue
        ? tx("{n} past the review deadline", { n: stats.overdue })
        : tx("None overdue"),
      icon: Inbox,
      tone: stats.overdue ? "rejected" : "review",
      filter: "open",
    },
    {
      label: tx("Returned to requester"),
      value: stats.returned,
      hint: tx("Waiting for missing information"),
      icon: Undo2,
      tone: "info",
      filter: "needs_info",
    },
    {
      label: tx("Approved"),
      value: stats.approved,
      // The approval rate belongs to the approved tile; the rejected tile states its own share.
      hint:
        stats.approvalRate === null
          ? tx("{n} applied to the radar", { n: stats.applied })
          : tx("{n} applied · {r}% of decisions", { n: stats.applied, r: stats.approvalRate }),
      icon: CheckCircle2,
      tone: "approved",
      filter: "approved",
    },
    {
      label: tx("Rejected"),
      value: stats.rejected,
      hint:
        stats.approvalRate === null
          ? tx("No decisions yet")
          : tx("{n}% of decisions", { n: 100 - stats.approvalRate }),
      icon: XCircle,
      tone: "rejected",
      filter: "rejected",
    },
    {
      label: tx("Time to decide"),
      value: stats.medianDays === null ? "—" : tx("{n} d", { n: stats.medianDays }),
      hint: tx("Median, submission to decision"),
      icon: Timer,
      tone: "decided",
    },
  ];
  const stages = PIPELINE.map((p) => ({
    ...p,
    n: p.statuses.reduce((sum, s) => sum + (counts[s] ?? 0), 0),
  }));
  const stageMax = Math.max(1, ...stages.map((s) => s.n));
  const kindMax = Math.max(1, ...Object.values(stats.byKind));
  const monthMax = Math.max(1, ...stats.months.map((m) => m.count));
  return (
    <div className="space-y-5">
      <section
        aria-labelledby="rq-pipeline"
        className="rq-hero space-y-4 rounded-3xl border border-border p-4 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="rq-pipeline" className="font-display text-lg font-semibold">
              {tx("Request pipeline")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {tx("Where every request is right now. Pick a stage to open those requests.")}
            </p>
          </div>
          {stats.overdue > 0 && (
            <button
              type="button"
              data-rq="rejected"
              onClick={() => onFilter("open")}
              className="rq-badge inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
            >
              <AlarmClock className="size-4" aria-hidden="true" />
              {tx("{n} past the review deadline", { n: stats.overdue })}
            </button>
          )}
        </div>
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 lg:gap-4">
          {stages.map((st, i) => {
            const lead = st.statuses[0]!;
            const Icon = STATUS_ICON[lead];
            return (
              <li
                key={st.label}
                data-rq={STATUS_TONE[lead]}
                className="rq-rise relative"
                style={{ ["--i" as string]: i }}
              >
                <button
                  type="button"
                  onClick={() => onFilter(st.filter)}
                  aria-label={tx("{stage}: {n}. Show these requests", {
                    stage: tl(st.label),
                    n: st.n,
                  })}
                  className="rq-lift rq-hover flex h-full w-full flex-col gap-3 rounded-2xl border border-border bg-card/90 p-3 text-start focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="rq-chip grid size-9 place-items-center rounded-xl">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-medium text-muted-foreground tabular-nums">
                      {i + 1}/{stages.length}
                    </span>
                  </span>
                  <span>
                    <span className="block font-display text-3xl font-semibold leading-none tabular-nums">
                      {st.n}
                    </span>
                    <span className="mt-1 block text-sm font-medium">{tl(st.label)}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="block h-1.5 overflow-hidden rounded-full bg-muted"
                  >
                    <span
                      className="rq-dot rq-grow block h-full rounded-full"
                      style={{ width: `${Math.max(st.n ? 8 : 0, (st.n / stageMax) * 100)}%` }}
                    />
                  </span>
                </button>
                {i < stages.length - 1 && (
                  <ArrowRight
                    aria-hidden="true"
                    className="absolute top-1/2 -right-3.5 z-10 hidden size-3 -translate-y-1/2 text-muted-foreground lg:block"
                  />
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t, i) => {
          const body = (
            <>
              <span className="rq-chip grid size-10 place-items-center rounded-xl">
                <t.icon className="size-5" aria-hidden="true" />
              </span>
              <span className="mt-3 block font-display text-3xl font-semibold tabular-nums text-foreground">
                {t.value}
              </span>
              <span className="block text-sm font-medium text-foreground">{t.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{t.hint}</span>
            </>
          );
          const cls =
            "rq-edge rq-wash block h-full w-full rounded-2xl border border-border p-4 ps-5 text-start shadow-sm";
          return (
            <li
              key={t.label}
              data-rq={t.tone}
              className="rq-rise"
              style={{ ["--i" as string]: i + 6 }}
            >
              {t.filter ? (
                <button
                  type="button"
                  onClick={() => onFilter(t.filter!)}
                  className={`${cls} rq-lift rq-hover focus-visible:outline-2 focus-visible:outline-primary`}
                  aria-label={`${t.label}: ${t.value}. ${tx("Show these requests")}`}
                >
                  {body}
                </button>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card
          title={tx("Needs your attention")}
          description={tx("Overdue first, then the oldest waiting.")}
        >
          {attention.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              {tx("Nothing is waiting for a decision.")}
            </p>
          ) : (
            <ul className="space-y-2">
              {attention.map((r, i) => {
                const Icon = KIND_ICON[r.kind];
                return (
                  <li key={r.id} className="rq-rise" style={{ ["--i" as string]: i }}>
                    <button
                      type="button"
                      onClick={() => onOpen(r.id)}
                      className="rq-lift flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-start hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">
                          {r.payload.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {r.payload.requesterName} · {fmtDate(r.created_at)}
                        </span>
                      </span>
                      <RowStatus r={r} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="grid gap-4">
          <Card title={tx("By request type")}>
            <ul className="space-y-3">
              {REQUEST_KINDS.map((k) => {
                const Icon = KIND_ICON[k.id];
                const n = stats.byKind[k.id];
                return (
                  <li key={k.id} className="text-sm">
                    <span className="mb-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <Icon className="size-3.5 text-muted-foreground" aria-hidden />
                        {tl(k.title)}
                      </span>
                      <span className="font-semibold tabular-nums">{n}</span>
                    </span>
                    <span className="block h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span
                        className="rq-grow block h-full rounded-full bg-gradient-to-r from-primary/60 to-primary"
                        style={{ width: `${(n / kindMax) * 100}%` }}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card title={tx("New requests per month")}>
            <div
              className="flex h-32 items-end gap-2"
              role="img"
              aria-label={stats.months.map((m) => `${m.key}: ${m.count}`).join(", ")}
            >
              {stats.months.map((m) => (
                <div
                  key={m.key}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                >
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {m.count}
                  </span>
                  <span
                    className="rq-grow w-full max-w-9 rounded-t-lg bg-gradient-to-t from-primary/55 to-primary"
                    style={{ height: `${Math.max(4, (m.count / monthMax) * 80)}px` }}
                  />
                  <span className="text-xs text-muted-foreground">
                    {fmtDate(`${m.key}-15T00:00:00Z`, { month: "short" })}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock3 className="size-3.5" aria-hidden /> {tx("Figures update as requests change.")}
        </span>
        <span className="inline-flex items-center gap-1">
          <AlarmClock className="size-3.5" aria-hidden />{" "}
          {tx("Deadlines follow the response-time targets in Settings.")}
        </span>
        <span className="inline-flex items-center gap-1">
          <Rocket className="size-3.5" aria-hidden />{" "}
          {tx("Approved requests change the radar only after “Apply to radar”.")}
        </span>
      </p>
    </div>
  );
}
