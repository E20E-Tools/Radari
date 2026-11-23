# Weekly technology trends: activated 2026-11-23

**Status (2026-11-23):** the owner approved activation after the cost review (gpt-6.2-sol at $2 / $10 per million input/output tokens; one run reads the public radar, about 6K tokens, and writes at most 8K tokens: about $0.10 or less per week). The `ai_trends` service and weekly admission are on in V2. The Monday run is a Vercel Cron (`vite.config.ts`, `17 5 * * 1`) that is added to a deployment only when `CRON_SECRET` exists in the Vercel environment; the owner adds that secret, then redeploys. Until then nothing runs on a schedule, and admins can still refresh the report on demand from Trends.

The callback is `/api/public/jobs/ai-trends`. The activation descriptor in `ai-trends-job.ts` specifies one Monday run at 05:17 UTC (08:17 Riyadh). Managed callbacks may arrive roughly 30 seconds after the scheduled minute.

The report/lease schema and weekly admission functions are now applied to the project database (forward-only migration, approved). Weekly admission remains OFF (`weekly_enabled=false`), the `ai_trends` feature flag remains off, and no hosted schedule was created. Nothing generates until the remaining steps below are approved.

After explicit approval: review and apply a forward-only production migration, verify model pricing and organisation budget, approve weekly admission, then create the managed schedule using its structured scheduling tool and the existing generated authentication helper. Do not embed credentials or create HTTP schedule SQL. Verify the first real delivery and read-back separately; local tests do not establish hosted delivery.

Local acceptance exercises the real callback boundary with fake authentication and the real refresh orchestrator, without paid calls, then rehearses lease, weekly freshness, duplicate, authorization, failure retention and spend admission on disposable SQL fixtures. Existing model/provider settings and atomic holds remain authoritative.

## Activation checklist (requires separate approval)

1. ~~Apply the report/lease schema migration~~ — DONE (approved and applied; verified `weekly_enabled=false`, no report, not paused).
2. Verify the selected provider/model and nonzero verified prices when a dollar cap is enabled. Retain organisation budget, output cap, concurrency, pause and uncertain-outcome protections.
3. Approve publishing the authenticated callback and compatible UI; publishing alone must not enable generation.
4. Approve enabling weekly admission and the relevant AI/trends services. Keep the last-good report on failures.
5. Inspect existing managed schedules before creating the single Monday 05:17 UTC callback with body `{}`; preserve any existing unmanaged job. Use generated caller authentication and structured scheduling, never credential SQL.
6. Verify first hosted delivery, completed budget settlement and report/last-update read-back. These remain unverified by local fixtures. No real provider calls or hosted callback deliveries are part of isolated acceptance.

Local commands: `bun test src/lib/ai-trends.test.ts src/lib/ai-trends-job.test.ts` and `bun --no-env-file scripts/db-test.ts src/lib/ai-trends.db.test.ts`. The latter requires its own disposable socket-only database and covers weekly-off, first scheduled claim/success, duplicate and busy delivery, freshness, stale lease, authorization, failure retention and unpriced-model refusal.
