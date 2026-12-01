import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeading } from "@/components/PageHeading";
import {
  CATEGORY_LABELS,
  ERROR_CATEGORIES,
  ERROR_SEVERITIES,
  ERROR_STATUSES,
  type ErrorCategory,
  type ErrorGroup,
  type ErrorSeverity,
  type ErrorStatus,
} from "@/lib/error-monitoring";
import { getErrorSummary, searchErrors } from "@/lib/monitoring.functions";
import { ErrorDialog } from "./ErrorDialog";
import { Stat, Bars, RangeButtons } from "./Widgets";
import { PAGE, fmt, sinceDays, sevTone, STATUS_TEXT } from "./shared";

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function Errors({ admin }: { admin: boolean }) {
  const { tl, tx } = useI18n();
  const [days, setDays] = useState(7);
  const [severities, setSeverities] = useState<ErrorSeverity[]>([]);
  const [categories, setCategories] = useState<ErrorCategory[]>([]);
  const [statuses, setStatuses] = useState<ErrorStatus[]>([]);
  const [module, setModule] = useState("");
  const [environment, setEnvironment] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<ErrorGroup | null>(null);
  const loadSummary = useServerFn(getErrorSummary);
  const search = useServerFn(searchErrors);
  const from = sinceDays(days);
  const summary = useQuery({
    queryKey: ["error-summary", days],
    queryFn: () => loadSummary({ data: { from } }),
  });
  const filters = { severities, categories, statuses, module, environment, q, days, page };
  const list = useQuery({
    queryKey: ["error-search", filters],
    queryFn: () =>
      search({
        data: {
          from,
          ...(severities.length ? { severities } : {}),
          ...(categories.length ? { categories } : {}),
          ...(statuses.length ? { statuses } : {}),
          ...(module ? { module } : {}),
          ...(/^[a-z0-9_-]{1,20}$/.test(environment) ? { environment } : {}),
          ...(q ? { q } : {}),
          limit: PAGE,
          offset: page * PAGE,
        },
      }),
  });
  const s = summary.data;
  const total = list.data?.total ?? 0;
  return (
    <div className="space-y-6">
      <RangeButtons
        days={days}
        setDays={(d) => {
          setDays(d);
          setPage(0);
        }}
      />
      {summary.isLoading && <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>}
      {summary.error && (
        <p className="text-sm text-destructive">{tx("Unable to load the error summary.")}</p>
      )}
      {s && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label={tx("Total errors")}
              value={String(s.total)}
              note={tx("{groups} distinct issues", { groups: s.groups })}
            />
            <Stat label={tx("Critical and high")} value={String(s.criticalHigh)} />
            <Stat
              label={tx("New issues")}
              value={String(s.newGroups)}
              note={tx("First seen in this range")}
            />
            <Stat
              label={tx("Resolution")}
              value={`${s.byStatus.resolved ?? 0} resolved`}
              note={tx("{v} new · {v2} acknowledged · {v3} ignored", {
                v: s.byStatus.new ?? 0,
                v2: s.byStatus.acknowledged ?? 0,
                v3: s.byStatus.ignored ?? 0,
              })}
            />
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <section aria-labelledby="err-trend" className="space-y-2">
              <PageHeading level={2}>
                <span id="err-trend">{tx("Errors over time")}</span>
              </PageHeading>
              <Bars
                caption={tx("Errors per day")}
                unit=""
                data={s.daily.map((d) => ({ label: d.day, value: d.count }))}
              />
            </section>
            <section aria-labelledby="err-modules" className="space-y-2">
              <PageHeading level={2}>
                <span id="err-modules">{tx("By module")}</span>
              </PageHeading>
              {s.byModule.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tx("No errors in this range.")}</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {s.byModule.map((m) => (
                    <li key={m.module} className="flex justify-between gap-2">
                      <button
                        type="button"
                        className="truncate text-left underline-offset-2 hover:underline"
                        onClick={() => {
                          setModule(m.module);
                          setPage(0);
                        }}
                      >
                        {m.module}
                      </button>
                      <span className="text-muted-foreground">{m.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <section aria-labelledby="err-frequent" className="space-y-2">
            <PageHeading level={2}>
              <span id="err-frequent">{tx("Most frequent and recent critical")}</span>
            </PageHeading>
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {[
                ...s.recentCritical.map((r) => ({ ...r, count: null as number | null })),
                ...s.frequent,
              ]
                .filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i)
                .slice(0, 10)
                .map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 p-2">
                    <Badge variant={sevTone(r.severity)}>{r.severity}</Badge>
                    <span className="w-40 truncate text-muted-foreground">{r.module}</span>
                    <span className="flex-1 truncate">{r.message}</span>
                    {r.count !== null && <span className="text-muted-foreground">×{r.count}</span>}
                  </li>
                ))}
              {s.frequent.length === 0 && s.recentCritical.length === 0 && (
                <li className="p-2 text-muted-foreground">{tx("Nothing to show.")}</li>
              )}
            </ul>
          </section>
        </>
      )}

      <section aria-labelledby="err-list" className="space-y-3">
        <PageHeading level={2}>
          <span id="err-list">{tx("Investigate")}</span>
        </PageHeading>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs text-muted-foreground">
            {tx("Search")}
            <Input
              value={q}
              maxLength={100}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(0);
              }}
              placeholder={tx("Message, module or request ID")}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("Route or module")}
            <Input
              value={module}
              maxLength={120}
              onChange={(e) => {
                setModule(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            {tx("Environment")}
            <Input
              value={environment}
              maxLength={20}
              placeholder="production"
              onChange={(e) => {
                setEnvironment(e.target.value.toLowerCase());
                setPage(0);
              }}
            />
          </label>
        </div>
        <FilterRow
          label={tx("Severity")}
          options={ERROR_SEVERITIES}
          selected={severities}
          render={(v) => v}
          onToggle={(v) => {
            setSeverities(toggle(severities, v));
            setPage(0);
          }}
        />
        <FilterRow
          label={tx("Category")}
          options={ERROR_CATEGORIES}
          selected={categories}
          render={(v) => CATEGORY_LABELS[v]}
          onToggle={(v) => {
            setCategories(toggle(categories, v));
            setPage(0);
          }}
        />
        <FilterRow
          label={tx("Status")}
          options={ERROR_STATUSES}
          selected={statuses}
          render={(v) => STATUS_TEXT[v]}
          onToggle={(v) => {
            setStatuses(toggle(statuses, v));
            setPage(0);
          }}
        />
        {list.isLoading && <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>}
        {list.error && <p className="text-sm text-destructive">{tx("Unable to load errors.")}</p>}
        {list.data && (
          <>
            <Table className="table-stack">
              <TableHeader>
                <TableRow>
                  <TableHead>{tx("Last seen")}</TableHead>
                  <TableHead>{tx("Severity")}</TableHead>
                  <TableHead>{tx("Category")}</TableHead>
                  <TableHead>{tx("Module")}</TableHead>
                  <TableHead>{tx("Message")}</TableHead>
                  <TableHead>{tx("Count")}</TableHead>
                  <TableHead>{tx("Status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.errors.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap">{fmt(e.lastSeen)}</TableCell>
                    <TableCell>
                      <Badge variant={sevTone(e.severity)}>{e.severity}</Badge>
                    </TableCell>
                    <TableCell>{tl(CATEGORY_LABELS[e.category])}</TableCell>
                    <TableCell className="max-w-40 truncate">{e.module}</TableCell>
                    <TableCell className="max-w-72">
                      <button
                        type="button"
                        className="truncate text-left underline-offset-2 hover:underline"
                        onClick={() => setOpen(e)}
                      >
                        {e.message}
                      </button>
                    </TableCell>
                    <TableCell>{e.occurrences}</TableCell>
                    <TableCell>{tl(STATUS_TEXT[e.status])}</TableCell>
                  </TableRow>
                ))}
                {list.data.errors.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-muted-foreground">
                      {tx("No errors match these filters.")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                {tx("{total} issue(s) · page {v} of {v2}", {
                  total,
                  v: page + 1,
                  v2: Math.max(1, Math.ceil(total / PAGE)),
                })}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  {tx("Previous")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={(page + 1) * PAGE >= total}
                  onClick={() => setPage(page + 1)}
                >
                  {tx("Next")}
                </Button>
              </div>
            </div>
          </>
        )}
      </section>
      <ErrorDialog error={open} admin={admin} onClose={() => setOpen(null)} />
    </div>
  );
}

export function FilterRow<T extends string>({
  label,
  options,
  selected,
  render,
  onToggle,
}: {
  label: string;
  options: readonly T[];
  selected: T[];
  render: (v: T) => string;
  onToggle: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      <span className="mr-1 text-xs text-muted-foreground">{label}</span>
      {options.map((o) => (
        <Button
          key={o}
          size="sm"
          variant={selected.includes(o) ? "default" : "outline"}
          aria-pressed={selected.includes(o)}
          onClick={() => onToggle(o)}
        >
          {render(o)}
        </Button>
      ))}
    </div>
  );
}
