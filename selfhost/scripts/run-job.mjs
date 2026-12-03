#!/usr/bin/env node
// Tech Radar self-hosted: runs one scheduled job and exits (Kubernetes CronJob, cloud schedulers).
//   node selfhost/scripts/run-job.mjs health-checks
// Needs JOB_BASE_URL (the app's internal address) and CRON_SECRET (or APP_SECRET).
import { JOBS, UNSCHEDULED, runJob } from "./jobs.mjs";
import { derive } from "./lib.mjs";

const name = process.argv[2];
if (!name || !(JOBS.some((j) => j.name === name) || UNSCHEDULED.includes(name))) {
  console.error(`usage: run-job.mjs <job>\njobs: ${JOBS.map((j) => j.name).join(", ")}`);
  process.exit(2);
}
const secret =
  process.env.CRON_SECRET ||
  (process.env.APP_SECRET
    ? derive(process.env.APP_SECRET, "cron-secret", 24).toString("base64url")
    : "");
const base = process.env.JOB_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
try {
  const r = await runJob(name, { base, secret });
  console.log(`[job] ${name}: ${r.status} ${r.text}`);
  process.exit(r.ok ? 0 : 1);
} catch (e) {
  console.error(`[job] ${name}: failed (${e instanceof Error ? e.message : e})`);
  process.exit(1);
}
