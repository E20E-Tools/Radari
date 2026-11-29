import { escalateOverdueRequests } from "@/lib/maintenance.functions";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlarmClock,
  ChevronRight,
  CirclePlus,
  FileText,
  Hourglass,
  Inbox,
  LayoutDashboard,
  ListChecks,
  PenLine,
  Save,
  Search,
  Trash2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { AnalyzePage, EmptyState, ErrorState, RingPill } from "@/components/analyze/AnalyzePage";
import { useAuth } from "@/lib/auth";
import { requestsQueryOptions } from "@/lib/requests-query";
import {
  EMPTY_LIST_FILTER,
  REQUEST_KINDS,
  STATUS_LABEL,
  displayStatus,
  draftKey,
  filterList,
  isDraftEmpty,
  kindTitle,
  parseDraft,
  queueOrder,
  requestOverdue,
  requestStats,
  statusCounts,
  type DisplayStatus,
  type ListFilter,
} from "@/lib/requests";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { RowStatus, StatusBadge } from "./RequestBits";
import { STATUS_ICON, STATUS_TONE, type RqTone } from "./request-ui";
import { JourneyRail, SlaChip } from "./RequestTracker";
import { useRequestSla } from "./use-request-sla";
import { RequestEmailPreference } from "./RequestEmailPreference";
import { isSlaOverdue } from "@/lib/request-sla";
import { KIND_ICON, fieldClass } from "./request-ui";
import { NewRequestWizard, SubmittedConfirmation } from "./NewRequestWizard";
import { RequestDetail } from "./RequestDetail";
import { RequestsOverview } from "./RequestsOverview";
import { FilterMenu, QueueBoard, QueueInbox } from "./QueueViews";
import { useRequestsLayout } from "./use-requests-layout";
import { useI18n } from "@/lib/i18n";

export type RequestsTab = "overview" | "new" | "mine" | "review";
const REQUESTS_TABS: readonly string[] = ["overview", "new", "mine", "review"];
const SAVED_KEY = "requests:savedFilters";

/** The /requests centre: My requests, New request and (admins) Review queue, with per-status counts. */
export function RequestsCenter({
  initialItem = "",
  initialName = "",
  initialTab,
}: {
  initialItem?: string;
  initialName?: string;
  initialTab?: RequestsTab | undefined;
}) {
  const { user, isAdmin } = useAuth();
  const { tx } = useI18n();
  // The router keeps search keys it did not recognise, so an old or mistyped ?tab= (for example
  // "queue") can arrive here; anything else falls back to the default tab instead of a blank panel.
  const asked = initialTab && REQUESTS_TABS.includes(initialTab) ? initialTab : undefined;
  const [tab, setTab] = useState<RequestsTab>(
    initialItem || initialName
      ? "new"
      : (asked === "review" || asked === "overview") && !isAdmin
        ? "mine"
        : (asked ?? (isAdmin ? "overview" : "mine")),
  );
  // Overview tiles and the attention list open the queue pre-filtered (or on one request).
  const [queueView, setQueueView] = useState<{
    status: ListFilter["status"];
    open: string | null;
    n: number;
  }>({ status: "open", open: null, n: 0 });
  const [sentId, setSentId] = useState<string | null>(null);
  const mineQ = useQuery(requestsQueryOptions(false));
  const allQ = useQuery({ ...requestsQueryOptions(true), enabled: isAdmin });
  const escalate = useServerFn(escalateOverdueRequests);
  // Overdue requests remind their reviewers (once per request and deadline) when an admin opens Requests.
  useEffect(() => {
    if (isAdmin) escalate().catch(() => undefined);
  }, [isAdmin, escalate]);
  const mine = useMemo(
    () => (mineQ.data ?? []).filter((r) => r.user_id === user?.id),
    [mineQ.data, user?.id],
  );
  const sla = useRequestSla();
  const queue = useMemo(
    () => queueOrder(allQ.data ?? [], new Date(), sla ? (r) => isSlaOverdue(r, sla) : undefined),
    [allQ.data, sla],
  );
  const counts = statusCounts(mine);
  const stats = useMemo(
    () => requestStats(allQ.data ?? [], new Date(), sla ? (r) => isSlaOverdue(r, sla) : undefined),
    [allQ.data, sla],
  );
  const waitingOnMe = counts.needs_info;
  type TabDef = [RequestsTab, string, number | null, LucideIcon];
  const tabs: TabDef[] = [
    ...(isAdmin ? ([["overview", tx("Overview"), null, LayoutDashboard]] as TabDef[]) : []),
    ["mine", tx("My requests"), mine.length, UserRound],
    ["new", tx("New request"), null, PenLine],
    ...(isAdmin
      ? ([
          [
            "review",
            tx("Review queue"),
            queue.filter((r) => r.status !== "needs_info").length,
            ListChecks,
          ],
        ] as TabDef[])
      : []),
  ];
  const go = (t: RequestsTab) => {
    setSentId(null);
    setTab(t);
  };

  return (
    <AnalyzePage
      path="/requests"
      section={null}
      subnav={false}
      title={tx("Requests")}
      description={tx(
        "Propose radar changes, follow your requests and — for admins — decide on them.",
      )}
      width="max-w-7xl"
      actions={
        tab !== "new" && (
          <Button onClick={() => go("new")}>
            <CirclePlus className="size-4" /> {tx("New request")}
          </Button>
        )
      }
    >
      <div
        role="tablist"
        aria-label={tx("Request areas")}
        className="flex w-full flex-wrap gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-sm sm:w-fit"
      >
        {tabs.map(([id, label, count, TabIcon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => go(id)}
            className={`flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              tab === id
                ? "bg-primary text-primary-foreground shadow-md shadow-primary/25"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <TabIcon className="size-4" aria-hidden="true" />
            {label}
            {count != null && (
              <span
                className={`min-w-5 rounded-full px-1.5 text-center text-xs tabular-nums ${
                  tab === id ? "bg-primary-foreground text-primary" : "bg-muted"
                }`}
              >
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        key={tab}
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        className="rq-rise"
      >
        {tab === "new" &&
          (sentId ? (
            <SubmittedConfirmation
              request={mine.find((r) => r.id === sentId)}
              onAnother={() => setSentId(null)}
            />
          ) : (
            <NewRequestWizard
              existing={isAdmin ? (allQ.data ?? mine) : mine}
              initialItem={initialItem}
              initialName={initialName}
              onDone={(id) => setSentId(id)}
            />
          ))}
        {tab === "mine" &&
          (mineQ.isError ? (
            <ErrorState
              message={tx("Could not load your requests.")}
              onRetry={() => void mineQ.refetch()}
            />
          ) : mineQ.isPending ? (
            <ListSkeleton />
          ) : (
            <MyRequests
              rows={mine}
              counts={counts}
              waiting={waitingOnMe}
              userId={user?.id ?? ""}
              onNew={() => go("new")}
            />
          ))}
        {tab === "overview" &&
          isAdmin &&
          (allQ.isError ? (
            <ErrorState
              message={tx("Could not load the request figures.")}
              onRetry={() => void allQ.refetch()}
            />
          ) : allQ.isPending ? (
            <ListSkeleton />
          ) : (
            <RequestsOverview
              stats={stats}
              attention={queue.filter((r) => r.status === "pending").slice(0, 6)}
              counts={statusCounts(allQ.data ?? [])}
              onFilter={(status) => {
                setQueueView((v) => ({ status, open: null, n: v.n + 1 }));
                go("review");
              }}
              onOpen={(id) => {
                setQueueView((v) => ({ status: "open", open: id, n: v.n + 1 }));
                go("review");
              }}
            />
          ))}
        {tab === "review" &&
          isAdmin &&
          (allQ.isError ? (
            <ErrorState
              message={tx("Could not load the review queue.")}
              onRetry={() => void allQ.refetch()}
            />
          ) : allQ.isPending ? (
            <ListSkeleton />
          ) : (
            <ReviewQueue
              key={queueView.n}
              rows={queue}
              all={allQ.data ?? []}
              userId={user?.id ?? ""}
              initialStatus={queueView.status}
              initialOpen={queueView.open}
            />
          ))}
      </div>
    </AnalyzePage>
  );
}

function ListSkeleton() {
  const { tx } = useI18n();
  return (
    <div className="space-y-2" role="status" aria-label={tx("Loading requests")}>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-24 w-full rounded-2xl" />
      ))}
    </div>
  );
}

function CountChips({
  counts,
  value,
  onPick,
}: {
  counts: Record<DisplayStatus, number>;
  value: ListFilter["status"];
  onPick: (s: ListFilter["status"]) => void;
}) {
  const keys = (Object.keys(STATUS_LABEL) as DisplayStatus[]).filter((k) => k !== "draft");
  const { t, tl, tx } = useI18n();
  const pill =
    "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary";
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={tx("Filter by status")}>
      <button
        type="button"
        aria-pressed={value === "all"}
        onClick={() => onPick("all")}
        className={`${pill} ${value === "all" ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:bg-muted"}`}
      >
        {t("all")}
      </button>
      {keys.map((k) => {
        const Icon = STATUS_ICON[k];
        const on = value === k;
        return (
          <button
            key={k}
            type="button"
            data-rq={STATUS_TONE[k]}
            aria-pressed={on}
            onClick={() => onPick(on ? "all" : k)}
            className={`${pill} ${on ? "rq-badge rq-ring" : "rq-hover border-border bg-card"}`}
          >
            <Icon className="rq-text size-3.5" aria-hidden="true" />
            {tl(STATUS_LABEL[k])}
            <span className="tabular-nums text-muted-foreground">{counts[k]}</span>
          </button>
        );
      })}
    </div>
  );
}

function Toolbar({
  f,
  setF,
  hideKind = false,
}: {
  f: ListFilter;
  setF: (f: ListFilter) => void;
  /** The filter menu already offers the type. */
  hideKind?: boolean;
}) {
  const { tx, tl } = useI18n();
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border bg-muted/40 p-2">
      <label className="relative min-w-48 flex-1 text-sm">
        <span className="sr-only">{tx("Search requests")}</span>
        <Search
          className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          className={`${fieldClass} mt-0 ps-9`}
          placeholder={tx("Search by technology, person or department")}
          value={f.q}
          onChange={(e) => setF({ ...f, q: e.target.value })}
        />
      </label>
      {!hideKind && (
        <label className="text-sm">
          <span className="sr-only">{tx("Type")}</span>
          <select
            className={`${fieldClass} mt-0 w-auto`}
            value={f.kind}
            onChange={(e) => setF({ ...f, kind: e.target.value as ListFilter["kind"] })}
          >
            <option value="all">{tx("All types")}</option>
            {REQUEST_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {tl(k.title)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="text-sm">
        <span className="sr-only">{tx("Sort")}</span>
        <select
          className={`${fieldClass} mt-0 w-auto`}
          value={f.sort}
          onChange={(e) => setF({ ...f, sort: e.target.value as ListFilter["sort"] })}
        >
          <option value="newest">{tx("Newest first")}</option>
          <option value="oldest">{tx("Oldest first")}</option>
          <option value="updated">{tx("Recently updated")}</option>
        </select>
      </label>
    </div>
  );
}

function RequestCard({
  r,
  onOpen,
  highlight,
  index = 0,
}: {
  r: TechnologyRequest;
  onOpen?: () => void;
  highlight?: string | undefined;
  /** Position in the list, for the staggered entrance. */
  index?: number;
}) {
  const Icon = KIND_ICON[r.kind];
  const { tl, fmtDate } = useI18n();
  const sla = useRequestSla();
  const status = displayStatus(r);
  const body = (
    <>
      <span className="rq-chip grid size-11 shrink-0 place-items-center rounded-xl">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 space-y-1.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-display text-base font-semibold [overflow-wrap:anywhere]">
            {r.payload.name}
          </span>
          {(r.kind === "add" || r.kind === "move") && r.payload.ring && (
            <RingPill ring={r.payload.ring} />
          )}
        </span>
        <span className="block text-xs text-muted-foreground">
          {tl(kindTitle(r.kind))} · {r.payload.requesterName} · {fmtDate(r.created_at)}
        </span>
        <JourneyRail r={r} />
        {highlight && (
          <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <AlarmClock className="size-3.5 text-warning" aria-hidden="true" />
            {highlight}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5 self-stretch">
        <RowStatus r={r} />
        {sla && <SlaChip r={r} sla={sla} />}
        <ChevronRight
          className="mt-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </span>
    </>
  );
  const cls = `rq-edge rq-lift rq-hover group flex w-full items-start gap-3 rounded-2xl border bg-card p-4 ps-5 text-start shadow-sm focus-visible:outline-2 focus-visible:outline-primary ${highlight ? "border-[color-mix(in_oklab,var(--rq-info)_60%,var(--border))]" : "border-border"}`;
  return (
    <div data-rq={STATUS_TONE[status]} className="rq-rise" style={{ ["--i" as string]: index }}>
      {onOpen ? (
        <button type="button" className={cls} onClick={onOpen}>
          {body}
        </button>
      ) : (
        <Link to="/requests/$requestId" params={{ requestId: r.id }} className={cls}>
          {body}
        </Link>
      )}
    </div>
  );
}

/** Requester summary: what is moving, what waits on them, what is done. */
function MySummary({ counts }: { counts: Record<DisplayStatus, number> }) {
  const { tx } = useI18n();
  const moving =
    counts.submitted +
    counts.in_review +
    counts.with_committee +
    counts.committee_decided +
    counts.deferred;
  const tiles: { label: string; n: number; tone: RqTone; icon: LucideIcon }[] = [
    { label: tx("In progress"), n: moving, tone: "review", icon: Hourglass },
    {
      label: tx("Waiting for you"),
      n: counts.needs_info,
      tone: "info",
      icon: STATUS_ICON.needs_info,
    },
    {
      label: tx("Approved"),
      n: counts.approved + counts.applied,
      tone: "approved",
      icon: STATUS_ICON.approved,
    },
    {
      label: tx("Closed"),
      n: counts.rejected + counts.withdrawn,
      tone: "neutral",
      icon: STATUS_ICON.withdrawn,
    },
  ];
  return (
    <ul
      aria-label={tx("Your requests at a glance")}
      className="rq-hero grid grid-cols-2 gap-2 rounded-2xl border border-border p-2 sm:grid-cols-4"
    >
      {tiles.map((t, i) => (
        <li
          key={t.label}
          data-rq={t.tone}
          className="rq-rise flex items-center gap-3 rounded-xl bg-card/85 p-3"
          style={{ ["--i" as string]: i }}
        >
          <span className="rq-chip grid size-10 shrink-0 place-items-center rounded-xl">
            <t.icon className="size-5" aria-hidden="true" />
          </span>
          <span>
            <span className="block font-display text-2xl font-semibold leading-none tabular-nums">
              {t.n}
            </span>
            <span className="text-xs text-muted-foreground">{t.label}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function MyRequests({
  rows,
  counts,
  waiting,
  userId,
  onNew,
}: {
  rows: TechnologyRequest[];
  counts: Record<DisplayStatus, number>;
  waiting: number;
  userId: string;
  onNew: () => void;
}) {
  const [f, setF] = useState<ListFilter>(EMPTY_LIST_FILTER);
  const [hasDraft, setHasDraft] = useState(false);
  const { tx } = useI18n();
  useEffect(() => {
    try {
      const d = parseDraft(localStorage.getItem(draftKey(userId)));
      setHasDraft(!!d && !isDraftEmpty(d.draft));
    } catch {
      setHasDraft(false);
    }
  }, [userId]);
  const list = filterList(rows, f);
  return (
    <div className="space-y-4">
      {waiting > 0 && (
        <p
          role="status"
          data-rq="info"
          className="rq-badge flex items-center gap-2 rounded-xl p-3 text-sm font-medium"
        >
          <AlarmClock className="size-4 shrink-0" aria-hidden="true" />
          {waiting > 1
            ? tx("{n} requests are waiting for your answer — shown first below.", { n: waiting })
            : tx("1 request is waiting for your answer — shown first below.")}
        </p>
      )}
      {hasDraft && (
        <button
          type="button"
          onClick={onNew}
          className="rq-lift flex min-h-12 w-full items-center gap-3 rounded-xl border-2 border-dashed border-border bg-card p-3 text-start text-sm hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <FileText className="size-4 text-primary" aria-hidden="true" />
          <span className="flex-1">{tx("You have an unsent draft.")}</span>
          <StatusBadge status="draft" />
        </button>
      )}
      {rows.length > 0 && <MySummary counts={counts} />}
      {rows.length > 0 && <RequestEmailPreference compact />}
      {rows.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={tx("No requests yet")}
          body={tx(
            "Want a technology added, moved, updated or removed? Start a request — it takes a couple of minutes.",
          )}
          action={
            <Button onClick={onNew}>
              <CirclePlus className="size-4" /> {tx("New request")}
            </Button>
          }
        />
      ) : (
        <>
          <CountChips
            counts={counts}
            value={f.status}
            onPick={(status) => setF({ ...f, status })}
          />
          <Toolbar f={f} setF={setF} />
          {list.length === 0 ? (
            <EmptyState
              title={tx("Nothing matches these filters")}
              action={
                <Button variant="outline" onClick={() => setF(EMPTY_LIST_FILTER)}>
                  {tx("Clear filters")}
                </Button>
              }
            />
          ) : (
            <ul className="space-y-3">
              {list.map((r, i) => (
                <li key={r.id}>
                  <RequestCard
                    r={r}
                    index={i}
                    highlight={
                      displayStatus(r) === "needs_info" ? tx("Waiting for your answer") : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

type Saved = { name: string; filter: ListFilter };
function useSavedFilters() {
  const [saved, setSaved] = useState<Saved[]>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]");
      if (Array.isArray(v))
        setSaved(v.filter((x) => x && typeof x.name === "string" && x.filter).slice(0, 10));
    } catch {
      /* ignore broken storage */
    }
  }, []);
  const write = (next: Saved[]) => {
    setSaved(next);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };
  return { saved, write };
}

function ReviewQueue({
  rows,
  all,
  userId,
  initialStatus = "open",
  initialOpen = null,
}: {
  rows: TechnologyRequest[];
  all: TechnologyRequest[];
  userId: string;
  initialStatus?: ListFilter["status"];
  initialOpen?: string | null;
}) {
  const [f, setF] = useState<ListFilter>({
    ...EMPTY_LIST_FILTER,
    status: initialStatus,
    sort: "oldest",
  });
  const [openId, setOpenId] = useState<string | null>(initialOpen);
  const { saved, write } = useSavedFilters();
  const { tx } = useI18n();
  const sla = useRequestSla();
  const source =
    f.status === "open" ||
    f.status === "submitted" ||
    f.status === "in_review" ||
    f.status === "needs_info"
      ? rows
      : all;
  const filtered = filterList(source, f);
  // Keep queue priority (overdue, oldest) unless the reviewer picked a different sort.
  const list =
    f.sort === "oldest" && source === rows ? rows.filter((r) => filtered.includes(r)) : filtered;
  const current = all.find((r) => r.id === openId);
  const counts = statusCounts(all);
  const layout = useRequestsLayout();
  return (
    <div className="space-y-4">
      {layout.filters === "menu" ? (
        <FilterMenu f={f} setF={setF} counts={counts} defaultStatus={initialStatus} />
      ) : (
        <CountChips
          counts={counts}
          value={f.status}
          onPick={(status) => setF({ ...f, status: status === "all" ? "open" : status })}
        />
      )}
      <Toolbar f={f} setF={setF} hideKind={layout.filters === "menu"} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {tx("Saved filters")}
        </span>
        {saved.map((s) => (
          <span
            key={s.name}
            className="inline-flex items-center rounded-full border border-border bg-card"
          >
            <button type="button" className="min-h-8 px-3" onClick={() => setF(s.filter)}>
              {s.name}
            </button>
            <button
              type="button"
              aria-label={tx("Delete saved filter {name}", { name: s.name })}
              className="grid min-h-8 min-w-8 place-items-center text-muted-foreground hover:text-destructive"
              onClick={() => write(saved.filter((x) => x.name !== s.name))}
            >
              <Trash2 className="size-3.5" />
            </button>
          </span>
        ))}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            const name = window.prompt(tx("Name this filter"))?.trim().slice(0, 40);
            if (name)
              write([...saved.filter((x) => x.name !== name), { name, filter: f }].slice(-10));
          }}
        >
          <Save className="size-4" /> {tx("Save current")}
        </Button>
      </div>
      {list.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={tx("The queue is clear")}
          body={tx("New requests appear here, oldest and overdue first.")}
        />
      ) : layout.queue === "inbox" ? (
        <QueueInbox rows={list} onOpen={setOpenId} />
      ) : layout.queue === "board" ? (
        <QueueBoard rows={list} onOpen={setOpenId} status={f.status} />
      ) : (
        <ul className="space-y-3">
          {list.map((r, i) => (
            <li key={r.id}>
              <RequestCard
                r={r}
                index={i}
                onOpen={() => setOpenId(r.id)}
                highlight={
                  requestOverdue(r) || (sla && isSlaOverdue(r, sla))
                    ? tx("Past the review deadline")
                    : r.status === "approved" && !r.published_at
                      ? tx("Approved — ready to apply")
                      : r.user_id === userId
                        ? tx("Your own request")
                        : undefined
                }
              />
            </li>
          ))}
        </ul>
      )}
      <Sheet open={!!current} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{tx("Request review")}</SheetTitle>
            <SheetDescription>
              {tx("Decide without leaving the queue.")}{" "}
              {current && (
                <Link
                  to="/requests/$requestId"
                  params={{ requestId: current.id }}
                  className="underline"
                >
                  {tx("Open full page")}
                </Link>
              )}
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            {current && <RequestDetail request={current} existing={all} />}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
