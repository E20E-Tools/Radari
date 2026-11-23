-- Owner-approved (23 Nov 2026): official public holidays count as non-working days.
-- Admins keep the calendar in Settings > Requests (date + name). Working days are Sunday–Thursday
-- (Asia/Riyadh) minus these dates. Used by request response-time targets and by the monthly
-- "first working day" jobs (evaluation reminder, feedback summary).
-- Seeded with the Saudi official holidays under the Labour Law (private sector, four days per Eid).
-- Eid dates follow the Umm al-Qura calendar and are confirmed by the official announcement;
-- admins adjust them here if the announced dates differ.

CREATE TABLE public.public_holidays (
  day date PRIMARY KEY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
COMMENT ON TABLE public.public_holidays IS 'Official public holidays (non-working days) for working-day targets and monthly jobs.';
REVOKE ALL ON public.public_holidays FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.public_holidays TO service_role;
ALTER TABLE public.public_holidays ENABLE ROW LEVEL SECURITY;

INSERT INTO public.public_holidays(day, name) VALUES
 ('2026-02-22', 'Founding Day'),
 ('2026-03-19', 'Eid al-Fitr'), ('2026-03-20', 'Eid al-Fitr'), ('2026-03-21', 'Eid al-Fitr'), ('2026-03-22', 'Eid al-Fitr'),
 ('2026-05-26', 'Eid al-Adha'), ('2026-05-27', 'Eid al-Adha'), ('2026-05-28', 'Eid al-Adha'), ('2026-05-29', 'Eid al-Adha'),
 ('2026-09-23', 'National Day'),
 ('2027-02-22', 'Founding Day'),
 ('2027-03-09', 'Eid al-Fitr'), ('2027-03-10', 'Eid al-Fitr'), ('2027-03-11', 'Eid al-Fitr'), ('2027-03-12', 'Eid al-Fitr'),
 ('2027-05-15', 'Eid al-Adha'), ('2027-05-16', 'Eid al-Adha'), ('2027-05-17', 'Eid al-Adha'), ('2027-05-18', 'Eid al-Adha'),
 ('2027-09-23', 'National Day')
ON CONFLICT (day) DO NOTHING;

-- Sunday–Thursday and not a listed holiday.
CREATE OR REPLACE FUNCTION public.is_working_day(_d date)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT extract(isodow FROM _d) NOT IN (5, 6)
     AND NOT EXISTS (SELECT 1 FROM public.public_holidays h WHERE h.day = _d)
$$;
REVOKE ALL ON FUNCTION public.is_working_day(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_working_day(date) TO service_role;

-- Targets plus the holiday list, for every signed-in reader with the feature.
CREATE OR REPLACE FUNCTION public.request_sla_get()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.request_tracking_settings;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RETURN NULL; END IF;
 SELECT * INTO s FROM public.request_tracking_settings WHERE id;
 RETURN jsonb_build_object('submitted',s.sla_submitted,'inReview',s.sla_in_review,'committee',s.sla_committee,'dueSoon',s.due_soon_days,
  'holidays', coalesce((SELECT jsonb_agg(jsonb_build_object('day',to_char(h.day,'YYYY-MM-DD'),'name',h.name) ORDER BY h.day)
                        FROM public.public_holidays h), '[]'::jsonb));
END $function$;

-- Admin-only add/rename and remove; same role, MFA and feature checks as the targets, audited.
CREATE OR REPLACE FUNCTION public.public_holiday_save(_day date, _name text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _day IS NULL OR _day NOT BETWEEN DATE '2020-01-01' AND DATE '2100-12-31'
    OR _name IS NULL OR char_length(btrim(_name)) NOT BETWEEN 1 AND 80 THEN
  RAISE EXCEPTION 'invalid_holiday';
 END IF;
 INSERT INTO public.public_holidays(day, name, created_by) VALUES (_day, btrim(_name), auth.uid())
 ON CONFLICT (day) DO UPDATE SET name = excluded.name;
 PERFORM public.audit_record(auth.uid(),'public_holiday.save','public_holidays','success', to_char(_day,'YYYY-MM-DD')||' '||btrim(_name));
 RETURN public.request_sla_get();
END $function$;
REVOKE ALL ON FUNCTION public.public_holiday_save(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_holiday_save(date, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.public_holiday_remove(_day date)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 DELETE FROM public.public_holidays WHERE day = _day;
 IF FOUND THEN
  PERFORM public.audit_record(auth.uid(),'public_holiday.remove','public_holidays','success', to_char(_day,'YYYY-MM-DD'));
 END IF;
 RETURN public.request_sla_get();
END $function$;
REVOKE ALL ON FUNCTION public.public_holiday_remove(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_holiday_remove(date) TO authenticated, service_role;

-- Monthly jobs: the first working day now skips holidays too (e.g. a month that opens during Eid).
CREATE OR REPLACE FUNCTION public.evaluation_reminder_run()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE today date:=(now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text:=to_char(today,'YYYY-MM'); cfg public.evaluation_reminder_settings;
 plan jsonb; recipient jsonb; key text; sent integer:=0; result jsonb;
BEGIN
 IF NOT public.feature_enabled('evaluation_reminder') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 SELECT * INTO cfg FROM public.evaluation_reminder_settings WHERE id;
 IF NOT cfg.delivery_released THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day:=date_trunc('month',today)::date;
 WHILE NOT public.is_working_day(first_day) LOOP first_day:=first_day+1; END LOOP;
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
END $function$;

CREATE OR REPLACE FUNCTION public.tech_feedback_summary_run()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text := to_char(today,'YYYY-MM');
 period_to timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
 items jsonb; admins uuid[]; key text; result jsonb; n integer;
BEGIN
 IF NOT public.feature_enabled('tech_feedback_summary') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 IF NOT coalesce((SELECT summary_delivery_released FROM public.tech_feedback_settings WHERE id),false) THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day := date_trunc('month', today)::date;
 WHILE NOT public.is_working_day(first_day) LOOP first_day := first_day + 1; END LOOP;
 IF today <> first_day THEN RETURN jsonb_build_object('skipped','not_first_working_day'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('feedback-summary:'||month_key));
 IF EXISTS (SELECT 1 FROM public.tech_feedback_summary_runs WHERE month=month_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 items := public.tech_feedback_summary_plan(period_to - interval '1 month', period_to);
 n := jsonb_array_length(items);
 SELECT array_agg(u.id ORDER BY u.id) INTO admins FROM auth.users u
  WHERE (u.banned_until IS NULL OR u.banned_until <= now()) AND public.is_active_admin(u.id) AND public.feature_allowed('follows', u.id);
 IF n > 0 AND cardinality(coalesce(admins,'{}')) > 0 THEN
  key := 'feedback-summary:'||month_key;
  PERFORM public.notify_users(admins, key, 'ops_alert', NULL,
   'Feedback this month: '||n||' technologies were rated least helpful.', '');
  UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('feedback_items', items) WHERE event_key = key;
  UPDATE public.notifications SET feedback_items = items,
   title_ar = 'ملاحظات هذا الشهر: '||n||' تقنيات حصلت على أدنى تقييم للفائدة.'
  WHERE dedupe_key = key;
 END IF;
 result := jsonb_build_object('month', month_key, 'items', n, 'recipients', CASE WHEN n > 0 THEN cardinality(coalesce(admins,'{}')) ELSE 0 END);
 INSERT INTO public.tech_feedback_summary_runs(month, result) VALUES (month_key, result);
 RETURN result;
END $function$;
