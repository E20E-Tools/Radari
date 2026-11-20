-- Phase 9 data cleanup — DRY RUN BY DEFAULT. Read-only counts of the only candidates found
-- with an established, mechanical expiry. Nothing is deleted unless :execute is set to 'yes'
-- AND the operator has independent authorization (see docs/DATA-CLEANUP.md).
--   psql -v execute=no  -f scripts/data-cleanup-dryrun.sql   -- dry run (default)
--   psql -v execute=yes -f scripts/data-cleanup-dryrun.sql   -- only on an approved target
\set ON_ERROR_STOP 1
\if :{?execute}
\else
  \set execute no
\endif
BEGIN;
-- Candidate 1: expired public API rate-limit windows. Rate limiting reads only the current
-- day/window (api_rate_hit / api_rate_hit_window); keys are daily hashes with no personal data.
-- Retention is aligned with the live retention_prune (7 days). Rows with limited_count > 0 are
-- a source for security events (security_event_source) and are NEVER removed by this script.
SELECT 'api_rate_limits older than 7 days, never limited' AS candidate, count(*) AS rows
  FROM public.api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0;
-- Reference check: no foreign keys point at api_rate_limits.
SELECT count(*) AS inbound_foreign_keys FROM pg_constraint
 WHERE contype = 'f' AND confrelid = 'public.api_rate_limits'::regclass;
\if :execute
  -- Batched, repeatable; recovery: windows are recomputed from new traffic (no history kept).
  DELETE FROM public.api_rate_limits
   WHERE ctid IN (SELECT ctid FROM public.api_rate_limits
                   WHERE window_start < now() - interval '7 days' AND limited_count = 0 LIMIT 5000);
  SELECT 'remaining expired windows' AS check, count(*) FROM public.api_rate_limits
   WHERE window_start < now() - interval '7 days' AND limited_count = 0;
  COMMIT;
\else
  ROLLBACK;
\endif
