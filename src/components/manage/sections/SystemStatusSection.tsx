import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, CircleDashed, PauseCircle, AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { getSystemStatus } from "@/lib/system-status.functions";
import { DataCleanupCard } from "./DataCleanupCard";

type Tone = "ok" | "held" | "warn" | "off";
const ICON = { ok: CheckCircle2, held: PauseCircle, warn: AlertTriangle, off: CircleDashed };
const TONE = {
  ok: "text-primary",
  held: "text-muted-foreground",
  warn: "text-destructive",
  off: "text-muted-foreground",
};

function Row({
  tone,
  title,
  children,
  to,
}: {
  tone: Tone;
  title: string;
  children: ReactNode;
  to?: string;
}) {
  const Icon = ICON[tone];
  return (
    <li className="flex flex-wrap items-start gap-3 py-3">
      <Icon className={`mt-0.5 size-5 shrink-0 ${TONE[tone]}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <div className="text-sm text-muted-foreground">{children}</div>
      </div>
      {to && (
        <Link
          to="/manage"
          search={{ section: to }}
          aria-label={`Open ${title}`}
          className="inline-flex min-h-9 items-center rounded-md border border-border px-3 text-xs font-medium hover:bg-accent"
        >
          Open
        </Link>
      )}
    </li>
  );
}

/** What is running, held or off — in one place, read-only. */
export default function SystemStatusSection() {
  const { tx, fmtDate } = useI18n();
  const load = useServerFn(getSystemStatus);
  const q = useQuery({ queryKey: ["system-status"], queryFn: () => load(), staleTime: 60_000 });
  if (q.isError)
    return <p className="text-sm text-destructive">{tx("System status could not be loaded.")}</p>;
  if (!q.data) return <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>;
  const s = q.data;
  const jobsOn = s.jobs.filter((j) => j.on);
  return (
    <section className="rounded-xl border border-border bg-card p-5" data-testid="system-status">
      <ul className="divide-y divide-border">
        <Row tone="ok" title={tx("Running version")}>
          <code className="text-xs">{s.buildId}</code>
        </Row>
        <Row
          tone={!s.drift ? "off" : s.drift.ok ? "ok" : "warn"}
          title={tx("Code and database match")}
        >
          {!s.drift ? (
            tx("Could not be checked.")
          ) : s.drift.ok ? (
            tx("Yes: every feature switch and migration this version expects is in the database.")
          ) : (
            <ul className="ms-4 list-disc space-y-0.5">
              {s.drift.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </Row>
        <Row tone={s.emailProvider ? "ok" : "off"} title={tx("Email provider")} to="email">
          {s.emailProvider
            ? tx("Configured. Topics send only when switched on.")
            : tx("Not set up: no email is sent. Everything stays in-app.")}
        </Row>
        <Row
          tone={s.committeeReleased ? "ok" : "held"}
          title={tx("Committee notices")}
          to="committee"
        >
          {s.committeeReleased
            ? tx("Released: members receive committee notices.")
            : tx("Held: members receive nothing until you release them.")}
        </Row>
        <Row tone={s.requestEmailReleased ? "ok" : "held"} title={tx("Request status emails")}>
          {s.requestEmailReleased ? tx("Released.") : tx("Held.")}
        </Row>
        <Row tone="held" title={tx("Scheduled jobs")}>
          <p>
            {tx(
              "Jobs run only when a schedule is set for them in Vercel. None is scheduled by the app; each needs your approval.",
            )}
          </p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {s.jobs.map((j) => (
              <li key={`${j.feature}:${j.path}`} className="flex items-center gap-2 text-xs">
                <span
                  className={`size-2 shrink-0 rounded-full ${j.on ? "bg-primary" : "bg-muted-foreground/50"}`}
                  aria-hidden="true"
                />
                <span className="text-foreground">{j.path.replace("/api/public/jobs/", "")}</span>
                <span>
                  · {j.name} {j.on ? tx("(switch on)") : tx("(switch off)")}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs">
            {tx("{on} of {n} jobs have their feature switched on.", {
              on: jobsOn.length,
              n: s.jobs.length,
            })}
          </p>
        </Row>
        <Row
          tone={!s.errors24h ? "off" : s.errors24h.criticalHigh ? "warn" : "ok"}
          title={tx("Errors in the last 24 hours")}
          to="monitoring"
        >
          {!s.errors24h
            ? tx("Monitoring is off or not available.")
            : tx("{n} errors, {c} critical or high.", {
                n: s.errors24h.total,
                c: s.errors24h.criticalHigh,
              })}
        </Row>
        <Row tone={s.lastSnapshot ? "ok" : "off"} title={tx("Latest backup snapshot")} to="import">
          {s.lastSnapshot
            ? tx("{date} ({kind})", {
                date: fmtDate(s.lastSnapshot.at),
                kind: s.lastSnapshot.operation.replace(/_/g, " "),
              })
            : tx("No snapshot yet.")}
        </Row>
        <Row
          tone={s.switchesOff.length ? "held" : "ok"}
          title={tx("Features switched off")}
          to="features"
        >
          {s.switchesOff.length ? s.switchesOff.join(", ") : tx("None.")}
        </Row>
      </ul>
      <div className="mt-6">
        <DataCleanupCard />
      </div>
    </section>
  );
}
