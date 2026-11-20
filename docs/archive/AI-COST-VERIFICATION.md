# AI cost implementation verification

Changes remain in the Security audit dashboard draft. No publishing, hosted-data edits, notifications, external AI calls or retention deletion were performed.

## Delivered

Settings → AI: summary, UTC date/provider/model/account/status filters, day/week/month trends, provider/model comparison, request metadata, immutable pricing revisions, budget reservations and configurable warnings. Settings → Reports: aggregated, audited formula-safe CSV export.

The existing provider integrations now attribute admission and settlement through the shared budget path; no competing budget was created. Historical rows retain unknown provenance.

## Files

- Accounting: `src/lib/ai-cost.ts`, `ai-cost.functions.ts`, `ai-budget.ts`, `ai-usage.ts`.
- Provider paths: `ai-batch.server.ts`, `assistant.functions.ts`, `analyst.functions.ts`, `ai-json.server.ts`, `ai-classify.functions.ts`.
- UI: `src/components/AiCostAnalytics.tsx`, `AiBudgetSection.tsx`, `src/routes/_authenticated/manage.tsx`.
- Registration/documentation: `src/lib/features.ts`, `src/lib/AGENTS.md`, `docs/AI-COST-ANALYTICS.md`, `roadmap.md`.
- Tests: `ai-cost.test.ts`, `ai-cost-analytics.db.test.ts`, `ai-entry-points.test.ts`, `ai-usage.test.ts`, `ai-batch.test.ts`, `ai-settle-failure.test.ts`, `rls.db.test.ts`; runner `scripts/db-test.ts`.
- Draft example configuration: `db/seed.sql` supplies missing singleton settings, no real identities or financial history.
- Recorded database changes: `0070_ai_cost_analytics.sql` and `0071_ai_cost_access_boundary.sql`. First adds attribution, immutable pricing and guarded financial functions; second restricts direct ledger reads to active/MFA-eligible admins and requires existing budget configuration. No historical migration was rewritten.

## Exact checks

- Shared units: **775 passed, 0 failed** across 98 files.
- Own-process AI entry-point tests: **88 passed, 0 failed**.
- Focused isolated accounting, concurrency and function-boundary run: **109 passed, 0 failed** (before the final additional direct-ledger test).
- Final complete isolated database suite: **370 passed, 1 failed** across 20 files, 838 assertions. The failure is the existing U12 editor browser acceptance check terminated after 260 seconds (exit 143). No test was skipped or weakened.
- ESLint: passed; existing synckit worker-environment warning remains.
- Formatting: passed.
- Migration validation: passed, **72 recorded changes**.
- Automatic preview compilation: **build OK**, latest recorded 2026-11-04 11:46:23 UTC. A separate manual production build/typecheck was not run; the platform runs these automatically.
- Signed-in dashboard browser flow: **not verified**. Supabase `getUser` is blocked by existing CSP; generated proxy host contains an underscore and cannot be expressed as an exact CSP source. Production authentication/CSP were preserved. UI cannot be asserted correct visually without a compatible draft connection.

## Release status

Not fully release-verified: the isolated browser test and signed-in cost dashboard flow remain unresolved. Tests establish accounting, access and concurrency rules, not visual or real-provider quality. No provider prices or historical costs were invented. See accounting document for provider-reported versus invoice costs, aggregate multi-call attribution and single-organization scope.
