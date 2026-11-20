-- CANDIDATE — NOT APPLIED. Requires separate owner approval before it enters Drizzle history.
-- Retention alignment (review 2026-11-10):
--  * api_rate_hit's opportunistic prune deleted every rate window older than 1 day, including
--    windows with limited_count > 0 that feed security events, while retention_prune kept 7 days.
--    Both now delete only windows older than 7 days with limited_count = 0.
--  * retention_prune's dry run and real run now use the identical notification_outbox predicate.
--  * Matches scripts/data-cleanup-dryrun.sql (7 days, limited_count = 0).
-- Bodies are the live definitions (identical to 0047 / 0005 lineage) with only these lines changed.
-- Rollback: re-run the previous definitions from drizzle/migrations/0047_r24_retention.sql and the
-- live api_rate_hit body (1-day prune). No rows are changed by applying this file.

CREATE OR REPLACE FUNCTION public.api_rate_hit(_client text, _endpoint text, _tier text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _limit integer; _win timestamptz := date_trunc('minute', now()); _count integer;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _endpoint IS NULL OR length(_endpoint) > 40 THEN
    RETURN jsonb_build_object('allowed', false, 'limit', 0, 'remaining', 0, 'reset', extract(epoch FROM _win + interval '1 minute')::bigint);
  END IF;
  _limit := CASE _tier WHEN 'api_key' THEN 1000 WHEN 'authenticated' THEN 100 ELSE 10 END;
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _endpoint, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > _limit THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _endpoint AND window_start = _win;
  END IF;
  -- Opportunistic prune uses the same rule as retention_prune: 7 days, never limited windows.
  IF random() < 0.02 THEN DELETE FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0; END IF;
  RETURN jsonb_build_object('allowed', _count <= _limit, 'limit', _limit, 'remaining', greatest(_limit - _count, 0),
    'reset', extract(epoch FROM _win + interval '1 minute')::bigint);
END $function$;

CREATE OR REPLACE FUNCTION public.retention_prune(_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r jsonb := '{}'::jsonb;
  n bigint;
BEGIN
  -- Visitor activity: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_events WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM radar_events WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_activity', n);

  -- Temporary visitor fingerprints: 30 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_event_visitors WHERE day < current_date - 30;
  ELSE DELETE FROM radar_event_visitors WHERE day < current_date - 30; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_fingerprints', n);

  -- Rate-limit records: 7 days
  -- Windows that recorded a blocked request (limited_count > 0) are security evidence and are kept.
  IF _dry_run THEN
    SELECT (SELECT count(*) FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0)
         + (SELECT count(*) FROM radar_event_limits WHERE window_start < now() - interval '7 days') INTO n;
  ELSE
    DELETE FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0; GET DIAGNOSTICS n = ROW_COUNT;
    WITH d AS (DELETE FROM radar_event_limits WHERE window_start < now() - interval '7 days' RETURNING 1)
      SELECT n + count(*) INTO n FROM d;
  END IF;
  r := r || jsonb_build_object('rate_limits', n);

  -- User notifications: 180 days (before the outbox, which they reference)
  IF _dry_run THEN SELECT count(*) INTO n FROM notifications WHERE created_at < now() - interval '180 days';
  ELSE DELETE FROM notifications WHERE created_at < now() - interval '180 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('user_notifications', n);

  -- Notification queue: processed more than 90 days ago and no longer referenced
  IF _dry_run THEN
    SELECT count(*) INTO n FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
  ELSE
    -- Same predicate as the dry run, so the preview counts exactly what this deletes.
    DELETE FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('notification_queue', n);

  -- AI usage: 12 months
  IF _dry_run THEN SELECT count(*) INTO n FROM ai_usage WHERE started_at < now() - interval '12 months';
  ELSE DELETE FROM ai_usage WHERE started_at < now() - interval '12 months'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('ai_usage', n);

  -- Assistant question logs: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM assistant_logs WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM assistant_logs WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('assistant_logs', n);

  -- Radar backups: keep the newest 20
  IF _dry_run THEN
    SELECT count(*) INTO n FROM (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20) s;
  ELSE
    DELETE FROM radar_snapshots WHERE id IN (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20);
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('radar_backups', n);

  RETURN r || jsonb_build_object('dry_run', _dry_run);
END $function$;

REVOKE ALL ON FUNCTION public.retention_prune(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retention_prune(boolean) TO service_role;
REVOKE ALL ON FUNCTION public.api_rate_hit(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_rate_hit(text, text, text) TO service_role;
