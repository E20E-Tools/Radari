-- Owner-approved (24 Nov 2026).
-- 1. Keep the previous AI trends report so the Trends page can show what changed, at no AI cost.
-- 2. In-app alerts to active admins when a scheduled job fails or the weekly trends report is late.
--    One alert per job per day and one per late week (dedupe keys); no email is sent from here.

ALTER TABLE public.ai_trends_state ADD COLUMN IF NOT EXISTS previous_report jsonb;
ALTER TABLE public.ai_trends_state ADD COLUMN IF NOT EXISTS previous_period date;

CREATE OR REPLACE FUNCTION public.ai_trends_finish(_token uuid, _report jsonb, _model text, _host text, _error text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.ai_trends_state;
BEGIN
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token OR s.lease_until<=now() THEN RETURN false; END IF;
 IF _report IS NOT NULL AND (_error IS NOT NULL OR jsonb_typeof(_report)<>'object' OR jsonb_typeof(_report->'technologies') IS DISTINCT FROM 'array' OR length(_report::text)>100000 OR length(_model)>200 OR length(_host)>250) THEN RAISE EXCEPTION 'invalid_report'; END IF;
 UPDATE public.ai_trends_state SET
  previous_report=CASE WHEN _report IS NOT NULL AND report IS NOT NULL THEN report ELSE previous_report END,
  previous_period=CASE WHEN _report IS NOT NULL AND report IS NOT NULL THEN period ELSE previous_period END,
  report=CASE WHEN _report IS NOT NULL THEN _report ELSE report END,
  updated_at=CASE WHEN _report IS NOT NULL THEN now() ELSE updated_at END,
  period=CASE WHEN _report IS NOT NULL THEN date_trunc('week',now() AT TIME ZONE 'UTC')::date ELSE period END,
  model=CASE WHEN _report IS NOT NULL THEN _model ELSE model END,
  provider_host=CASE WHEN _report IS NOT NULL THEN _host ELSE provider_host END,
  paused=CASE WHEN _report IS NOT NULL THEN NULL ELSE left(coalesce(_error,'unknown_outcome'),60) END,
  lease_token=NULL,lease_until=NULL WHERE id=1;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.ai_trends_read() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.feature_allowed('ai_trends',auth.uid()) THEN RAISE EXCEPTION 'feature_disabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
 RETURN (SELECT jsonb_build_object('report',report,'updatedAt',updated_at,'period',period,'paused',paused,'running',lease_token IS NOT NULL,'weeklyEnabled',weekly_enabled,
   'previous', CASE WHEN previous_report IS NULL THEN NULL ELSE jsonb_build_object('period',previous_period,
     'rings',(SELECT coalesce(jsonb_object_agg(t->>'ref', t->>'suggestedRing'),'{}'::jsonb)
              FROM jsonb_array_elements(coalesce(previous_report->'technologies','[]'::jsonb)) t WHERE t ? 'ref')) END)
   FROM public.ai_trends_state WHERE id=1);
END $$;

-- Service-only: alert active admins once per job per Riyadh day when a scheduled job fails.
CREATE OR REPLACE FUNCTION public.ops_job_failed(_job text, _detail text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF _job IS NULL OR _job !~ '^[a-z0-9-]{1,60}$' THEN RAISE EXCEPTION 'bad_request'; END IF;
 PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
   WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)),
   'ops:job-failed:' || _job || ':' || (now() AT TIME ZONE 'Asia/Riyadh')::date::text, 'ops_alert', _job,
   left('Scheduled job failed: ' || _job || coalesce(' (' || nullif(left(_detail, 160), '') || ')', '') || '. See Monitoring, Scheduled jobs.', 300), '');
END $$;
REVOKE ALL ON FUNCTION public.ops_job_failed(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_job_failed(text, text) TO service_role;

-- Service-only: when the weekly report is switched on but none has been saved for 8 days, alert
-- active admins once for that week. Returns true when the report is late.
CREATE OR REPLACE FUNCTION public.ops_trends_late_check() RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.ai_trends_state;
BEGIN
 IF NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT public.feature_enabled('ai') THEN RETURN false; END IF;
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1;
 IF NOT FOUND OR NOT s.weekly_enabled OR s.lease_token IS NOT NULL THEN RETURN false; END IF;
 IF s.updated_at IS NOT NULL AND s.updated_at > now() - interval '8 days' THEN RETURN false; END IF;
 PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
   WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)),
   'ops:trends-late:' || date_trunc('week', now() AT TIME ZONE 'UTC')::date::text, 'ops_alert', 'ai-trends',
   'The weekly AI trends report is late. Check Monitoring, Scheduled jobs (the schedule needs CRON_SECRET), or run it from the Trends page.', '');
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.ops_trends_late_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_trends_late_check() TO service_role;
