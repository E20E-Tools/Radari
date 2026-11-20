-- One-time owner-authorized reset (2026-11-06): clears tracking/monitoring history.
-- Immutability triggers are suspended only for this transaction and re-enabled below.
DO $$
DECLARE t text;
  tabs text[] := ARRAY['request_decisions','request_assignments','technology_requests','review_events',
    'ai_suggestions','ai_suggestion_requests','ai_security_events','ai_usage_blocked','ai_usage',
    'assistant_logs','notifications','notification_outbox','ops_error_daily','ops_error_groups',
    'radar_events','radar_event_daily','radar_event_hourly','radar_event_limits','radar_event_visitors',
    'radar_item_daily','api_rate_limits','feature_flag_events','admin_change_reviews',
    'radar_change_events','security_events','security_events_archive','admin_activity'];
BEGIN
  DELETE FROM public.user_roles WHERE user_id IN
    ('eb32859d-0337-4184-b2dc-cb80fe6a3eb4','d2984c63-ee48-4a54-9d7f-1d3d880a7633');
  FOREACH t IN ARRAY tabs LOOP
    EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', t);
  END LOOP;
  FOREACH t IN ARRAY tabs LOOP
    EXECUTE format('DELETE FROM public.%I', t);
  END LOOP;
  FOREACH t IN ARRAY tabs LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', t);
  END LOOP;
END $$;