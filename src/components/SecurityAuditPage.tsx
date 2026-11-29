import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeading } from "@/components/PageHeading";
import { InfoTip } from "@/components/analyze/parts";
import { useUserLabel } from "@/hooks/useUserEmails";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { SecurityViewersSection } from "@/components/SecurityViewersSection";
import {
  CATEGORY_LABELS,
  RETENTION_DAYS,
  SECURITY_CATEGORIES,
  SECURITY_SEVERITIES,
  type SecurityCategory,
  type SecurityEvent,
  type SecuritySeverity,
} from "@/lib/security-audit";
import { fillDays } from "@/lib/chart-days";
import {
  getSecurityAccess,
  getSecuritySummary,
  searchSecurityEvents,
} from "@/lib/security-audit.functions";
import { formatDateTime } from "@/lib/format-date";

const PAGE = 25;
const RANGES = [
  ["24 hours", 1],
  ["7 days", 7],
  ["30 days", 30],
  ["90 days", 90],
  ["180 days", 180],
] as const;
const field =
  "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";
const sevTone = (s: SecuritySeverity) =>
  s === "critical" || s === "high" ? "destructive" : s === "medium" ? "secondary" : "outline";
const fmt = (iso: string) => formatDateTime(iso);
const sinceDays = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

export function SecurityAuditPage() {
  const { tx } = useI18n();
  const loadAccess = useServerFn(getSecurityAccess);
  const access = useQuery({ queryKey: ["security-access"], queryFn: () => loadAccess() });
  return (
    <AdminMfaRequired>
      <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6">
        {/* Visible title and intro removed for a cleaner page (owner request); title kept for screen readers. */}
        <PageHeading className="sr-only">{tx("Security audit")}</PageHeading>
        {/* Retention stays findable without the old intro paragraph. */}
        <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
          {tx("Data retention")}
          <InfoTip
            text={tx(
              "Read-only view of security-relevant activity collected on the server. Events are kept for {RETENTION_DAYS} days; the admin activity log and radar change history are never deleted.",
              { RETENTION_DAYS },
            )}
          />
        </p>
        {access.isLoading && (
          <p className="text-sm text-muted-foreground">{tx("Checking access…")}</p>
        )}
        {access.error && (
          <p className="text-sm text-destructive">{tx("Unable to check access.")}</p>
        )}
        {access.data && !access.data.allowed && (
          <p className="text-sm text-muted-foreground">
            {tx(
              "You do not have access to security events. Ask an administrator to add you as a security viewer.",
            )}
          </p>
        )}
        {access.data?.allowed && <SecurityTabs admin={access.data.admin} />}
      </div>
    </AdminMfaRequired>
  );
}

function SecurityTabs({ admin }: { admin: boolean }) {
  const { tx } = useI18n();
  const [days, setDays] = useState<number>(30);
  const [investigate, setInvestigate] = useState<{ eventId?: string; resource?: string }>({});
  const [tab, setTab] = useState("overview");
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList>
        <TabsTrigger value="overview">{tx("Overview")}</TabsTrigger>
        <TabsTrigger value="investigate">{tx("Investigate")}</TabsTrigger>
        {admin && <TabsTrigger value="viewers">{tx("Viewers")}</TabsTrigger>}
      </TabsList>
      <TabsContent value="overview" className="space-y-4">
        <div className="flex flex-wrap gap-1" role="group" aria-label={tx("Time range")}>
          {RANGES.map(([label, d]) => (
            <Button
              key={d}
              size="sm"
              variant={days === d ? "default" : "outline"}
              aria-pressed={days === d}
              onClick={() => setDays(d)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Overview
          days={days}
          onOpen={(next) => {
            setInvestigate(next);
            setTab("investigate");
          }}
        />
      </TabsContent>
      <TabsContent value="investigate">
        <Investigate key={JSON.stringify(investigate)} initial={investigate} />
      </TabsContent>
      {admin && (
        <TabsContent value="viewers">
          <SecurityViewersSection />
        </TabsContent>
      )}
    </Tabs>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string | undefined }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold text-foreground">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function Overview({
  days,
  onOpen,
}: {
  days: number;
  onOpen: (f: { eventId?: string; resource?: string }) => void;
}) {
  const { tl, tx } = useI18n();
  const who = useUserLabel();
  const load = useServerFn(getSecuritySummary);
  const q = useQuery({
    queryKey: ["security-summary", days],
    queryFn: () => load({ data: { from: sinceDays(days) } }),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>;
  if (q.error || !q.data)
    return <p className="text-sm text-destructive">{tx("Unable to load the security summary.")}</p>;
  const s = q.data;
  const series = fillDays(s.daily, days);
  const maxDay = Math.max(1, ...series.map((d) => d.count));
  const maxRes = Math.max(1, ...s.topResources.map((d) => d.count));
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={tx("Total events")} value={String(s.total)} />
        <Stat
          label={tx("Failed sign-ins")}
          value={s.failedLogins === null ? "Not observable" : String(s.failedLogins)}
          note={
            s.failedLogins === null
              ? tx("The sign-in service does not expose failed password attempts to the app.")
              : undefined
          }
        />
        <Stat label={tx("Unauthorized attempts")} value={String(s.unauthorized)} />
        <Stat label={tx("Suspicious or high severity")} value={String(s.suspicious)} />
      </div>
      <p className="text-xs text-muted-foreground">
        {tx("Sign-in activity source:")}{" "}
        {s.authSource === "auth_audit"
          ? tx("sign-in service audit log")
          : s.authSource === "auth_users"
            ? tx("latest sign-in time only (audit log not readable)")
            : tx("no sign-in activity in this range")}
      </p>
      <section aria-labelledby="sec-daily" className="space-y-2">
        <PageHeading level={2}>
          <span id="sec-daily">{tx("Events over time")}</span>
        </PageHeading>
        {s.daily.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx("No events in this range.")}</p>
        ) : (
          <>
            <div aria-hidden="true" className="space-y-1">
              <div className="flex items-end gap-2">
                <span className="w-6 shrink-0 self-start text-end text-xs tabular-nums text-muted-foreground">
                  {maxDay}
                </span>
                <div className="flex h-32 flex-1 items-end gap-px border-b border-s border-border">
                  {series.map((d) => (
                    <div
                      key={d.day}
                      title={`${d.day}: ${d.count}`}
                      className="mx-auto w-full max-w-6 flex-1 rounded-t-sm bg-primary/80 hover:bg-primary"
                      style={{
                        height: d.count ? `${Math.max(3, (d.count / maxDay) * 100)}%` : "0",
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="flex justify-between ps-8 text-xs text-muted-foreground">
                <span>{series[0]?.day}</span>
                <span>{series[series.length - 1]?.day}</span>
              </div>
            </div>
            <div className="sr-only">
              <table>
                <caption>{tx("Events per day")}</caption>
                <tbody>
                  {s.daily.map((d) => (
                    <tr key={d.day}>
                      <th scope="row">{d.day}</th>
                      <td>{d.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="sec-cats" className="space-y-2">
          <PageHeading level={2}>
            <span id="sec-cats">{tx("By type")}</span>
          </PageHeading>
          <ul className="space-y-1 text-sm">
            {SECURITY_CATEGORIES.filter((c) => s.byCategory[c]).map((c) => (
              <li key={c} className="flex justify-between gap-3">
                <span>{tl(CATEGORY_LABELS[c])}</span>
                <span className="font-medium">{s.byCategory[c]}</span>
              </li>
            ))}
            {Object.keys(s.byCategory).length === 0 && (
              <li className="text-muted-foreground">{tx("No events.")}</li>
            )}
          </ul>
        </section>
        <section aria-labelledby="sec-top" className="space-y-2">
          <PageHeading level={2}>
            <span id="sec-top">{tx("Most targeted endpoints")}</span>
          </PageHeading>
          <ul className="space-y-2 text-sm">
            {s.topResources.map((r) => (
              <li key={r.resource}>
                <button
                  type="button"
                  className="w-full text-start hover:underline focus-visible:underline"
                  onClick={() => onOpen({ resource: r.resource })}
                >
                  <span className="flex justify-between gap-3">
                    <span className="truncate" title={r.resource}>
                      {who(r.resource)}
                    </span>
                    <span className="font-medium">{r.count}</span>
                  </span>
                  <span className="mt-1 block h-1.5 rounded bg-muted" aria-hidden="true">
                    <span
                      className="block h-1.5 rounded bg-destructive"
                      style={{ width: `${(r.count / maxRes) * 100}%` }}
                    />
                  </span>
                </button>
              </li>
            ))}
            {s.topResources.length === 0 && (
              <li className="text-muted-foreground">{tx("No targeted endpoints recorded.")}</li>
            )}
          </ul>
        </section>
      </div>
      <section aria-labelledby="sec-critical" className="space-y-2">
        <PageHeading level={2}>
          <span id="sec-critical">{tx("Recent high and critical events")}</span>
        </PageHeading>
        {s.recentCritical.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx("None in this range.")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tx("When")}</TableHead>
                <TableHead>{tx("Type")}</TableHead>
                <TableHead>{tx("Action")}</TableHead>
                <TableHead>{tx("Resource")}</TableHead>
                <TableHead>{tx("Actor")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.recentCritical.map((e) => (
                <TableRow key={e.eventId}>
                  <TableCell className="whitespace-nowrap">
                    <button
                      type="button"
                      className="inline-flex min-h-6 items-center hover:underline focus-visible:underline"
                      onClick={() => onOpen({ eventId: e.eventId })}
                    >
                      {fmt(e.occurredAt)}
                    </button>
                  </TableCell>
                  <TableCell>
                    <Badge variant={sevTone(e.severity)}>{e.severity}</Badge>{" "}
                    {tl(CATEGORY_LABELS[e.category])}
                  </TableCell>
                  <TableCell>{e.action}</TableCell>
                  <TableCell className="max-w-48 truncate" title={e.resource ?? undefined}>
                    {who(e.resource)}
                  </TableCell>
                  <TableCell>{who(e.actor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}

function Investigate({ initial }: { initial: { eventId?: string; resource?: string } }) {
  const { tl, tx } = useI18n();
  const who = useUserLabel();
  const search = useServerFn(searchSecurityEvents);
  const [days, setDays] = useState(30);
  const [cats, setCats] = useState<SecurityCategory[]>([]);
  const [sevs, setSevs] = useState<SecuritySeverity[]>([]);
  const [resource, setResource] = useState(initial.resource ?? "");
  const [userId, setUserId] = useState("");
  const [text, setText] = useState("");
  const [eventId, setEventId] = useState(initial.eventId ?? "");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<SecurityEvent | null>(null);
  const validUser = /^[0-9a-f-]{36}$/i.test(userId.trim());
  const filters = useMemo(
    () => ({
      from: sinceDays(days),
      categories: cats,
      severities: sevs,
      resource: resource.trim() || undefined,
      userId: validUser ? userId.trim() : undefined,
      q: text.trim() || undefined,
      eventId: eventId || undefined,
      limit: PAGE,
      offset: page * PAGE,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days, cats, sevs, resource, userId, text, eventId, page],
  );
  const q = useQuery({
    queryKey: ["security-events", { ...filters, from: days }],
    queryFn: () => search({ data: filters }),
  });
  const toggle = <T,>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(Math.min(total, 10_000 + PAGE) / PAGE));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <label className="text-sm">
          {tx("Range")}
          <select
            className={field}
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setPage(0);
            }}
          >
            {RANGES.map(([l, d]) => (
              <option key={d} value={d}>
                {tx("Last {l}", { l })}
              </option>
            ))}
            <option value={366}>{tx("Last 366 days")}</option>
          </select>
        </label>
        <label className="text-sm">
          {tx("Search")}
          <Input
            value={text}
            maxLength={100}
            placeholder={tx("Action, details or request ID")}
            onChange={(e) => {
              setText(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <label className="text-sm">
          {tx("Endpoint or resource")}
          <Input
            value={resource}
            maxLength={200}
            onChange={(e) => {
              setResource(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <label className="text-sm">
          {tx("User ID")}
          <Input
            value={userId}
            maxLength={36}
            placeholder={tx("Account ID")}
            aria-invalid={userId !== "" && !validUser}
            onChange={(e) => {
              setUserId(e.target.value);
              setPage(0);
            }}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={tx("Event type")}>
        {SECURITY_CATEGORIES.map((c) => (
          <Button
            key={c}
            size="sm"
            variant={cats.includes(c) ? "default" : "outline"}
            aria-pressed={cats.includes(c)}
            onClick={() => {
              setCats(toggle(cats, c));
              setPage(0);
            }}
          >
            {tl(CATEGORY_LABELS[c])}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={tx("Severity")}>
        {SECURITY_SEVERITIES.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={sevs.includes(s) ? "default" : "outline"}
            aria-pressed={sevs.includes(s)}
            onClick={() => {
              setSevs(toggle(sevs, s));
              setPage(0);
            }}
          >
            {s}
          </Button>
        ))}
        {eventId && (
          <Button size="sm" variant="ghost" onClick={() => setEventId("")}>
            {tx("Clear event filter")}
          </Button>
        )}
      </div>
      {q.error && <p className="text-sm text-destructive">{tx("Unable to load events.")}</p>}
      {q.isLoading && <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>}
      {q.data && (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {tx("{total} matching event{v}", { total, v: total === 1 ? "" : "s" })}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tx("When")}</TableHead>
                <TableHead>{tx("Severity")}</TableHead>
                <TableHead>{tx("Type")}</TableHead>
                <TableHead>{tx("Action")}</TableHead>
                <TableHead>{tx("Resource")}</TableHead>
                <TableHead>{tx("Actor")}</TableHead>
                <TableHead>{tx("Trust")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.events.map((e) => (
                <TableRow key={e.eventId}>
                  <TableCell className="whitespace-nowrap">
                    <button
                      type="button"
                      className="inline-flex min-h-6 items-center hover:underline focus-visible:underline"
                      onClick={() => setOpen(e)}
                    >
                      {fmt(e.occurredAt)}
                    </button>
                  </TableCell>
                  <TableCell>
                    <Badge variant={sevTone(e.severity)}>{e.severity}</Badge>
                  </TableCell>
                  <TableCell>{tl(CATEGORY_LABELS[e.category]) ?? e.category}</TableCell>
                  <TableCell>{e.action}</TableCell>
                  <TableCell className="max-w-48 truncate" title={e.resource ?? undefined}>
                    {who(e.resource)}
                  </TableCell>
                  <TableCell>{who(e.actor)}</TableCell>
                  <TableCell>
                    {e.trust === "server"
                      ? tx("Server")
                      : e.trust === "derived"
                        ? tx("Derived")
                        : tx("Untrusted")}
                  </TableCell>
                </TableRow>
              ))}
              {q.data.events.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground">
                    {tx("No events match these filters.")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              {tx("Previous")}
            </Button>
            <span className="text-sm text-muted-foreground">
              {tx("Page {v} of {pages}", { v: page + 1, pages })}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page + 1 >= pages || (page + 1) * PAGE > 10_000}
              onClick={() => setPage(page + 1)}
            >
              {tx("Next")}
            </Button>
          </div>
        </>
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tx("Event detail")}</DialogTitle>
            <DialogDescription>
              {tx("Read-only. Events cannot be changed or deleted.")}
            </DialogDescription>
          </DialogHeader>
          {open && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {(
                [
                  ["Event ID", open.eventId],
                  ["When", fmt(open.occurredAt)],
                  ["Type", CATEGORY_LABELS[open.category] ?? open.category],
                  ["Severity", open.severity],
                  ["Action", open.action],
                  ["Resource", who(open.resource)],
                  ["Request ID", open.requestId ?? "—"],
                  ["User ID", open.userId ?? "—"],
                  ["Actor", who(open.actor)],
                  ["Network (hashed)", open.ipHash ?? "—"],
                  ["Source", open.source],
                  [
                    "Trust",
                    open.trust === "client_reported" ? "Untrusted (client-reported)" : open.trust,
                  ],
                  ["Details", open.details || "—"],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{tl(k)}</dt>
                  <dd className="break-words [overflow-wrap:anywhere]">{tl(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
