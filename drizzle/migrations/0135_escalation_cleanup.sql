-- Owner-approved improvements (21 Nov 2026):
-- 1) request_escalate_overdue(): requests past their stage deadline notify (in-app, once per
--    request and deadline) the reviewers assigned to the current stage — or their backup while
--    away — and otherwise every active admin. Run when an admin opens Requests, or by a job.
-- 2) data_cleanup(_dry_run): one admin entry point for the existing retention functions
--    (retention_prune, security_events_prune, ops_monitoring_prune, audit_prune). The preview
--    deletes nothing; a run is logged. Retention periods are unchanged.

CREATE OR REPLACE FUNCTION public.request_escalate_overdue()
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid(); r record; who uuid[]; k text; n int := 0;
BEGIN
  IF NOT ((uid IS NULL AND (auth.role() = 'service_role' OR session_user = 'postgres')) OR public.is_active_admin(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  FOR r IN SELECT * FROM public.technology_requests
           WHERE status = 'pending' AND stage_due_at IS NOT NULL AND stage_due_at < now() LOOP
    SELECT array_agg(DISTINCT coalesce(public.review_cover_for(a.reviewer_id), a.reviewer_id)) INTO who
      FROM public.request_assignments a WHERE a.request_id = r.id AND a.stage = r.stage;
    IF who IS NULL OR cardinality(who) = 0 THEN who := public.active_admin_ids(); END IF;
    k := 'request-overdue:' || r.id || ':' || to_char(r.stage_due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD');
    IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = k) THEN
      PERFORM public.notify_users(who, k, 'request_stage', r.item_id,
        'Overdue request needs a decision: ' || left(coalesce(r.payload->>'name', ''), 120), '');
      UPDATE public.notifications SET request_id = r.id WHERE dedupe_key = k AND request_id IS NULL;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.request_escalate_overdue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_escalate_overdue() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.data_cleanup(_dry_run boolean DEFAULT true)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid(); dry boolean := coalesce(_dry_run, true); out jsonb; audit bigint;
BEGIN
  IF NOT ((uid IS NULL AND (auth.role() = 'service_role' OR session_user = 'postgres')) OR public.is_active_admin(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  out := jsonb_build_object(
    'general', public.retention_prune(dry),
    'security_events', public.security_events_prune(dry),
    'monitoring', public.ops_monitoring_prune(dry));
  IF dry THEN
    SELECT count(*) INTO audit FROM public.admin_activity WHERE created_at < now() - interval '730 days';
  ELSE
    audit := public.audit_prune();
    INSERT INTO public.admin_activity(user_id, email, action, details, source)
    VALUES (uid, (SELECT email FROM auth.users WHERE id = uid), 'data.cleanup', left(out::text, 1500), 'database');
  END IF;
  RETURN out || jsonb_build_object('change_log_over_2_years', audit, 'dry_run', dry);
END $$;
REVOKE ALL ON FUNCTION public.data_cleanup(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.data_cleanup(boolean) TO authenticated, service_role;
