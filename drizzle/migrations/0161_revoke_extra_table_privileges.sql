-- Least privilege, follow-up to 0148 (found 2026-11-27 while verifying 0160). Staged 2026-11-27; NOT
-- applied to hosted, awaiting owner approval (root-57: move into Drizzle history byte-for-byte when
-- applied).
--
-- The migration role's default privileges (`ALTER DEFAULT PRIVILEGES FOR ROLE postgres`) still give
-- `anon` and `authenticated` TRUNCATE, REFERENCES and TRIGGER on every new public table; 0148 removed
-- only MAINTAIN. Hosted check on 2026-11-27: `authenticated` holds all three on 6 tables
-- (admin_account_action_requests, admin_identity_executions, admin_identity_reconciliations,
-- admin_identity_rollout, ai_dashboard_panels, ai_dashboard_panel_pins) and `anon` on the four
-- admin_* tables. TRUNCATE ignores row-level security, so these grants are wider than any policy.
-- PostgREST offers no TRUNCATE, REFERENCES or TRIGGER and browser roles cannot log in directly, so
-- this closes a defence-in-depth gap rather than a reachable hole.
--
-- 1. TRUNCATE, REFERENCES and TRIGGER are revoked from anon and authenticated on every public table.
--    Browser roles never need them; definer functions run as their owner and are unaffected.
-- 2. On the four admin_* tables anon also loses SELECT/INSERT/UPDATE/DELETE. They have row-level
--    security and no policy for anon, so anon can do nothing there today; the grant just goes too.
--    authenticated keeps its grants (the active-admin read policy needs SELECT).
-- 3. New tables created by the migration role stop receiving the three privileges. Defaults owned by
--    the platform role (supabase_admin) need the authorized operator, as in R01.
-- SELECT/INSERT/UPDATE/DELETE for authenticated and every RLS policy stay unchanged. Idempotent.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'm')
  LOOP
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM anon, authenticated', t.relname);
  END LOOP;
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND c.relname IN ('admin_account_action_requests', 'admin_identity_executions',
                        'admin_identity_reconciliations', 'admin_identity_rollout')
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t.relname);
  END LOOP;
END $$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;

-- Verification (expect 0 rows):
-- SELECT c.relname, r.rolname, p.priv FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--   CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
--   CROSS JOIN (VALUES ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS p(priv)
--  WHERE n.nspname = 'public' AND c.relkind IN ('r','p','m')
--    AND has_table_privilege(r.rolname, c.oid, p.priv);
