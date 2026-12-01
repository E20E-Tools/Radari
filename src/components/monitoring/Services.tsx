import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SettingRow, SettingsCard } from "@/components/manage/settings-ui";
import { Button } from "@/components/ui/button";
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
import { ERROR_RETENTION_DAYS } from "@/lib/error-monitoring";
import {
  STATUS_LABELS,
  formatDuration,
  overallStatus,
  type ServiceHealth,
} from "@/lib/health-checks";
import {
  getHealthSummary,
  previewMonitoringPrune,
  runHealthChecksNow,
  setServiceConfig,
} from "@/lib/monitoring.functions";
import { Bars, RangeButtons } from "./Widgets";
import { field, fmt, healthTone } from "./shared";

export function Services({ admin }: { admin: boolean }) {
  const { tl, tx } = useI18n();
  const [days, setDays] = useState(7);
  const load = useServerFn(getHealthSummary);
  const runNow = useServerFn(runHealthChecksNow);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["health-summary", days],
    queryFn: () => load({ data: { days } }),
    refetchInterval: 120_000,
  });
  const run = useMutation({
    mutationFn: () => runNow(),
    onSuccess: (r) => {
      toast.success(
        r.checked
          ? tx("Checked {checked} service(s).", { checked: r.checked })
          : tx("All services were checked recently."),
      );
      void qc.invalidateQueries({ queryKey: ["health-summary"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>;
  if (q.error || !q.data)
    return <p className="text-sm text-destructive">{tx("Unable to load service health.")}</p>;
  const s = q.data;
  const overall = overallStatus(s.services.filter((x) => x.enabled).map((x) => x.status));
  const label = (key: string) => s.services.find((x) => x.key === key)?.label ?? key;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangeButtons days={days} setDays={setDays} />
        {admin && (
          <Button size="sm" variant="outline" onClick={() => run.mutate()} disabled={run.isPending}>
            {run.isPending ? tx("Checking…") : tx("Check now")}
          </Button>
        )}
      </div>
      <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-4">
        <span className="text-sm text-muted-foreground">{tx("Overall system health")}</span>
        <Badge variant={healthTone(overall)}>{tl(STATUS_LABELS[overall])}</Badge>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {s.services.map((svc) => (
          <ServiceCard key={svc.key} svc={svc} admin={admin} />
        ))}
      </div>
      <section aria-labelledby="mon-incidents" className="space-y-2">
        <PageHeading level={2}>
          <span id="mon-incidents">{tx("Incidents")}</span>
        </PageHeading>
        {s.incidents.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx("No incidents in this range.")}</p>
        ) : (
          <Table className="table-stack">
            <TableHeader>
              <TableRow>
                <TableHead>{tx("Service")}</TableHead>
                <TableHead>{tx("Started")}</TableHead>
                <TableHead>{tx("Recovered")}</TableHead>
                <TableHead>{tx("Duration")}</TableHead>
                <TableHead>{tx("Worst")}</TableHead>
                <TableHead>{tx("Reason")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.incidents.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>{tl(label(i.service))}</TableCell>
                  <TableCell>{fmt(i.startedAt)}</TableCell>
                  <TableCell>{i.endedAt ? fmt(i.endedAt) : tx("Ongoing")}</TableCell>
                  <TableCell>{formatDuration(i.durationSeconds)}</TableCell>
                  <TableCell>
                    <Badge variant={healthTone(i.worstStatus)}>
                      {tl(STATUS_LABELS[i.worstStatus])}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{i.errorCode ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      <section aria-labelledby="mon-failures" className="space-y-2">
        <PageHeading level={2}>
          <span id="mon-failures">{tx("Failure history")}</span>
        </PageHeading>
        {s.failures.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx("No failed checks in this range.")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {s.failures.map((f, i) => (
              <li
                key={`${f.service}-${f.checkedAt}-${i}`}
                className="flex flex-wrap gap-3 p-2 text-sm"
              >
                <span className="w-40 text-muted-foreground">{fmt(f.checkedAt)}</span>
                <span className="w-36">{tl(label(f.service))}</span>
                <Badge variant={healthTone(f.status)}>{tl(STATUS_LABELS[f.status])}</Badge>
                <span className="font-mono text-xs">{f.errorCode ?? "—"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {admin && <PrunePreview />}
    </div>
  );
}

export function ServiceCard({ svc, admin }: { svc: ServiceHealth; admin: boolean }) {
  const { tl, tx } = useI18n();
  const [editing, setEditing] = useState(false);
  const noData =
    svc.checks === 0 &&
    !svc.lastCheckedAt &&
    !svc.lastSuccessAt &&
    !svc.lastFailureAt &&
    svc.failureCount === 0;
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-medium text-foreground">{tl(svc.label)}</p>
          <p className="text-xs text-muted-foreground">
            {svc.mode === "active"
              ? tx("Checked with a lightweight request")
              : tx("Judged from recent real activity")}
            {!svc.enabled && tx(" · monitoring paused")}
          </p>
        </div>
        <Badge variant={healthTone(svc.status)}>{tl(STATUS_LABELS[svc.status])}</Badge>
      </div>
      {noData ? (
        <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
          {svc.mode === "active"
            ? tx("No checks recorded yet. Use Check now to run the first one.")
            : tx("No activity recorded in this range yet.")}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{tx("Availability")}</dt>
            <dd>{svc.availability === null ? tx("Unknown") : `${svc.availability}%`}</dd>
            <dt className="text-muted-foreground">{tx("Response time")}</dt>
            <dd>{svc.latencyMs === null ? "—" : `${svc.latencyMs} ms`}</dd>
            <dt className="text-muted-foreground">{tx("Last success")}</dt>
            <dd>{fmt(svc.lastSuccessAt)}</dd>
            <dt className="text-muted-foreground">{tx("Last failure")}</dt>
            <dd>{fmt(svc.lastFailureAt)}</dd>
            <dt className="text-muted-foreground">{tx("Failures (total)")}</dt>
            <dd>{svc.failureCount}</dd>
            <dt className="text-muted-foreground">{tx("Recent error")}</dt>
            <dd className="font-mono">{svc.lastErrorCode ?? "—"}</dd>
            <dt className="text-muted-foreground">{tx("Last checked")}</dt>
            <dd>
              {fmt(svc.lastCheckedAt)}
              {svc.stale && svc.enabled ? tx(" (no recent check)") : ""}
            </dd>
          </dl>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">{tx("Uptime per day")}</p>
            <Bars
              caption={tx("{label} uptime per day", { label: svc.label })}
              unit="%"
              data={svc.daily.map((d) => ({ label: d.day, value: d.uptime }))}
            />
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              {tx("Average response time per day")}
            </p>
            <Bars
              caption={tx("{label} response time per day", { label: svc.label })}
              unit=" ms"
              data={svc.daily.map((d) => ({ label: d.day, value: d.avgMs }))}
            />
          </div>
        </>
      )}
      {admin && svc.config && (
        <div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setEditing((v) => !v)}
            aria-expanded={editing}
          >
            {editing ? tx("Close settings") : tx("Thresholds")}
          </Button>
          {editing && <ConfigForm svc={svc} onDone={() => setEditing(false)} />}
        </div>
      )}
    </div>
  );
}

export function ConfigForm({ svc, onDone }: { svc: ServiceHealth; onDone: () => void }) {
  const { tx } = useI18n();
  const c = svc.config!;
  const [v, setV] = useState({ ...c, enabled: svc.enabled });
  const save = useServerFn(setServiceConfig);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => save({ data: { service: svc.key, ...v } }),
    onSuccess: () => {
      toast.success(tx("Thresholds saved."));
      void qc.invalidateQueries({ queryKey: ["health-summary"] });
      onDone();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const num = (k: keyof typeof c, label: string, min: number, max: number) => (
    <SettingRow label={label} hint={`${min}–${max}`} htmlFor={`cfg-${svc.key}-${String(k)}`}>
      <input
        id={`cfg-${svc.key}-${String(k)}`}
        type="number"
        min={min}
        max={max}
        className={field}
        value={Number(v[k])}
        onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}
      />
    </SettingRow>
  );
  return (
    <form
      className="mt-2 divide-y divide-border rounded-lg border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      {num("intervalSeconds", "Check every (seconds)", 60, 86400)}
      {num("timeoutMs", "Timeout (ms)", 500, 15000)}
      {num("degradedMs", "Slow above (ms)", 100, 15000)}
      {num("failThreshold", "Failures before incident", 1, 20)}
      {num("recoverThreshold", "Successes before recovery", 1, 20)}
      <SettingRow
        label={tx("Notify admins in the app")}
        hint={tx("In-app notice only; no email.")}
        htmlFor={`cfg-${svc.key}-notify`}
      >
        <input
          id={`cfg-${svc.key}-notify`}
          type="checkbox"
          checked={v.notify}
          onChange={(e) => setV({ ...v, notify: e.target.checked })}
        />
      </SettingRow>
      <SettingRow label={tx("Monitoring on")} htmlFor={`cfg-${svc.key}-enabled`}>
        <input
          id={`cfg-${svc.key}-enabled`}
          type="checkbox"
          checked={v.enabled}
          onChange={(e) => setV({ ...v, enabled: e.target.checked })}
        />
      </SettingRow>
      <div className="flex justify-end gap-2 pt-3">
        <Button size="sm" type="submit" disabled={m.isPending}>
          {tx("Save")}
        </Button>
        <Button size="sm" type="button" variant="outline" onClick={onDone}>
          {tx("Cancel")}
        </Button>
      </div>
    </form>
  );
}

export function PrunePreview() {
  const { tx } = useI18n();
  const run = useServerFn(previewMonitoringPrune);
  const m = useMutation({ mutationFn: () => run() });
  return (
    <SettingsCard id="mon-retention" title={tx("Retention")}>
      <SettingRow
        label={tx("Keep {ERROR_RETENTION_DAYS} days", { ERROR_RETENTION_DAYS })}
        hint={tx(
          "Preview how many records are older. This only counts; it never deletes anything.",
        )}
      >
        <Button size="sm" variant="outline" onClick={() => m.mutate()} disabled={m.isPending}>
          {tx("Preview cleanup")}
        </Button>
      </SettingRow>
      {m.data && (
        <p className="text-sm">
          {tx("Older than {v}: {checks} checks, {incidents} incidents,", {
            v: fmt(m.data.cutoff),
            checks: m.data.checks,
            incidents: m.data.incidents,
          })}{" "}
          {tx("{errorGroups} error groups.", { errorGroups: m.data.errorGroups })}
        </p>
      )}
      {m.error && <p className="text-sm text-destructive">{(m.error as Error).message}</p>}
    </SettingsCard>
  );
}

/* ---------------- Errors ---------------- */
