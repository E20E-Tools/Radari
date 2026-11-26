# Features — agent rules

## root-43

- Feature reads: outage reuses last good server flags (cleared on admin change) else denies non-core. Shared request checks handle outages; hooks/guards stay separate from views.

## root-53

- Register new pages, server functions, APIs/jobs in `features.ts`; guard with `requireFeature`/middleware and database gates for direct RPCs/writes. Core services cannot be disabled or audience-limited.

## lib-09

- Feature Settings uses installed registry keys for readiness and `feature-impact.ts` for recursive role-specific availability diffs; missing keys remain pending so the UI cannot imply an uninstalled gate is enforced. Candidate registry/Demo/review changes run only in dedicated disposable rehearsals pending production approval.

## Staged services

- Services whose registry rows exist only in `supabase/pending/` are listed in `STAGED_FEATURE_KEYS` (`features.ts`), stay `defaultOn: false`, and registry DB checks expect them only once their rows are installed; remove the key when the SQL is applied. Why: the current-schema suite must keep comparing installed rows exactly without failing on unapproved SQL.
