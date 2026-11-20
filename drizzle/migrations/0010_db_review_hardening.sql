-- FIX-12: remove unused visitor grants on locked tables (RLS already denied them) and pin pg_temp last in definer search paths.
REVOKE ALL ON public.admin_bootstrap, public.admin_credential_requests, public.ai_budget_settings,
  public.ai_provider_settings, public.api_rate_limits, public.email_server_settings, public.radar_analytics_salt,
  public.radar_event_hourly, public.radar_event_limits, public.radar_event_visitors, public.radar_item_daily,
  public.radar_replace_ops, public.team_webhook_queue, public.team_webhooks, public.webhook_channels,
  public.webhook_deliveries FROM anon;

DO $$
DECLARE r record; sp text;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, (SELECT substring(c FROM 'search_path=(.*)') FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%') AS cur
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    IF r.cur IS NULL OR r.cur ~ 'pg_temp' THEN CONTINUE; END IF;
    sp := r.cur || ', pg_temp';
    EXECUTE format('ALTER FUNCTION %s SET search_path = %s', r.sig, sp);
  END LOOP;
END $$;