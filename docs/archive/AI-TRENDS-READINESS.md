# AI trends and Radar History — candidate readiness

## Delivered

- `/history`: year, month, within-month week dropdowns; end-of-period snapshot capped at today; existing approximate ring reconstruction retained.
- Expanded per-technology insight benefits, viability, radar suitability and applications; provider/model and budgets unchanged.
- `/trends`: optional default-off `ai_trends` panel with last successful date, admin refresh, preserved result after failure and general-knowledge disclaimer.
- Shared one-call bounded refresh uses existing provider runner and accounting. Service-only atomic claim/finish, deduplication, lease fencing, fail-closed uncertain outcome and direct-RPC audience checks.
- Weekly handler prepared under `/api/public/jobs/ai-trends`; cron authentication required. Candidate SQL allows only current Monday-UTC week keys with live lease and preserves monthly admission. Weekly activation defaults off; no schedule created.

## Verification

- 899 unit tests + 88 AI entry-point tests pass.
- 20 isolated candidate checks pass, including 4 browser flows (admin/viewer at 1280 and 390px) with real local report reads and mocked immediate refresh success/failure; no external data/provider traffic.
- Browser uncovered and fixed explicit UTC-offset timestamp validation. Candidate review uncovered and fixed direct RPC feature-audience bypass, uncertain-outcome manual replay and silently truncated context.
- Changed-file lint passed; preview reports build OK. Full baseline database regression was not rerun for this task.

## Not activated / remaining rollout checks

`supabase/tests/ai-trends-rehearsal.sql` is NOT a hosted migration. Prepare/review an additive forward migration and obtain separate hosted approval; register/enable service and weekly opt-in only with approval, then create the managed schedule. No hosted settings, rows, grants, schedule or publication changed.

Live provider generation and actual scheduled delivery remain unverified. Synthetic browser refresh deliberately mocks inference; SQL and orchestration tests independently exercise publication/failure fencing. True overlapping-session race, complete monthly attributed-admission compatibility and final production migration rehearsal need further acceptance before activation. Generated information uses model knowledge, not a verified current web feed.
