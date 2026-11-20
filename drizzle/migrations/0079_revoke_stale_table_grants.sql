-- Least privilege: these tables are reached only through service role or definer functions.
-- TRUNCATE bypasses RLS, so stale table-level grants to anon/authenticated are removed.
DO $g$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_model_prices','ai_price_versions','ai_trends_requests','ai_trends_state',
    'dependency_advisories','dependency_ingest_nonces','dependency_monitor_settings','dependency_scan_reports']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
      EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    END IF;
  END LOOP;
  -- Admin-only SELECT policies exist on these two; keep read for signed-in users (RLS limits rows).
  IF to_regclass('public.ai_model_prices') IS NOT NULL THEN
    GRANT SELECT ON public.ai_model_prices TO authenticated;
  END IF;
  IF to_regclass('public.ai_price_versions') IS NOT NULL THEN
    GRANT SELECT ON public.ai_price_versions TO authenticated;
  END IF;
END $g$;