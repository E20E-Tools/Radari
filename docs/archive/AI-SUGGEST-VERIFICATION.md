# AI Suggest verification — 2026-11-06

## Scope and files

- `supabase/tests/ai-suggest-admin-only-rehearsal.sql`: forward-only replacement of the individual review RPC; authorizes only `is_active_admin(auth.uid()) IS TRUE`, preserves feature checks, mutation behavior and trusted audit, with explicit authenticated/service execution grants and no anonymous execution.
- `src/lib/ai-suggest-permissions.db.test.ts`: real authenticated SQL calls, not source-text checks.
- `scripts/db-test.ts`: dedicated isolated rehearsal selection; `AI_SUGGEST_BASELINE=1` omits the candidate to demonstrate the original editor bypass. Candidate is excluded from baseline-wide suites until installation approval.
- `src/lib/ai-suggest.ts`: shared nine-field table for CSV/Excel; CSV format unchanged.
- `src/lib/ai-suggest.test.ts`: shared export data including quoted commas, multiline reasons and both decisions/sections.
- `src/routes/_authenticated/ai-suggest.tsx`: Excel button, busy state and failure message, existing report exporter (lazy XLSX), no authorization change.
- `src/lib/AGENTS.md`, `roadmap.md`: architecture and status.

## Results

- Baseline: `AI_SUGGEST_BASELINE=1 bun run test:db -- src/lib/ai-suggest-permissions.db.test.ts`: exactly two expected failures, editor acceptance and dismissal unexpectedly succeed.
- Candidate: `bun run test:db -- src/lib/ai-suggest-permissions.db.test.ts`: 8 passed, none skipped. Editor decisions raise `42501/forbidden`; complete suggestion and audit state unchanged. Active-admin acceptance/dismissal and trusted audit pass. Viewer, suspended admin, missing identity and disabled feature refused.
- Related baseline regressions: `bun run test:db -- src/lib/ai-usage-permissions.db.test.ts src/lib/rls.db.test.ts`: 153 passed, none skipped.
- `bunx vitest run src/lib/ai-suggest.test.ts`: 4 passed. Edited-file ESLint passed. Automatic preview build OK. `bun run check:migrations`: 76 existing migrations OK.
- Browser: a temporary Playwright script under `/tmp/browser/ai-suggest-export/` exercised the actual AI Suggest page on the isolated local app/backend with synthetic SQL rows. Admin 1280×1800 and editor 390×844 each downloaded `ai-suggest-2026-11.xlsx`. Openpyxl verified one `AI Suggest` worksheet, nine columns, both records, multiline/comma/quote preservation, ring decisions, and no formula cells. Screenshots visually checked; no overflow, page errors or foreign requests. Fonts answered locally to avoid intentionally blocked external-font noise.
- Fixture-only note: the old snapshot's period regex loses backslashes under its legacy string settings. Only the throwaway browser fixture replaced that check with the equivalent `[0-9]` pattern; committed snapshot and hosted schema unchanged. This is not evidence of a hosted defect.

## Installation boundary

Initial preparation performed no hosted writes. On November 6 at 07:30 UTC the owner explicitly approved production installation after migration/rollback review. The migration tool installed `drizzle/migrations/0076_ai_suggest_admin_only.sql`; live catalog confirms the active-admin guard, postgres owner, SECURITY DEFINER, `public, pg_temp` search_path, authenticated/service execution and no anonymous execution. Before/after full-row digests and counts match for suggestions, private/public radar and audit history. The migration tool appended a final newline to the SQL; otherwise the tested candidate and installed SQL match. Dedicated permission tests now load the actual installed migration. See `docs/archive/AI-SUGGEST-PERMISSION-ROLLBACK.md` for recovery safeguards and evidence. No production review decisions, data changes, notifications, paid AI, schedules or publication were performed. Excel remains in the unpublished preview.
