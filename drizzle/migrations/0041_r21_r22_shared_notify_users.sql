-- R21+R22 step 5: shared notify_users. Adds kinds 'discussion' and 'team_hold';
-- legacy Arabic title column kept but written blank (R16). Additive; grants unchanged.
CREATE OR REPLACE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security','board','discussion','team_hold') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
 INSERT INTO public.notification_outbox(event_key,kind,item_id,payload,processed_at,attempts)
 VALUES (_key,_kind,_item,jsonb_build_object('title_en',left(_en,300),'title_ar',''),now(),1)
 ON CONFLICT(event_key) DO NOTHING RETURNING id INTO _outbox;
 IF _outbox IS NULL THEN SELECT id INTO _outbox FROM public.notification_outbox WHERE event_key=_key; END IF;
 INSERT INTO public.notifications(user_id,outbox_id,dedupe_key,kind,item_id,title_en,title_ar,delivery,email_status)
 SELECT DISTINCT u.id,_outbox,_key,_kind,_item,left(_en,300),'',
   CASE WHEN coalesce(p.instant,true) THEN 'instant' ELSE 'digest' END,
   CASE WHEN coalesce(p.email_requested,false) THEN 'unavailable' ELSE 'not_requested' END
 FROM unnest(_user_ids) AS u(id)
 LEFT JOIN public.notification_preferences p ON p.user_id=u.id
 WHERE u.id IS NOT NULL AND NOT coalesce(p.unsubscribed_all,false)
 ON CONFLICT(user_id,dedupe_key) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.notify_users(uuid[], text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_users(uuid[], text, text, text, text, text) TO service_role;