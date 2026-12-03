#!/usr/bin/env node
// Tech Radar self-hosted: the compose "cron" service. Once a minute it calls each scheduled job
// that is due (selfhost/scripts/jobs.mjs) on the app over the internal network, with CRON_SECRET.
// Jobs run one at a time; a job that is still running when it is due again is skipped.
import { JOBS, cronMatches, runJob } from "./jobs.mjs";
import { derive } from "./lib.mjs";

const base = process.env.JOB_BASE_URL || "http://app:3000";
const secret =
  process.env.CRON_SECRET ||
  (process.env.APP_SECRET
    ? derive(process.env.APP_SECRET, "cron-secret", 24).toString("base64url")
    : "");
if (!secret) {
  console.error("[cron] CRON_SECRET (or APP_SECRET) is not set");
  process.exit(1);
}

const running = new Set();
const queue = [];
let busy = false;

async function drain() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const name = queue.shift();
    const started = Date.now();
    try {
      const r = await runJob(name, { base, secret });
      console.log(
        `[cron] ${name}: ${r.status} in ${Math.round((Date.now() - started) / 1000)}s ${r.text}`,
      );
    } catch (e) {
      console.log(`[cron] ${name}: failed (${e instanceof Error ? e.message : e})`);
    }
    running.delete(name);
  }
  busy = false;
}

function tick() {
  const now = new Date();
  for (const job of JOBS) {
    if (!cronMatches(job.schedule, now) || running.has(job.name)) continue;
    running.add(job.name);
    queue.push(job.name);
  }
  void drain();
}

console.log(`[cron] ${JOBS.length} jobs scheduled (UTC), calling ${base}`);
// Run at the start of each minute.
setTimeout(
  () => {
    tick();
    setInterval(tick, 60_000);
  },
  60_000 - (Date.now() % 60_000) + 500,
);
