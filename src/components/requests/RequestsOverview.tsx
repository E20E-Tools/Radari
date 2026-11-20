import type { LucideIcon } from "lucide-react";
import {
  AlarmClock,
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

type Tone = "neutral" | "info" | "warn" | "good" | "bad";
const TONE: Record<Tone, string> = {
  neutral: "text-primary bg-primary/10",
  info: "text-[oklch(0.45_0.12_250)] bg-[oklch(0.6_0.12_250/0.12)] dark:text-[oklch(0.8_0.1_250)]",
  warn: "text-[oklch(0.48_0.12_70)] bg-warning/15 dark:text-warning",
  good: "text-[oklch(0.45_0.12_155)] bg-success/15 dark:text-success",
  bad: "text-destructive bg-destructive/10",
};

export type OverviewFilter = DisplayStatus | "open" | "all";

/** Request figures at a glance; every tile opens the queue filtered to the matching requests. */
export function RequestsOverview({
  stats,
  attention,
  onFilter,
  onOpen,
}: {
  stats: RequestStats;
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
    tone: Tone;
    filter?: OverviewFilter;
  }[] = [
    {
      label: tx("All requests"),
      value: stats.total,
      hint: tx("{n} withdrawn", { n: stats.withdrawn }),
      icon: Layers,
      tone: "neutral",
      filter: "all",
    },
    {
      label: tx("Awaiting decision"),
      value: stats.awaiting,
      hint: stats.overdue
        ? tx("{n} past the review deadline", { n: stats.overdue })
        : tx("None overdue"),
      icon: Inbox,
      tone: stats.overdue ? "warn" : "info",
      filter: "open",
    },
    {
      label: tx("Returned to requester"),
      value: stats.returned,
      hint: tx("Waiting for missing information"),
      icon: Undo2,
      tone: "warn",
      filter: "needs_info",
    },
    {
      label: tx("Approved"),
      value: stats.approved,
      hint: tx("{n} applied to the radar", { n: stats.applied }),
      icon: CheckCircle2,
      tone: "good",
      filter: "approved",
    },
    {
      label: tx("Rejected"),
      value: stats.rejected,
      hint:
        stats.approvalRate === null
          ? tx("No decisions yet")
          : tx("{n}% approval rate", { n: stats.approvalRate }),
      icon: XCircle,
      tone: "bad",
      filter: "rejected",
    },
    {
      label: tx("Time to decide"),
      value: stats.medianDays === null ? "—" : tx("{n} d", { n: stats.medianDays }),
      hint: tx("Median, submission to decision"),
      icon: Timer,
      tone: "neutral",
    },
  ];
  const kindMax = Math.max(1, ...Object.values(stats.byKind));
  const monthMax = Math.max(1, ...stats.months.map((m) => m.count));
  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t) => {
          const body = (
            <>
              <span className={`grid size-9 place-items-center rounded-lg ${TONE[t.tone]}`}>
                <t.icon className="size-4" aria-hidden="true" />
              </span>
              <span className="mt-3 block font-display text-2xl font-semibold tabular-nums text-foreground">
                {t.value}
              </span>
              <span className="block text-sm font-medium text-foreground">{t.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{t.hint}</span>
            </>
          );
          const cls =
            "block h-full w-full rounded-xl border border-border bg-card p-4 text-start shadow-sm";
          return (
            <li key={t.label}>
              {t.filter ? (
                <button
                  type="button"
                  onClick={() => onFilter(t.filter!)}
                  className={`${cls} transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary`}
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
            <ul className="divide-y divide-border">
              {attention.map((r) => {
                const Icon = KIND_ICON[r.kind];
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(r.id)}
                      className="flex w-full items-center gap-3 rounded-lg px-1 py-2.5 text-start hover:bg-muted/50"
                    >
                      <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.payload.name}</span>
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
            <ul className="space-y-2.5">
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
                      <span className="tabular-nums text-muted-foreground">{n}</span>
                    </span>
                    <span className="block h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span
                        className="block h-full rounded-full bg-primary"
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
              className="flex h-28 items-end gap-2"
              role="img"
              aria-label={stats.months.map((m) => `${m.key}: ${m.count}`).join(", ")}
            >
              {stats.months.map((m) => (
                <div
                  key={m.key}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                >
                  <span className="text-xs tabular-nums text-muted-foreground">{m.count}</span>
                  <span
                    className="w-full max-w-8 rounded-t-md bg-primary/80"
                    style={{ height: `${Math.max(4, (m.count / monthMax) * 72)}px` }}
                  />
                  <span className="text-[11px] text-muted-foreground">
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
