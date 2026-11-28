-- Staged (owner approved the change 2026-11-28; apply only after its rehearsal passes on CI):
-- the "weekly AI trends report is late" admin notice was sent again every week while the report
-- stayed late (dedupe key = the current week). It is now sent once per late period: the key is the
-- time of the last successful report, so a new notice comes only after a report has run and then
-- gone late again. Same checks, same message, same recipients; no table, grant or policy change.
-- Rehearsal: src/lib/trends-late-notice.db.test.ts.
CREATE OR REPLACE FUNCTION public.ops_trends_late_check() RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.ai_trends_state;
BEGIN
 IF NOT public.feature_enabled('job_alerts') THEN RETURN false; END IF;
 IF NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT public.feature_enabled('ai') THEN RETURN false; END IF;
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1;
 IF NOT FOUND OR NOT s.weekly_enabled OR s.lease_token IS NOT NULL THEN RETURN false; END IF;
 IF s.updated_at IS NOT NULL AND s.updated_at > now() - interval '8 days' THEN RETURN false; END IF;
 PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
   WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)),
   'ops:trends-late:since:' || coalesce(to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), 'never'),
   'ops_alert', 'ai-trends',
   'The weekly AI trends report is late. Check Monitoring, Scheduled jobs (the schedule needs CRON_SECRET), or run it from the Trends page.', '');
 RETURN true;
END $$;
