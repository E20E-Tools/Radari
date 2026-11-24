-- Read-only facts for the System status drift check (owner-approved 24 Nov 2026): the switch
-- registry and how many migrations are applied. Service-only; no data or settings change.
CREATE OR REPLACE FUNCTION public.release_drift_facts() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n bigint := 0; last_at bigint;
BEGIN
  -- The migration table lives in the drizzle schema, which local test databases do not have.
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
    EXECUTE 'SELECT count(*), max(created_at) FROM drizzle.__drizzle_migrations' INTO n, last_at;
  END IF;
  RETURN jsonb_build_object(
    'features', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', key, 'core', core, 'default_on', default_on,
                   'depends_on', to_jsonb(depends_on), 'depends_on_any', to_jsonb(depends_on_any)) ORDER BY key), '[]')
                 FROM public.feature_registry),
    'migrations', n,
    'last_migration_at', last_at);
END $$;
REVOKE ALL ON FUNCTION public.release_drift_facts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_drift_facts() TO service_role;
