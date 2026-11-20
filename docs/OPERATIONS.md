# Operations runbook

## Quality pipeline

`bun run ci` = lint, typecheck, tests, migration check, build. `bun run smoke` with `SMOKE_URL` checks a deployed site. A step that could not run is reported as "not run", never "passed".

## Regression matrix

| Area                                                                      | Tests                                                                          |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Admin bootstrap                                                           | admin-bootstrap.db.test.ts                                                     |
| Roles / RLS isolation                                                     | roles*.test.ts, rls.api.test.ts, rls.db.test.ts                                |
| Restore rollback / replace                                                | radar-replace.test.ts, data-safety.test.ts                                     |
| Concurrent editing                                                        | mutation.test.ts (compare-and-swap, revisions)                                 |
| Request approval idempotency                                              | technology-requests.test.ts                                                    |
| Publications                                                              | editions.test.ts                                                               |
| Import validation                                                         | radar-import.test.ts, data-safety.test.ts                                      |
| AI quotas / URL guard                                                     | ai-budget.test.ts, ai-endpoint.test.ts                                         |
| Analytics volume                                                          | metrics.test.ts, analytics.test.ts (server aggregates, no row limit)           |
| Bilingual a11y                                                            | axe + keyboard Playwright check (manual run, Arabic RTL / English LTR / 390px) |
| Audit log                                                                 | audit.api.test.ts                                                              |
| `*.db.test.ts` need a database role connection and are skipped otherwise. |

## Observability

- Request errors: server function errors are classified in mutation.ts; never log keys, tokens or question text.
- Slow SQL: review the backend slow-query report weekly.
- AI cost: the "AI limits and usage" admin panel (ai_begin/ai_finish ledger).
- Error & service monitoring (`/monitoring`, feature `ops_monitoring`): admins plus named security viewers read; only admins change error status or thresholds (audited). Schedule POST `/api/public/jobs/health-checks` every 5 minutes with the cron secret (not scheduled yet; per-service intervals bound real polling). Retention is 30 days via `ops_monitoring_prune` — dry run by default and never scheduled; live pruning needs explicit approval. Alerts are in-app only.
- Job failures: admin_activity rows with outcome = failure/denied.

## Backups and restore

- The platform takes automatic daily database backups.
- App-level: every full replace creates a radar_snapshots row; restore via Manage → restore (dry run + typed confirmation). Test quarterly: export backup, restore into staging, compare item counts and checksum.

## Release checklist

1. `bun run ci` green. 2. Migrations are new files only (never edit applied ones). 3. Smoke test on preview. 4. Owner approval. 5. Publish. 6. Smoke test on production.

## Staging → production

Preview and published share one backend; schema changes therefore apply to both immediately. Ship migrations additive-first (expand → switch code → retire).

## Rollback / forward fix

- Code: restore an earlier version from project history, then publish.
- Schema: never drop; write a new forward-fix migration. Data: restore from radar_snapshots or a platform backup.
