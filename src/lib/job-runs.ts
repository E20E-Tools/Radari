/**
 * Scheduled jobs under /api/public/jobs/<id>. `cron` is the Vercel Cron schedule when the job is
 * scheduled by this app (vite.config.ts adds it only when CRON_SECRET exists); jobs without one are
 * called by an external scheduler, if anyone set one up, or not at all.
 */
export interface JobInfo {
  id: string;
  label: string;
  cron?: string;
  /** Human cadence shown next to the schedule. */
  when?: string;
}

export const JOBS: readonly JobInfo[] = [
  {
    id: "ai-trends",
    label: "Weekly AI trends report",
    cron: "17 5 * * 1",
    when: "Mondays 08:17 Riyadh",
  },
  { id: "evaluation-reminder", label: "Monthly evaluation reminder and feedback summary" },
  { id: "request-escalation", label: "Overdue request escalation" },
  { id: "notification-email", label: "Notification emails" },
  { id: "request-update-email", label: "Request update emails (older job)" },
  { id: "committee-reminders", label: "Committee reminders" },
  { id: "weekly-digest", label: "Weekly digest" },
  { id: "monthly-report", label: "Monthly report email" },
  { id: "quarterly-report", label: "Quarterly report email" },
  { id: "ai-monthly-review", label: "Monthly AI review" },
  { id: "radar-backup", label: "Scheduled backup" },
  { id: "health-checks", label: "Service health checks" },
  { id: "team-webhooks", label: "Team webhooks" },
  { id: "ticketing", label: "Tickets for committee decisions and Hold moves" },
  { id: "data-cleanup", label: "Data cleanup" },
  { id: "exit-plan-reminders", label: "Exit plan reminders" },
  { id: "usage-discovery", label: "Technology usage discovery (GitHub)" },
  { id: "lifecycle-refresh", label: "Lifecycle data (end of support, advisories, licences)" },
  {
    id: "architecture-snapshot",
    label: "Architecture snapshot (tables, foreign keys, services)",
    cron: "13 3 1 * *",
    when: "1st of each month, 06:13 Riyadh",
  },
];

export const JOB_RUN_ACTION = "job.run";
export const jobIdFromPath = (pathname: string) => {
  const m = /^\/api\/public\/jobs\/([a-z0-9-]+)\/?$/.exec(pathname);
  return m && JOBS.some((j) => j.id === m[1]) ? m[1]! : null;
};

export interface JobRun {
  at: string;
  ok: boolean;
  status: number;
  summary: string;
}
export interface JobStatus extends JobInfo {
  scheduled: boolean;
  last: JobRun | null;
}

/** One line from a job's JSON answer: skipped reason, error, or the first few counters. */
export function summarizeJobBody(status: number, text: string): string {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    if (typeof o["skipped"] === "string") return `Skipped: ${o["skipped"].replaceAll("_", " ")}`;
    if (typeof o["error"] === "string") return `Error: ${o["error"]}`;
    const parts = Object.entries(o)
      .filter(([, v]) => ["number", "boolean", "string"].includes(typeof v))
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${String(v).slice(0, 40)}`);
    return parts.join(", ") || `HTTP ${status}`;
  } catch {
    return `HTTP ${status}`;
  }
}
