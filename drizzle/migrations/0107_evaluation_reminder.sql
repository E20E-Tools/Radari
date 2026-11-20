-- Adoption controls; no existing rows, policies or settings are changed.
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any)
VALUES ('first_visit_tour',false,true,'{}','{}'),
 ('evaluation_reminder',false,false,ARRAY['reviews','follows'],'{}') ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason)
VALUES ('first_visit_tour',true,'everyone','Owner-approved adoption registration'),
 ('evaluation_reminder',false,'everyone','Owner-approved reminder; live delivery held') ON CONFLICT(key) DO NOTHING;

CREATE TABLE public.evaluation_reminder_settings (
 id boolean PRIMARY KEY DEFAULT true,
 stale_days integer NOT NULL DEFAULT 180 CHECK(stale_days BETWEEN 30 AND 730),
 delivery_released boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.evaluation_reminder_settings FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.evaluation_reminder_settings TO authenticated;
GRANT ALL ON public.evaluation_reminder_settings TO service_role;
ALTER TABLE public.evaluation_reminder_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY evaluation_settings_admin ON public.evaluation_reminder_settings FOR SELECT TO authenticated USING(public.is_active_admin(auth.uid()));
INSERT INTO public.evaluation_reminder_settings(id) VALUES(true);

CREATE TABLE public.evaluation_reminder_runs (
 month text PRIMARY KEY,
 ran_at timestamptz NOT NULL DEFAULT now(),
 result jsonb NOT NULL DEFAULT '{}'
);
REVOKE ALL ON public.evaluation_reminder_runs FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.evaluation_reminder_runs TO authenticated;
GRANT ALL ON public.evaluation_reminder_runs TO service_role;
ALTER TABLE public.evaluation_reminder_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY evaluation_runs_admin ON public.evaluation_reminder_runs FOR SELECT TO authenticated USING(public.is_active_admin(auth.uid()));

CREATE TABLE public.evaluation_reminder_email_sends (
 user_id uuid NOT NULL,
 month text NOT NULL,
 code text NOT NULL DEFAULT 'pending',
 claimed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,month)
);
REVOKE ALL ON public.evaluation_reminder_email_sends FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.evaluation_reminder_email_sends TO service_role;
ALTER TABLE public.evaluation_reminder_email_sends ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.notifications ADD COLUMN evaluation_items jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.notifications.evaluation_items IS 'Monthly evaluation digest public item IDs/names only; links use existing review functions.';

CREATE FUNCTION public.evaluation_reminder_require_admin() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_require_admin() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_require_admin() TO service_role;

CREATE FUNCTION public.evaluation_reminder_config() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 RETURN jsonb_build_object('staleDays',(SELECT stale_days FROM public.evaluation_reminder_settings WHERE id),
 'deliveryReleased',(SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),
 'lastRun',(SELECT jsonb_build_object('at',ran_at,'result',result) FROM public.evaluation_reminder_runs ORDER BY ran_at DESC LIMIT 1));
END $$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_config() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_config() TO authenticated,service_role;

CREATE FUNCTION public.evaluation_reminder_save(_days integer,_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 IF _days IS NULL OR _days NOT BETWEEN 30 AND 730 THEN RAISE EXCEPTION 'invalid_stale_days'; END IF;
 IF _reason IS NULL OR length(btrim(_reason))<5 OR length(_reason)>1000 THEN RAISE EXCEPTION 'reason_required'; END IF;
 UPDATE public.evaluation_reminder_settings SET stale_days=_days,updated_at=now() WHERE id;
 PERFORM public.audit_record(auth.uid(),'evaluation.settings','evaluation_reminder','success',btrim(_reason));
END $$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_save(integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_save(integer,text) TO authenticated,service_role;

-- Internal planner is private. It does not enqueue, record a run, or send.
CREATE FUNCTION public.evaluation_reminder_plan(_today date,_days integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH stale AS (
 SELECT i.id, coalesce(p.data->>'name',i.id) AS name,i.data->>'quadrant' AS quadrant,
 coalesce(s.owner_user_id,a.owner_id) AS owner,
 CASE WHEN coalesce(s.next_review,nullif(i.data->>'nextReviewDate','')::date)<_today THEN 'overdue' ELSE 'inactive' END AS reason
 FROM public.radar_items i JOIN public.radar_items_public p ON p.id=i.id
 LEFT JOIN public.technology_stewardship s ON s.item_id=i.id
 LEFT JOIN public.technology_access_state a ON a.item_id=i.id
 WHERE coalesce(s.next_review,nullif(i.data->>'nextReviewDate','')::date)<_today OR
 (SELECT max(d) FROM (
 SELECT s.last_reviewed AS d UNION ALL SELECT a.created_on UNION ALL
 SELECT max(e.created_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_change_events e WHERE e.item_id=i.id UNION ALL
 SELECT max(nullif(h->>'date','')::date) FROM jsonb_array_elements(coalesce(i.data->'history','[]')) h
 ) dates) <= _today-_days
 ), assigned AS (
 SELECT s.*,u.id AS recipient FROM stale s JOIN auth.users u ON (u.banned_until IS NULL OR u.banned_until<=now())
 AND (
 (s.owner IS NOT NULL AND u.id=s.owner) OR
 (s.owner IS NULL AND EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role='editor') AND public.perm_can_quadrant(u.id,s.quadrant,true)) OR
 (s.owner IS NULL AND public.is_active_admin(u.id) AND NOT EXISTS(
 SELECT 1 FROM public.user_roles r JOIN auth.users e ON e.id=r.user_id WHERE r.role='editor' AND (e.banned_until IS NULL OR e.banned_until<=now()) AND public.perm_can_quadrant(e.id,s.quadrant,true)))
 ) LEFT JOIN public.notification_preferences pref ON pref.user_id=u.id
 WHERE NOT coalesce(pref.unsubscribed_all,false)
 AND public.feature_allowed('reviews',u.id) AND public.feature_allowed('follows',u.id)
 ), grouped AS (
 SELECT recipient,jsonb_agg(jsonb_build_object('id',id,'name',name,'reason',reason) ORDER BY id) AS items FROM assigned GROUP BY recipient
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('userId',g.recipient,'label',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email,g.recipient::text),'items',g.items) ORDER BY g.recipient),'[]'::jsonb)
 FROM grouped g JOIN auth.users u ON u.id=g.recipient
$$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_plan(date,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_plan(date,integer) TO service_role;

CREATE FUNCTION public.evaluation_reminder_preview(_days integer DEFAULT 180) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 IF _days IS NULL OR _days NOT BETWEEN 30 AND 730 THEN RAISE EXCEPTION 'invalid_stale_days'; END IF;
 RETURN public.evaluation_reminder_plan((now() AT TIME ZONE 'Asia/Riyadh')::date,_days);
END $$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_preview(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_preview(integer) TO authenticated,service_role;

CREATE FUNCTION public.evaluation_reminder_run() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE today date:=(now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text:=to_char(today,'YYYY-MM'); cfg public.evaluation_reminder_settings;
 plan jsonb; recipient jsonb; key text; sent integer:=0; result jsonb;
BEGIN
 IF NOT public.feature_enabled('evaluation_reminder') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 SELECT * INTO cfg FROM public.evaluation_reminder_settings WHERE id;
 IF NOT cfg.delivery_released THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day:=date_trunc('month',today)::date;
 WHILE extract(isodow FROM first_day) IN (5,6) LOOP first_day:=first_day+1; END LOOP;
 IF today<>first_day THEN RETURN jsonb_build_object('skipped','not_first_working_day'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('evaluation:'||month_key));
 IF EXISTS(SELECT 1 FROM public.evaluation_reminder_runs WHERE month=month_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 plan:=public.evaluation_reminder_plan(today,cfg.stale_days);
 FOR recipient IN SELECT value FROM jsonb_array_elements(plan) LOOP
 key:='evaluation:'||month_key||':'||(recipient->>'userId');
 IF EXISTS(SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
 PERFORM public.notify_users(ARRAY[(recipient->>'userId')::uuid],key,'request_stage',NULL,
 'Monthly evaluation: '||jsonb_array_length(recipient->'items')||' technologies need review.','');
 UPDATE public.notification_outbox SET payload=payload||jsonb_build_object('evaluation_items',recipient->'items') WHERE event_key=key;
 UPDATE public.notifications SET evaluation_items=recipient->'items' WHERE dedupe_key=key AND user_id=(recipient->>'userId')::uuid;
 sent:=sent+1;
 END LOOP;
 result:=jsonb_build_object('recipients',sent,'month',month_key,'email','held');
 INSERT INTO public.evaluation_reminder_runs(month,result) VALUES(month_key,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_run() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_run() TO service_role;

-- Claim only opt-in recipients of this month's already-created in-app digest.
-- Missing configuration/held delivery never causes a claim or an email.
CREATE FUNCTION public.evaluation_reminder_email_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE month_key text:=to_char(now() AT TIME ZONE 'Asia/Riyadh','YYYY-MM'); result jsonb;
BEGIN
 IF NOT public.feature_enabled('evaluation_reminder') OR NOT coalesce((SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),false) THEN RETURN '[]'::jsonb; END IF;
 WITH candidates AS (
 SELECT n.user_id,u.email,n.evaluation_items FROM public.notifications n
 JOIN auth.users u ON u.id=n.user_id AND (u.banned_until IS NULL OR u.banned_until<=now())
 JOIN public.notification_preferences p ON p.user_id=n.user_id AND p.email_requested AND NOT p.unsubscribed_all
 WHERE n.dedupe_key='evaluation:'||month_key||':'||n.user_id::text AND u.email IS NOT NULL
 ), claimed AS (
 INSERT INTO public.evaluation_reminder_email_sends(user_id,month)
 SELECT user_id,month_key FROM candidates ON CONFLICT DO NOTHING RETURNING user_id
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('userId',c.user_id,'email',c.email,'items',c.evaluation_items)),'[]'::jsonb) INTO result
 FROM candidates c JOIN claimed x ON x.user_id=c.user_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_email_claim() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_email_claim() TO service_role;
