import { useState } from "react";
import { Clock, ListFilter as FilterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FilterChip } from "@/components/ui/admin-display";
import { useI18n } from "@/lib/i18n";
import {
  REQUEST_KINDS,
  STATUS_LABEL,
  kindTitle,
  type DisplayStatus,
  type ListFilter,
} from "@/lib/requests";
import { BOARD_COLUMNS, boardColumns, inboxGroups, waitingDays } from "@/lib/request-queue-views";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { RowStatus } from "./RequestBits";
import { STATUS_ICON, STATUS_TONE } from "./request-ui";
import { displayStatus } from "@/lib/requests";
import { KIND_ICON } from "./request-ui";

const CLOSED = new Set(["applied", "rejected", "withdrawn"]);

/**
 * "Waited N days" with a warning tone from a week on; the text carries the meaning. Closed
 * requests (applied, rejected, withdrawn) wait on nobody, so they show nothing.
 */
function Waited({ r }: { r: TechnologyRequest }) {
  const { tx } = useI18n();
  if (CLOSED.has(displayStatus(r))) return null;
  const d = waitingDays(r);
  return (
    <span
      data-rq={d >= 14 ? "rejected" : d >= 7 ? "info" : "neutral"}
      className={`inline-flex items-center gap-1 text-xs ${d >= 7 ? "rq-badge rounded-full px-2 py-0.5 font-medium" : "text-muted-foreground"}`}
    >
      <Clock className="size-3.5" aria-hidden="true" />
      {d === 0 ? tx("Today") : d === 1 ? tx("Waiting 1 day") : tx("Waiting {n} days", { n: d })}
    </span>
  );
}

/**
 * Inbox: requests about the same technology together, each row with its type, requester, wait
 * and a Review button that opens the usual review sheet (decisions keep their required reason).
 */
export function QueueInbox({
  rows,
  onOpen,
}: {
  rows: TechnologyRequest[];
  onOpen: (id: string) => void;
}) {
  const { tx, tl } = useI18n();
  return (
    <div className="space-y-3">
      {inboxGroups(rows).map((g) => (
        <section
          key={g.name}
          aria-label={g.name}
          className="rq-rise overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
        >
          <div className="rq-hero flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
            <h3 className="font-display text-sm font-semibold [overflow-wrap:anywhere]">
              {g.name}
            </h3>
            {g.rows.length > 1 && (
              <span className="text-xs text-muted-foreground">
                {tx("{n} requests about this technology", { n: g.rows.length })}
              </span>
            )}
          </div>
          <ul className="divide-y divide-border">
            {g.rows.map((r) => {
              const Icon = KIND_ICON[r.kind];
              return (
                <li
                  key={r.id}
                  data-rq={STATUS_TONE[displayStatus(r)]}
                  className="rq-edge flex flex-wrap items-center gap-3 px-4 py-3 ps-5"
                >
                  <span className="rq-chip grid size-8 shrink-0 place-items-center rounded-lg">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium">{tl(kindTitle(r.kind))}</span>
                    <span className="text-muted-foreground"> · {r.payload.requesterName}</span>
                  </span>
                  <RowStatus r={r} />
                  <Waited r={r} />
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => onOpen(r.id)}
                    aria-label={tx("Review {kind} request for {name}", {
                      kind: tl(kindTitle(r.kind)),
                      name: g.name,
                    })}
                  >
                    {tx("Review")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Board: one column per stage (view only; moving a request still needs a decision). */
export function QueueBoard({
  rows,
  onOpen,
  status = "all",
}: {
  rows: TechnologyRequest[];
  onOpen: (id: string) => void;
  /** The queue's status filter; one status shows only its own column. */
  status?: ListFilter["status"];
}) {
  const { tx, tl } = useI18n();
  const cols = boardColumns(rows, status);
  // One or two columns fill the width instead of keeping the wide scrolling board.
  const narrow = cols.length <= 2;
  // Each column takes the hue of its lead status, so stages read apart at a glance.
  const lead = Object.fromEntries(BOARD_COLUMNS.map((c) => [c.id, c.statuses[0]]));
  return (
    <div className="overflow-x-auto pb-2">
      <div className={`grid auto-cols-fr grid-flow-col gap-3 ${narrow ? "" : "min-w-[56rem]"}`}>
        {cols.map((c, ci) => {
          const status = lead[c.id] ?? "submitted";
          const Icon = STATUS_ICON[status];
          return (
            <section
              key={c.id}
              data-rq={STATUS_TONE[status]}
              aria-label={`${tl(c.title)}, ${c.rows.length}`}
              className="rq-rise flex min-h-48 flex-col gap-2 rounded-2xl border border-border bg-muted/40 p-2"
              style={{ ["--i" as string]: ci }}
            >
              <span aria-hidden="true" className="rq-dot h-1 rounded-full" />
              <h3 className="flex items-center justify-between gap-2 px-1 pt-1 text-xs font-semibold tracking-wide text-foreground uppercase">
                <span className="flex items-center gap-1.5">
                  <Icon className="rq-text size-3.5" aria-hidden="true" />
                  {tl(c.title)}
                </span>
                <span className="rq-badge rounded-full px-2 py-0.5 tabular-nums">
                  {c.rows.length}
                </span>
              </h3>
              {c.rows.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tx("Nothing here")}</p>
              ) : (
                <ul className="space-y-2">
                  {c.rows.map((r) => (
                    <li key={r.id} data-rq={STATUS_TONE[displayStatus(r)]}>
                      <button
                        type="button"
                        onClick={() => onOpen(r.id)}
                        className="rq-edge rq-lift rq-hover w-full space-y-1.5 rounded-xl border border-border bg-card p-3 ps-4 text-start shadow-sm focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <span className="block text-sm font-semibold [overflow-wrap:anywhere]">
                          {r.payload.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {tl(kindTitle(r.kind))} · {r.payload.requesterName}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <RowStatus r={r} />
                          <Waited r={r} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Filter menu: one Filters button holding the status and type choices, with the active ones
 * shown as removable chips. `defaultStatus` is the queue's own default (not shown as a chip).
 */
export function FilterMenu({
  f,
  setF,
  counts,
  defaultStatus,
}: {
  f: ListFilter;
  setF: (f: ListFilter) => void;
  counts: Record<DisplayStatus, number>;
  defaultStatus: ListFilter["status"];
}) {
  const { tx, tl, t } = useI18n();
  const [open, setOpen] = useState(false);
  const statuses = (Object.keys(STATUS_LABEL) as DisplayStatus[]).filter((k) => k !== "draft");
  const statusOptions: [ListFilter["status"], string][] = [
    ["open", tx("Open")],
    ["all", t("all")],
    ...statuses.map((k) => [k, tl(STATUS_LABEL[k])] as [ListFilter["status"], string]),
  ];
  const active = (f.status !== defaultStatus ? 1 : 0) + (f.kind !== "all" ? 1 : 0);
  const statusName =
    statusOptions.find(([v]) => v === f.status)?.[1] ?? tl(STATUS_LABEL[f.status as DisplayStatus]);
  const radio = "size-4 accent-primary";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" type="button">
            <FilterIcon className="size-4" aria-hidden="true" />
            {tx("Filters")}
            {active > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">
                {active}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-4 p-4" dir="ltr">
          <fieldset className="space-y-1">
            <legend className="mb-1 text-xs font-semibold text-muted-foreground uppercase">
              {tx("Status")}
            </legend>
            {statusOptions.map(([v, label]) => (
              <label key={v} className="flex min-h-8 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="queue-status"
                  className={radio}
                  checked={f.status === v}
                  onChange={() => setF({ ...f, status: v })}
                />
                <span className="flex-1">{label}</span>
                {v !== "open" && v !== "all" && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {counts[v as DisplayStatus]}
                  </span>
                )}
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-1">
            <legend className="mb-1 text-xs font-semibold text-muted-foreground uppercase">
              {tx("Type")}
            </legend>
            {[
              ["all", tx("All types")] as const,
              ...REQUEST_KINDS.map((k) => [k.id, tl(k.title)] as const),
            ].map(([v, label]) => (
              <label key={v} className="flex min-h-8 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="queue-kind"
                  className={radio}
                  checked={f.kind === v}
                  onChange={() => setF({ ...f, kind: v as ListFilter["kind"] })}
                />
                {label}
              </label>
            ))}
          </fieldset>
          {active > 0 && (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => setF({ ...f, status: defaultStatus, kind: "all" })}
            >
              {tx("Clear all")}
            </Button>
          )}
        </PopoverContent>
      </Popover>
      {f.status !== defaultStatus && (
        <FilterChip
          name={tx("Status")}
          value={statusName}
          onRemove={() => setF({ ...f, status: defaultStatus })}
        />
      )}
      {f.kind !== "all" && (
        <FilterChip
          name={tx("Type")}
          value={tl(kindTitle(f.kind))}
          onRemove={() => setF({ ...f, kind: "all" })}
        />
      )}
    </div>
  );
}
