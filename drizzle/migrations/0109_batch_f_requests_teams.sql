-- Improvement batch F (owner-approved, additive): request response-time targets, per-stage requester
-- notices (bilingual, linked to the request), opt-in "Request updates" email (held), and Microsoft Teams
-- channels on the existing webhook queue. No existing rows are changed. The superseded stage notifier
-- keeps its trigger but no longer sends, so each stage change produces exactly one notice.
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any)
VALUES ('request_sla',false,true,ARRAY['requests'],'{}'),
 ('request_update_email',false,false,ARRAY['requests'],'{}'),
 ('teams_notifications',false,false,ARRAY['webhooks'],'{}') ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason)
VALUES ('request_sla',true,'everyone','Owner-approved batch F registration'),
 ('request_update_email',false,'everyone','Owner-approved; live email delivery held'),
 ('teams_notifications',false,'everyone','Owner-approved; off until the owner adds the Teams URL secret') ON CONFLICT(key) DO NOTHING;

-- Response-time targets in Saudi working days (Sun–Thu) and the request-email delivery hold.
CREATE TABLE public.request_tracking_settings (
 id boolean PRIMARY KEY DEFAULT true CHECK (id),
 sla_submitted integer NOT NULL DEFAULT 5 CHECK (sla_submitted BETWEEN 1 AND 60),
 sla_in_review integer NOT NULL DEFAULT 10 CHECK (sla_in_review BETWEEN 1 AND 60),
 sla_committee integer NOT NULL DEFAULT 10 CHECK (sla_committee BETWEEN 1 AND 90),
 due_soon_days integer NOT NULL DEFAULT 2 CHECK (due_soon_days BETWEEN 0 AND 10),
 email_delivery_released boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid
);
COMMENT ON TABLE public.request_tracking_settings IS 'Request SLA targets (working days) and the request-update email delivery hold.';
REVOKE ALL ON public.request_tracking_settings FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.request_tracking_settings TO service_role;
ALTER TABLE public.request_tracking_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.request_tracking_settings(id) VALUES (true);

CREATE FUNCTION public.request_sla_get() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.request_tracking_settings;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RETURN NULL; END IF;
 SELECT * INTO s FROM public.request_tracking_settings WHERE id;
 RETURN jsonb_build_object('submitted',s.sla_submitted,'inReview',s.sla_in_review,'committee',s.sla_committee,'dueSoon',s.due_soon_days);
END $$;
REVOKE ALL ON FUNCTION public.request_sla_get() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_sla_get() TO authenticated,service_role;

CREATE FUNCTION public.request_sla_save(_submitted integer, _in_review integer, _committee integer, _due_soon integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE before_v text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _submitted IS NULL OR _submitted NOT BETWEEN 1 AND 60 OR _in_review IS NULL OR _in_review NOT BETWEEN 1 AND 60
    OR _committee IS NULL OR _committee NOT BETWEEN 1 AND 90 OR _due_soon IS NULL OR _due_soon NOT BETWEEN 0 AND 10 THEN
  RAISE EXCEPTION 'invalid_targets';
 END IF;
 SELECT sla_submitted||'/'||sla_in_review||'/'||sla_committee||'/'||due_soon_days INTO before_v FROM public.request_tracking_settings WHERE id;
 UPDATE public.request_tracking_settings SET sla_submitted=_submitted, sla_in_review=_in_review, sla_committee=_committee,
  due_soon_days=_due_soon, updated_at=now(), updated_by=auth.uid() WHERE id;
 PERFORM public.audit_record(auth.uid(),'request_sla.save','request_tracking_settings','success',
  'before '||coalesce(before_v,'?')||' after '||_submitted||'/'||_in_review||'/'||_committee||'/'||_due_soon);
 RETURN public.request_sla_get();
END $$;
REVOKE ALL ON FUNCTION public.request_sla_save(integer,integer,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_sla_save(integer,integer,integer,integer) TO authenticated,service_role;

-- Requesters opt in per category; notices link to their request.
ALTER TABLE public.notification_preferences ADD COLUMN request_email boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.notification_preferences.request_email IS 'Opt-in: email a copy of each request stage change (Request updates).';
ALTER TABLE public.notifications ADD COLUMN request_id uuid;
COMMENT ON COLUMN public.notifications.request_id IS 'Request this notice is about (requester stage notices).';

-- First reviewer comment per round (request_act comments are recorded only in request_decisions).
CREATE TABLE public.request_review_marks (
 request_id uuid NOT NULL,
 round integer NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (request_id, round)
);
REVOKE ALL ON public.request_review_marks FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.request_review_marks TO service_role;
ALTER TABLE public.request_review_marks ENABLE ROW LEVEL SECURITY;

-- Review start dates for requests the caller can already read.
CREATE FUNCTION public.request_review_started(_ids uuid[]) RETURNS TABLE(request_id uuid, round integer, started_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT m.request_id, m.round, m.started_at FROM public.request_review_marks m
 JOIN public.technology_requests r ON r.id = m.request_id AND r.round = m.round
 WHERE auth.uid() IS NOT NULL AND m.request_id = ANY(coalesce(_ids,'{}')) AND cardinality(coalesce(_ids,'{}')) <= 500
  AND public.can_access_request(auth.uid(), m.request_id)
$$;
REVOKE ALL ON FUNCTION public.request_review_started(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_review_started(uuid[]) TO authenticated,service_role;

-- Stage as the requester sees it (mirrors trackStage in src/lib/request-sla.ts).
CREATE FUNCTION public.request_track_stage(_r public.technology_requests) RETURNS text
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT CASE
  WHEN _r.status='withdrawn' THEN 'withdrawn'
  WHEN _r.status='approved' AND _r.published_at IS NOT NULL THEN 'applied'
  WHEN _r.status='approved' THEN 'approved'
  WHEN _r.status='rejected' THEN 'rejected'
  WHEN _r.status='needs_info' THEN 'changes_requested'
  WHEN _r.committee_outcome IN ('pending','deferred') THEN 'committee'
  WHEN coalesce((SELECT e->>'message' FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) WITH ORDINALITY x(e,n)
        WHERE e->>'author'='admin' OR coalesce(e->>'message','') LIKE 'Sent to committee%' ORDER BY n DESC LIMIT 1),'') LIKE 'Sent to committee%' THEN 'committee'
  WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) e WHERE e->>'author'='admin')
    OR EXISTS (SELECT 1 FROM public.request_review_marks m WHERE m.request_id=_r.id AND m.round=_r.round) THEN 'in_review'
  ELSE 'submitted' END
$$;
REVOKE ALL ON FUNCTION public.request_track_stage(public.technology_requests) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_track_stage(public.technology_requests) TO service_role;

-- Opt-in email copies: one row per request + stage + recipient; created only once delivery is released.
CREATE TABLE public.request_update_email_sends (
 request_id uuid NOT NULL,
 stage_key text NOT NULL CHECK (length(stage_key) BETWEEN 1 AND 80),
 user_id uuid NOT NULL,
 title text NOT NULL CHECK (length(title) <= 300),
 created_at timestamptz NOT NULL DEFAULT now(),
 claimed_at timestamptz,
 code text CHECK (code IS NULL OR length(code) <= 40),
 PRIMARY KEY (request_id, stage_key, user_id)
);
REVOKE ALL ON public.request_update_email_sends FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.request_update_email_sends TO service_role;
ALTER TABLE public.request_update_email_sends ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.request_update_email_enqueue(_r public.technology_requests, _stage_key text, _title text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT public.feature_enabled('request_update_email') THEN RETURN; END IF;
 IF NOT coalesce((SELECT email_delivery_released FROM public.request_tracking_settings WHERE id),false) THEN RETURN; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.notification_preferences p WHERE p.user_id=_r.user_id AND p.request_email AND NOT coalesce(p.unsubscribed_all,false)) THEN RETURN; END IF;
 INSERT INTO public.request_update_email_sends(request_id,stage_key,user_id,title)
 VALUES (_r.id, _stage_key, _r.user_id, left(_title,300)) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.request_update_email_enqueue(public.technology_requests,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_update_email_enqueue(public.technology_requests,text,text) TO service_role;

CREATE FUNCTION public.request_update_email_claim(_limit integer DEFAULT 25) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.feature_enabled('request_update_email') THEN RETURN '[]'::jsonb; END IF;
 IF NOT coalesce((SELECT email_delivery_released FROM public.request_tracking_settings WHERE id),false) THEN RETURN '[]'::jsonb; END IF;
 WITH picked AS (
  SELECT s.request_id, s.stage_key, s.user_id FROM public.request_update_email_sends s
  JOIN auth.users u ON u.id = s.user_id
  JOIN public.notification_preferences p ON p.user_id = s.user_id
  WHERE s.code IS NULL AND (s.claimed_at IS NULL OR s.claimed_at < now() - interval '15 minutes')
   AND p.request_email AND NOT coalesce(p.unsubscribed_all,false)
   AND (u.banned_until IS NULL OR u.banned_until <= now()) AND u.email IS NOT NULL
  ORDER BY s.created_at LIMIT greatest(1, least(coalesce(_limit,25),100))
  FOR UPDATE OF s SKIP LOCKED
 ), claimed AS (
  UPDATE public.request_update_email_sends s SET claimed_at = now()
  FROM picked WHERE s.request_id=picked.request_id AND s.stage_key=picked.stage_key AND s.user_id=picked.user_id
  RETURNING s.*
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('requestId',c.request_id,'stageKey',c.stage_key,'userId',c.user_id,
   'email',u.email,'title',c.title)), '[]'::jsonb) INTO result
 FROM claimed c JOIN auth.users u ON u.id=c.user_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.request_update_email_claim(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_update_email_claim(integer) TO service_role;

CREATE FUNCTION public.notify_request_owner(_r public.technology_requests, _key text, _en text, _ar text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF _r.user_id IS NULL OR NOT public.can_access_request(_r.user_id, _r.id) THEN RETURN; END IF;
 PERFORM public.notify_users(ARRAY[_r.user_id], _key, 'request_stage', NULL, _en, _ar);
 UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('title_ar', left(_ar,300), 'request_id', _r.id) WHERE event_key=_key;
 UPDATE public.notifications SET title_ar = left(_ar,300), request_id = _r.id WHERE dedupe_key=_key AND user_id=_r.user_id;
END $$;
REVOKE ALL ON FUNCTION public.notify_request_owner(public.technology_requests,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.notify_request_owner(public.technology_requests,text,text,text) TO service_role;

-- One requester notice per stage change (submitted, in review, committee, changes requested, approved,
-- rejected, applied). Committee outcomes keep their existing committee notice; withdrawals and the
-- requester's own replies are not announced back to them.
CREATE FUNCTION public.request_track_announce(_r public.technology_requests, _stage text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE nm text := left(coalesce(nullif(btrim(_r.payload->>'name'),''),'request'),120); occ integer; key text; en text; ar text;
BEGIN
 IF _stage = 'withdrawn' THEN RETURN; END IF;
 occ := (SELECT count(*) FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) e WHERE e->>'action'='needs_info');
 key := 'request-track:'||_r.id::text||':'||_r.round||':'||_stage||':'||occ;
 en := CASE _stage
  WHEN 'submitted' THEN 'Request received: “'||nm||'”'
  WHEN 'in_review' THEN 'Your request “'||nm||'” is in review'
  WHEN 'committee' THEN 'Your request “'||nm||'” was sent to the committee'
  WHEN 'changes_requested' THEN 'Changes requested on your request “'||nm||'”'
  WHEN 'approved' THEN 'Your request “'||nm||'” was approved'
  WHEN 'rejected' THEN 'Your request “'||nm||'” was rejected'
  ELSE 'Your request “'||nm||'” was applied to the radar' END;
 ar := CASE _stage
  WHEN 'submitted' THEN 'تم استلام طلبك: “'||nm||'”'
  WHEN 'in_review' THEN 'طلبك “'||nm||'” قيد المراجعة'
  WHEN 'committee' THEN 'أُحيل طلبك “'||nm||'” إلى اللجنة'
  WHEN 'changes_requested' THEN 'طُلبت تعديلات على طلبك “'||nm||'”'
  WHEN 'approved' THEN 'تمت الموافقة على طلبك “'||nm||'”'
  WHEN 'rejected' THEN 'رُفض طلبك “'||nm||'”'
  ELSE 'طُبّق طلبك “'||nm||'” على الرادار' END;
 IF NOT (coalesce(_r.conversation->-1->>'source','') = 'committee' AND _stage IN ('approved','rejected','changes_requested')) THEN
  PERFORM public.notify_request_owner(_r, key, en, ar);
 END IF;
 PERFORM public.request_update_email_enqueue(_r, _stage||':'||_r.round||':'||occ, en);
END $$;
REVOKE ALL ON FUNCTION public.request_track_announce(public.technology_requests,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_track_announce(public.technology_requests,text) TO service_role;

CREATE FUNCTION public.request_track_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE new_stage text := public.request_track_stage(NEW);
BEGIN
 IF TG_OP = 'UPDATE' AND public.request_track_stage(OLD) = new_stage THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' AND new_stage = 'in_review' AND auth.uid() IS NOT DISTINCT FROM NEW.user_id THEN RETURN NEW; END IF;
 PERFORM public.request_track_announce(NEW, new_stage);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.request_track_notify() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER technology_requests_track_notify AFTER INSERT OR UPDATE ON public.technology_requests
 FOR EACH ROW EXECUTE FUNCTION public.request_track_notify();

-- A reviewer's first comment in a round starts "In review" without touching the request row.
CREATE FUNCTION public.request_review_mark() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE req public.technology_requests; before_stage text; n integer;
BEGIN
 IF NEW.action <> 'comment' OR NEW.actor_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id = NEW.request_id;
 IF NOT FOUND OR req.status NOT IN ('pending','needs_info') THEN RETURN NEW; END IF;
 IF NOT (public.is_active_admin(NEW.actor_id) OR (public.can_edit_items(NEW.actor_id) AND NEW.actor_id <> req.user_id)) THEN RETURN NEW; END IF;
 before_stage := public.request_track_stage(req);
 INSERT INTO public.request_review_marks(request_id, round) VALUES (req.id, req.round) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n = 1 AND before_stage = 'submitted' AND public.request_track_stage(req) = 'in_review' THEN
  PERFORM public.request_track_announce(req, 'in_review');
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.request_review_mark() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER request_decisions_review_mark AFTER INSERT ON public.request_decisions
 FOR EACH ROW EXECUTE FUNCTION public.request_review_mark();

-- Superseded by request_track_notify (keeps its trigger so history stays readable; sends nothing).
CREATE OR REPLACE FUNCTION public.notify_request_stage_change_f5() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 RETURN NEW;
END $$;
COMMENT ON FUNCTION public.notify_request_stage_change_f5() IS 'DEPRECATED: replaced by request_track_notify (batch F).';

-- Microsoft Teams channels: the URL lives only in a server env secret named by the channel.
ALTER TABLE public.webhook_channels ADD COLUMN url_secret text
 CHECK (url_secret IS NULL OR url_secret ~ '^TEAMS_WEBHOOK_URL(_[A-Z0-9]{1,20})?$');
ALTER TABLE public.webhook_channels ADD COLUMN test_status text NOT NULL DEFAULT 'untested'
 CHECK (test_status IN ('untested','ok','failed'));
ALTER TABLE public.webhook_channels ADD COLUMN last_test_at timestamptz;
ALTER TABLE public.webhook_channels ADD CONSTRAINT webhook_channels_teams_secret_check
 CHECK (kind <> 'teams' OR (url_secret IS NOT NULL AND url = '')) NOT VALID;
ALTER TABLE public.webhook_channels DROP CONSTRAINT webhook_channels_events_check;
ALTER TABLE public.webhook_channels ADD CONSTRAINT webhook_channels_events_check CHECK (events <@ ARRAY['ring_move','added','removed','assessment_approved','committee_decision','request_submitted','request_decided','evaluation_summary']::text[]);

ALTER TABLE public.team_webhook_queue ADD COLUMN request_id uuid;
ALTER TABLE public.team_webhook_queue ADD COLUMN summary jsonb;
COMMENT ON COLUMN public.team_webhook_queue.summary IS 'Public-safe facts for request/committee/evaluation events (no emails, comments or votes).';
ALTER TABLE public.team_webhook_queue DROP CONSTRAINT team_webhook_queue_event_check;
ALTER TABLE public.team_webhook_queue ADD CONSTRAINT team_webhook_queue_event_check CHECK (event IN ('ring_move','added','removed','assessment_approved','committee_decision','request_submitted','request_decided','evaluation_summary'));

-- An event is queued only when some enabled channel wants it; Teams channels count only once tested ok
-- and with the Teams service switched on.
CREATE FUNCTION public.webhook_wants(_event text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.feature_enabled('webhooks') AND EXISTS (
  SELECT 1 FROM public.webhook_channels c WHERE c.enabled AND _event = ANY(c.events)
   AND (c.kind <> 'teams' OR (c.test_status = 'ok' AND public.feature_enabled('teams_notifications'))))
$$;
REVOKE ALL ON FUNCTION public.webhook_wants(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.webhook_wants(text) TO service_role;

CREATE FUNCTION public.webhook_request_enqueue() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ev text; outcome text;
BEGIN
 IF TG_OP = 'INSERT' THEN ev := 'request_submitted';
 ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved','rejected','needs_info') AND OLD.status IN ('pending','needs_info') THEN
  ev := 'request_decided'; outcome := CASE NEW.status WHEN 'needs_info' THEN 'changes_requested' ELSE NEW.status END;
 ELSE RETURN NEW; END IF;
 IF NOT public.webhook_wants(ev) THEN RETURN NEW; END IF;
 INSERT INTO public.team_webhook_queue(item_id,from_ring,to_ring,event,request_id,summary)
 VALUES (coalesce(NEW.item_id,''), NEW.payload->>'fromRing', coalesce(NEW.payload->>'ring',''), ev, NEW.id,
  jsonb_strip_nulls(jsonb_build_object('name', left(coalesce(NEW.payload->>'name',''),150), 'kind', NEW.kind,
   'quadrant', left(NEW.payload->>'quadrant',150), 'outcome', outcome,
   'decidedBy', CASE WHEN ev='request_decided' THEN CASE WHEN coalesce(NEW.conversation->-1->>'source','')='committee' THEN 'committee' ELSE 'admin' END END)));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.webhook_request_enqueue() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER technology_requests_webhook AFTER INSERT OR UPDATE OF status ON public.technology_requests
 FOR EACH ROW EXECUTE FUNCTION public.webhook_request_enqueue();

CREATE FUNCTION public.webhook_committee_enqueue() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE a record;
BEGIN
 IF NEW.status <> 'finalized' OR OLD.status = 'finalized' THEN RETURN NEW; END IF;
 IF NOT public.webhook_wants('committee_decision') THEN RETURN NEW; END IF;
 FOR a IN SELECT ai.id, ai.item_id, ai.title, ai.outcome, ai.from_ring, ai.to_ring, p.data->>'name' AS item_name
   FROM public.committee_agenda_items ai LEFT JOIN public.radar_items_public p ON p.id = ai.item_id
   WHERE ai.meeting_id = NEW.id AND ai.outcome IS NOT NULL ORDER BY ai.sort LOOP
  INSERT INTO public.team_webhook_queue(item_id,from_ring,to_ring,event,summary)
  VALUES (coalesce(a.item_id,''), a.from_ring, coalesce(a.to_ring,''), 'committee_decision',
   jsonb_strip_nulls(jsonb_build_object('name', left(coalesce(a.item_name, a.title, ''),150), 'outcome', a.outcome,
    'decidedBy', 'committee')));
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.webhook_committee_enqueue() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER committee_meetings_webhook AFTER UPDATE OF status ON public.committee_meetings
 FOR EACH ROW EXECUTE FUNCTION public.webhook_committee_enqueue();

CREATE FUNCTION public.webhook_evaluation_enqueue() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE n integer;
BEGIN
 IF coalesce((NEW.result->>'recipients')::int,0) = 0 OR NOT public.webhook_wants('evaluation_summary') THEN RETURN NEW; END IF;
 SELECT count(DISTINCT i->>'id') INTO n FROM public.notification_outbox o, jsonb_array_elements(coalesce(o.payload->'evaluation_items','[]'::jsonb)) i
  WHERE o.event_key LIKE 'evaluation:'||NEW.month||':%';
 INSERT INTO public.team_webhook_queue(item_id,to_ring,event,summary)
 VALUES ('', '', 'evaluation_summary', jsonb_build_object('month', NEW.month, 'items', coalesce(n,0)));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.webhook_evaluation_enqueue() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER evaluation_reminder_runs_webhook AFTER INSERT ON public.evaluation_reminder_runs
 FOR EACH ROW EXECUTE FUNCTION public.webhook_evaluation_enqueue();