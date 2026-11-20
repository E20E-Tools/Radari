-- Committee follow-ups: action status on finalized minutes, meeting reminders, technology-page
-- decision read, weekly digest email opt-in, and removal of retired Arabic AI drafts.

CREATE OR REPLACE FUNCTION public.committee_finalized_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _mid uuid; _skip text[] := ARRAY['applied_change_event_id','applied_at','applied_by','item_id'];
BEGIN
  IF TG_TABLE_NAME = 'committee_meetings' THEN
    IF OLD.status = 'finalized' THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  _mid := CASE WHEN TG_OP = 'DELETE' THEN OLD.meeting_id ELSE NEW.meeting_id END;
  IF EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _mid AND status = 'finalized')
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = OLD.meeting_id AND status = 'finalized')) THEN
    IF TG_TABLE_NAME = 'committee_agenda_items' AND TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - _skip) = (to_jsonb(OLD) - _skip) THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME = 'committee_actions' AND TG_OP = 'UPDATE'
       AND current_setting('app.committee_action_status', true) = 'on'
       AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'meeting_finalized';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.committee_finalized_guard() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.committee_action_set_status(_id uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _old text;
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL OR _status NOT IN ('open','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT status INTO _old FROM public.committee_actions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _old = _status THEN RETURN; END IF;
  PERFORM set_config('app.committee_action_status', 'on', true);
  UPDATE public.committee_actions SET status = _status WHERE id = _id;
  PERFORM set_config('app.committee_action_status', 'off', true);
  PERFORM public.committee_audit('committee.action_status', _id::text, _old || ' -> ' || _status);
END $$;
REVOKE ALL ON FUNCTION public.committee_action_set_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.committee_action_set_status(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security','board','discussion','team_hold','committee') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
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

CREATE FUNCTION public.committee_reminder_run(_now timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cad text; _last timestamptz; _next timestamptz; _days numeric; _thr int; _sent int := 0;
  _ids uuid[]; _m record; _key text;
BEGIN
  IF NOT public.feature_enabled('governance_committee') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
  SELECT array_agg(DISTINCT x) INTO _ids FROM (
    SELECT unnest(public.active_admin_ids()) AS x
    UNION SELECT user_id FROM public.committee_managers WHERE public.is_not_suspended(user_id)) s;
  IF _ids IS NULL THEN RETURN jsonb_build_object('sent', 0); END IF;
  SELECT cadence INTO _cad FROM public.committee_settings WHERE id = 1;
  SELECT max(meets_at) INTO _last FROM public.committee_meetings WHERE status <> 'draft';
  IF _last IS NOT NULL THEN
    _next := _last + CASE WHEN coalesce(_cad,'quarterly') = 'semiannual' THEN interval '6 months' ELSE interval '3 months' END;
    _days := extract(epoch FROM (_next - _now)) / 86400;
    _thr := CASE WHEN _days > 0 AND _days <= 3 THEN 3 WHEN _days > 0 AND _days <= 14 THEN 14 END;
    IF _thr IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE meets_at > _last AND status = 'draft') THEN
      _key := 'committee:suggested:' || to_char(_next AT TIME ZONE 'UTC', 'YYYY-MM-DD') || ':' || _thr;
      IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
        PERFORM public.notify_users(_ids, _key, 'committee', NULL,
          'Governance committee: next meeting suggested for ' || to_char(_next AT TIME ZONE 'UTC', 'DD Mon YYYY')
          || ' (' || _thr || ' days) and none is scheduled yet.', '');
        _sent := _sent + 1;
      END IF;
    END IF;
  END IF;
  FOR _m IN SELECT id, title, meets_at FROM public.committee_meetings m
    WHERE status = 'draft' AND meets_at > _now AND meets_at <= _now + interval '3 days'
      AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items a WHERE a.meeting_id = m.id) LOOP
    _key := 'committee:empty_agenda:' || _m.id || ':3';
    IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
      PERFORM public.notify_users(_ids, _key, 'committee', NULL,
        'Governance committee: "' || left(_m.title, 120) || '" on ' || to_char(_m.meets_at AT TIME ZONE 'UTC', 'DD Mon YYYY')
        || ' has no agenda items yet.', '');
      _sent := _sent + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('sent', _sent);
END $$;
REVOKE ALL ON FUNCTION public.committee_reminder_run(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_reminder_run(timestamptz) TO service_role;

CREATE FUNCTION public.committee_latest_decision(_item text)
RETURNS TABLE(decision text, from_ring text, to_ring text, target_quadrant text, rationale text,
  meeting_title text, meets_at timestamptz, applied boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_role_holder(auth.uid())
     OR NOT public.feature_allowed('governance_committee', auth.uid()) THEN RETURN; END IF;
  RETURN QUERY
    SELECT a.decision, a.from_ring, a.to_ring, a.target_quadrant, a.rationale, m.title, m.meets_at,
      a.applied_at IS NOT NULL
    FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
    WHERE m.status = 'finalized' AND a.item_id = _item AND a.decision IS NOT NULL
    ORDER BY m.meets_at DESC, a.decided_at DESC NULLS LAST LIMIT 1;
END $$;
REVOKE ALL ON FUNCTION public.committee_latest_decision(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.committee_latest_decision(text) TO authenticated, service_role;

ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS weekly_digest_email boolean NOT NULL DEFAULT false;
CREATE TABLE public.digest_email_sends (
  user_id uuid NOT NULL,
  week date NOT NULL,
  code text NOT NULL CHECK (code ~ '^[a-z0-9_]{1,40}$'),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, week)
);
REVOKE ALL ON public.digest_email_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.digest_email_sends TO service_role;
ALTER TABLE public.digest_email_sends ENABLE ROW LEVEL SECURITY;

DELETE FROM public.ai_suggestions WHERE lang = 'ar';