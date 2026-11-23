-- Owner request (24 Nov 2026): on/off switches for services that had none. All five start on,
-- so nothing changes until an admin switches one off in Settings > Features. Switching one off
-- stops only that service; stored data (cover dates, alerts, reports) is kept.
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any) VALUES
 ('review_cover',false,true,ARRAY['requests'],'{}'),
 ('job_alerts',false,true,'{}','{}'),
 ('trends_changes',false,true,ARRAY['ai_trends'],'{}'),
 ('move_note',false,true,'{}','{}'),
 ('stale_reviews',false,true,ARRAY['dashboard'],'{}')
ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('review_cover',true,'everyone','Backup reviewer while an admin is away'),
 ('job_alerts',true,'everyone','In-app alerts for failed scheduled jobs and a late trends report'),
 ('trends_changes',true,'everyone','Changes since the previous AI trends report'),
 ('move_note',true,'everyone','Latest ring move on technology pages'),
 ('stale_reviews',true,'everyone','Dashboard list of technologies waiting for a decision')
ON CONFLICT(key) DO NOTHING;

-- Off: reviews stay with the named reviewer (no redirect to the backup). Cover rows are kept.
CREATE OR REPLACE FUNCTION public.review_cover_for(_uid uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT c.backup_id FROM public.request_review_cover c
      WHERE public.feature_enabled('review_cover') AND c.admin_id = _uid
        AND current_date BETWEEN c.starts_on AND c.ends_on
        AND public.is_active_admin(c.backup_id) $$;

-- Off: a new cover cannot be set; clearing an existing one still works.
CREATE OR REPLACE FUNCTION public.review_cover_set(_backup uuid, _starts date, _ends date, _note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _backup IS NULL THEN
    DELETE FROM public.request_review_cover WHERE admin_id = uid;
    INSERT INTO public.admin_activity(user_id, email, action, target, details)
    VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'requests.review_cover_cleared', uid::text, NULL);
    RETURN;
  END IF;
  IF NOT public.feature_enabled('review_cover') THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
  IF NOT public.is_active_admin(_backup) OR _backup = uid THEN RAISE EXCEPTION 'backup_must_be_another_admin'; END IF;
  IF _ends < _starts OR _ends > _starts + 120 OR _ends < current_date THEN RAISE EXCEPTION 'invalid_dates'; END IF;
  INSERT INTO public.request_review_cover(admin_id, backup_id, starts_on, ends_on, note)
  VALUES (uid, _backup, _starts, _ends, left(coalesce(_note,''),300))
  ON CONFLICT (admin_id) DO UPDATE SET backup_id=EXCLUDED.backup_id, starts_on=EXCLUDED.starts_on,
    ends_on=EXCLUDED.ends_on, note=EXCLUDED.note, updated_at=now();
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'requests.review_cover_set', _backup::text,
          _starts::text || ' → ' || _ends::text);
  IF current_date BETWEEN _starts AND _ends THEN
    UPDATE public.request_assignments a SET reviewer_id = _backup
     FROM public.technology_requests r
     WHERE a.request_id = r.id AND a.reviewer_id = uid AND r.status IN ('pending','needs_info');
  END IF;
END $$;

-- Off: no in-app job alerts.
CREATE OR REPLACE FUNCTION public.ops_job_failed(_job text, _detail text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.feature_enabled('job_alerts') THEN RETURN; END IF;
 IF _job IS NULL OR _job !~ '^[a-z0-9-]{1,60}$' THEN RAISE EXCEPTION 'bad_request'; END IF;
 PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
   WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)),
   'ops:job-failed:' || _job || ':' || (now() AT TIME ZONE 'Asia/Riyadh')::date::text, 'ops_alert', _job,
   left('Scheduled job failed: ' || _job || coalesce(' (' || nullif(left(_detail, 160), '') || ')', '') || '. See Monitoring, Scheduled jobs.', 300), '');
END $$;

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
   'ops:trends-late:' || date_trunc('week', now() AT TIME ZONE 'UTC')::date::text, 'ops_alert', 'ai-trends',
   'The weekly AI trends report is late. Check Monitoring, Scheduled jobs (the schedule needs CRON_SECRET), or run it from the Trends page.', '');
 RETURN true;
END $$;
