import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeading } from "@/components/PageHeading";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import {
  getDependencySummary,
  type DependencyAdvisory,
} from "@/lib/dependency-monitoring.functions";
import { formatDateTime } from "@/lib/format-date";

const fmt = (iso: string | null) => (iso ? formatDateTime(iso) : "—");
const SEVERITIES = ["critical", "high", "moderate", "low", "unknown"] as const;
const sevTone = (s: DependencyAdvisory["severity"]) =>
  s === "critical" || s === "high" ? "destructive" : s === "moderate" ? "secondary" : "outline";
const EXPOSURE: Record<DependencyAdvisory["exposure"], string> = {
  production: "Live site",
  development: "Development only",
  unknown: "Unknown",
};

export function DependencyMonitoringPage() {
  const { tx, tl } = useI18n();
  const load = useServerFn(getDependencySummary);
  const q = useQuery({ queryKey: ["dependency-summary"], queryFn: () => load() });
  const [exposure, setExposure] = useState<"all" | DependencyAdvisory["exposure"]>("all");
  const data = q.data?.allowed ? q.data : null;
  const rows = useMemo(
    () =>
      (data?.advisories ?? [])
        .filter((a) => exposure === "all" || a.exposure === exposure)
        .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)),
    [data, exposure],
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const a of data?.advisories ?? []) c[a.severity] = (c[a.severity] ?? 0) + 1;
    return c;
  }, [data]);
  const live = (data?.advisories ?? []).filter((a) => a.exposure === "production").length;

  return (
    <AdminMfaRequired>
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <div className="space-y-1">
          <PageHeading>{tx("Dependency monitoring")}</PageHeading>
          <p className="text-sm text-muted-foreground">
            {tx(
              "Results from the automated dependency scan. This page is read-only and visible to active administrators only.",
            )}
          </p>
        </div>
        {q.isLoading && <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>}
        {q.error && (
          <p role="alert" className="text-sm text-destructive">
            {tx("Unable to load dependency monitoring.")}
          </p>
        )}
        {q.data && !q.data.allowed && (
          <p className="text-sm text-muted-foreground">
            {tx("Dependency monitoring is available to active administrators only.")}
          </p>
        )}
        {data && (
          <>
            <section className="grid gap-4 md:grid-cols-3" aria-label={tx("Scan status")}>
              <div className="rounded-lg border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">{tx("Latest scan")}</p>
                {data.latest ? (
                  <>
                    <p className="mt-1 flex items-center gap-2 font-medium">
                      <Badge
                        variant={data.latest.scan_status === "complete" ? "outline" : "destructive"}
                      >
                        {data.latest.scan_status === "complete" ? tx("Complete") : tx("Incomplete")}
                      </Badge>
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {tx("{v} · {event} · commit", {
                        v: fmt(data.latest.received_at),
                        event: data.latest.event,
                      })}{" "}
                      <code>{data.latest.head_sha.slice(0, 7)}</code>
                    </p>
                    {data.latest.scan_status === "incomplete" && (
                      <p className="mt-2 text-xs text-destructive">
                        {tx("Incomplete scans are never treated as clean{v}", {
                          v: data.latest.incomplete_reasons.length
                            ? `: ${data.latest.incomplete_reasons.join(", ")}`
                            : ".",
                        })}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-sm">
                    {tx(
                      "No scan report received yet. Reports appear after the scanner's intake key is configured and a scan runs.",
                    )}
                  </p>
                )}
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">{tx("Findings")}</p>
                <p className="mt-1 text-2xl font-semibold">{data.advisories.length}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {SEVERITIES.filter((s) => counts[s])
                    .map((s) => `${counts[s]} ${s}`)
                    .join(" · ") || tx("None recorded")}
                </p>
                <p
                  className={`mt-1 text-xs ${live ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {tx("{live} affecting the live site", { live })}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">{tx("Admin notices")}</p>
                <p className="mt-1 font-medium">{data.notices_enabled ? tx("On") : tx("Off")}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {tx("In-app only. This setting cannot be changed from the app.")}
                </p>
              </div>
            </section>

            <section className="space-y-3" aria-label={tx("Vulnerability findings")}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-2 text-lg font-semibold">{tx("Vulnerability findings")}</h2>
                {(["all", "production", "development", "unknown"] as const).map((e) => (
                  <Button
                    key={e}
                    size="sm"
                    variant={exposure === e ? "default" : "outline"}
                    aria-pressed={exposure === e}
                    onClick={() => setExposure(e)}
                  >
                    {e === "all" ? tx("All") : tl(EXPOSURE[e])}
                  </Button>
                ))}
              </div>
              {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tx("No findings to show.")}</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tx("Package")}</TableHead>
                        <TableHead>{tx("Advisory")}</TableHead>
                        <TableHead>{tx("Severity")}</TableHead>
                        <TableHead>{tx("Exposure")}</TableHead>
                        <TableHead>{tx("Fixed in")}</TableHead>
                        <TableHead>{tx("First seen")}</TableHead>
                        <TableHead>{tx("Last seen")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((a) => (
                        <TableRow key={`${a.advisory_id}-${a.package}-${a.version}`}>
                          <TableCell className="font-mono text-xs">
                            {a.package}@{a.version}
                          </TableCell>
                          <TableCell className="font-mono text-xs">{a.advisory_id}</TableCell>
                          <TableCell>
                            <Badge variant={sevTone(a.severity)}>{a.severity}</Badge>
                          </TableCell>
                          <TableCell>{tl(EXPOSURE[a.exposure])}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {a.patched_version ?? tx("No fix yet")}
                          </TableCell>
                          <TableCell className="text-xs">{fmt(a.first_seen_at)}</TableCell>
                          <TableCell className="text-xs">{fmt(a.last_seen_at)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AdminMfaRequired>
  );
}
