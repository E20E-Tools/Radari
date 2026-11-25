-- STAGED: owner review and separate application approval required (rule root-57).
-- Least privilege: PostgreSQL 17 MAINTAIN (VACUUM, ANALYZE, REINDEX, CLUSTER, REFRESH MATERIALIZED
-- VIEW, LOCK TABLE) is not needed by browser roles. The schema snapshot grants it to `authenticated`
-- on 57 tables and to `anon` on 33 tables, a leftover of broad default grants (see open item R01).
-- Only MAINTAIN is revoked; SELECT/INSERT/UPDATE/DELETE grants and every RLS policy stay unchanged.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'm')
  LOOP
    EXECUTE format('REVOKE MAINTAIN ON TABLE public.%I FROM anon, authenticated', t.relname);
  END LOOP;
END $$;

-- New tables created by the migration role stop receiving MAINTAIN for browser roles.
-- Defaults owned by the platform role (supabase_admin) need the authorized operator, as in R01.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE MAINTAIN ON TABLES FROM anon, authenticated;

-- Verification (expect 0 rows):
-- SELECT c.relname, r.rolname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--   CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
--  WHERE n.nspname = 'public' AND c.relkind IN ('r','p','m')
--    AND has_table_privilege(r.rolname, c.oid, 'MAINTAIN');
