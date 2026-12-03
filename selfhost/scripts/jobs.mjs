// Tech Radar self-hosted: the app's scheduled jobs (src/routes/api/public/jobs/*) and when they run
// (UTC). Every job checks its own feature switch (and, for mail, the delivery hold), so a job whose
// feature is off answers "skipped" and does nothing. Schedules follow the app's own (vite.config.ts
// JOB_CRONS, docs/DEPLOYMENT.md section 6); the other feature jobs get a conservative one.
// request-update-email is left out on purpose: notification-email replaced it, and running both
// would send duplicate request e-mails (docs/OPEN-ITEMS.md, "Email delivery"). data-cleanup is left
// out too: it permanently deletes data past the retention rules, so an administrator runs it from
// Settings > System status > Run cleanup (or schedules run-job.mjs data-cleanup deliberately).
export const JOBS = [
  { name: "health-checks", schedule: "*/5 * * * *" },
  { name: "team-webhooks", schedule: "*/5 * * * *" },
  { name: "notification-email", schedule: "*/5 * * * *" },
  { name: "request-escalation", schedule: "7 * * * *" },
  { name: "ticketing", schedule: "23 4 * * *" },
  { name: "committee-reminders", schedule: "0 7 * * *" },
  { name: "evaluation-reminder", schedule: "13 7 * * *" },
  { name: "lifecycle-refresh", schedule: "41 3 * * *" },
  { name: "weekly-digest", schedule: "0 6 * * 1" },
  { name: "ai-trends", schedule: "17 5 * * 1" },
  { name: "exit-plan-reminders", schedule: "29 5 * * 1" },
  { name: "usage-discovery", schedule: "11 2 * * 0" },
  { name: "radar-backup", schedule: "3 3 * * 0" },
  { name: "monthly-report", schedule: "0 7 1 * *" },
  { name: "ai-monthly-review", schedule: "0 5 1 * *" },
  { name: "quarterly-report", schedule: "7 6 1 1,4,7,10 *" },
  // Settings > System health > Architecture & diagrams: monthly snapshot (upstream's schedule).
  { name: "architecture-snapshot", schedule: "13 3 1 * *" },
];

/** True when a 5-field cron expression matches the date (UTC). */
export function cronMatches(expr, date) {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) throw new Error(`bad schedule: ${expr}`);
  const values = [
    date.getUTCMinutes(),
    date.getUTCHours(),
    date.getUTCDate(),
    date.getUTCMonth() + 1,
    date.getUTCDay(),
  ];
  const ranges = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 6],
  ];
  return fields.every((field, i) => fieldMatches(field, values[i], ranges[i][0], ranges[i][1]));
}

function fieldMatches(field, value, min, max) {
  return field.split(",").some((part) => {
    const [range, stepText] = part.split("/");
    const step = stepText ? Number(stepText) : 1;
    let lo = min;
    let hi = max;
    if (range !== "*") {
      const [a, b] = range.split("-").map(Number);
      lo = a;
      hi = b ?? (stepText ? max : a);
    }
    if (!Number.isInteger(step) || step < 1 || !Number.isInteger(lo) || !Number.isInteger(hi))
      return false;
    return value >= lo && value <= hi && (value - lo) % step === 0;
  });
}

/** Calls one job on the app; resolves with a one-line result. */
/** Jobs that exist but are not scheduled; run-job.mjs can still run them on purpose. */
export const UNSCHEDULED = ["data-cleanup", "request-update-email"];

export async function runJob(name, { base, secret, timeoutMs = 10 * 60_000 }) {
  if (!JOBS.some((j) => j.name === name) && !UNSCHEDULED.includes(name))
    throw new Error(`unknown job: ${name}`);
  const res = await fetch(`${base.replace(/\/+$/, "")}/api/public/jobs/${name}`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = (await res.text()).replace(/\s+/g, " ").slice(0, 300);
  return { ok: res.ok, status: res.status, text };
}
