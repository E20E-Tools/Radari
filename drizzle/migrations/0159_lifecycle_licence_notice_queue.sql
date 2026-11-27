-- Held licence-change notices are queued, not dropped (review 2026-11-27 M3). Staged 2026-11-27;
-- NOT applied to hosted, awaiting owner approval (root-57: move into Drizzle history byte-for-byte
-- when applied).
--
-- Before: lifecycle_record found a licence change, saw the committee hold on
-- (`gov_settings.notices_released` false, or governance off), returned "held" and sent nothing. It
-- had already stored licence_previous/licence_changed_at, so later runs saw no change and the notice
-- was lost for good once the hold was lifted. (End-of-support notices are re-derived daily and catch
-- up.)
--
-- After: a held licence notice goes into the service-only queue lifecycle_licence_notice_queue, with
-- the same event key and text as the live notice. On each run while lifecycle_data is on,
-- lifecycle_finish releases queued notices once the hold is lifted. They go through the same
-- notify_users path to the same recipients (committee readers), deduped by event key. A queued
-- notice whose change no longer holds (the licence changed again, or a source change reset the
-- facts) is closed as "superseded" instead of sent, so a stale change is never announced.
-- Nothing is sent while the hold is on, and neither hold flag is changed here.
-- Additive: one new table and one new function. lifecycle_record and lifecycle_finish keep their
-- signatures, grants and results ("held" stays the reply while held; lifecycle_finish adds
-- `licenceNoticesSent`). Idempotent.

CREATE TABLE IF NOT EXISTS public.lifecycle_licence_notice_queue (
  event_key text PRIMARY KEY CONSTRAINT lifecycle_licence_notice_queue_key_check CHECK (event_key LIKE 'lifecycle:licence:%' AND length(event_key) <= 400),
  item_id text NOT NULL,
  licence_from text NOT NULL CONSTRAINT lifecycle_licence_notice_queue_from_check CHECK (length(licence_from) <= 200),
  licence_to text NOT NULL CONSTRAINT lifecycle_licence_notice_queue_to_check CHECK (length(licence_to) <= 200),
  message text NOT NULL CONSTRAINT lifecycle_licence_notice_queue_message_check CHECK (length(message) <= 300),
  held_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  outcome text CONSTRAINT lifecycle_licence_notice_queue_outcome_check CHECK (outcome IN ('sent','superseded')),
  CONSTRAINT lifecycle_licence_notice_queue_settled_check CHECK ((settled_at IS NULL) = (outcome IS NULL))
);
CREATE INDEX IF NOT EXISTS lifecycle_licence_notice_queue_pending_idx
  ON public.lifecycle_licence_notice_queue (held_at) WHERE settled_at IS NULL;
ALTER TABLE public.lifecycle_licence_notice_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lifecycle_licence_notice_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.lifecycle_licence_notice_queue TO service_role;

-- Sends queued licence notices once the committee hold is lifted; returns how many were sent.
-- Service-only (called by lifecycle_finish). While the hold is on it does nothing.
CREATE OR REPLACE FUNCTION public.lifecycle_licence_notices_release() RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q record; cur text; sent integer := 0;
BEGIN
 IF NOT public.feature_enabled('governance_committee')
    OR NOT coalesce((SELECT notices_released FROM public.gov_settings WHERE id), false) THEN
  RETURN 0;
 END IF;
 FOR q IN SELECT * FROM public.lifecycle_licence_notice_queue WHERE settled_at IS NULL
          ORDER BY held_at, event_key FOR UPDATE SKIP LOCKED LOOP
  SELECT licence INTO cur FROM public.technology_lifecycle WHERE item_id = q.item_id;
  IF cur IS NULL OR upper(cur) <> upper(q.licence_to) THEN
   UPDATE public.lifecycle_licence_notice_queue SET settled_at = now(), outcome = 'superseded'
    WHERE event_key = q.event_key;
   CONTINUE;
  END IF;
  PERFORM public.notify_users(ARRAY(SELECT r.user_id FROM public.user_roles r WHERE public.gov_can_read(r.user_id)),
   q.event_key, 'committee', q.item_id, q.message, '');
  UPDATE public.lifecycle_licence_notice_queue SET settled_at = now(), outcome = 'sent' WHERE event_key = q.event_key;
  sent := sent + 1;
 END LOOP;
 RETURN sent;
END $$;
REVOKE ALL ON FUNCTION public.lifecycle_licence_notices_release() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_licence_notices_release() TO service_role;

-- Queues a held licence notice instead of dropping it (only the end of the function changes).
CREATE OR REPLACE FUNCTION public.lifecycle_record(_token uuid, _item text, _facts jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.lifecycle_state; old public.technology_lifecycle; f jsonb; err text; lic text;
 changed boolean := false; name text; held boolean; key text; msg text;
BEGIN
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token OR s.lease_until <= now() THEN RETURN jsonb_build_object('ok',false,'code','lease_lost'); END IF;
 IF NOT public.feature_enabled('lifecycle_data') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF jsonb_typeof(_facts) IS DISTINCT FROM 'object' OR length(_facts::text) > 60000 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RETURN jsonb_build_object('ok',false,'code','not_found'); END IF;
 INSERT INTO public.technology_lifecycle(item_id) VALUES (_item) ON CONFLICT DO NOTHING;
 SELECT * INTO old FROM public.technology_lifecycle WHERE item_id=_item FOR UPDATE;

 f := _facts->'eol';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  IF err IS NULL THEN
   IF jsonb_typeof(f->'releases') IS DISTINCT FROM 'array' OR jsonb_array_length(f->'releases') > 80 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
   UPDATE public.technology_lifecycle SET eol_matched=left(f->>'product',80), eol_label=left(f->>'label',120),
    eol_releases=f->'releases', eol_checked_at=now(), eol_error=NULL WHERE item_id=_item;
  ELSIF err='not_found' THEN
   UPDATE public.technology_lifecycle SET eol_matched=NULL, eol_label=NULL, eol_releases='[]', eol_checked_at=now(), eol_error=err WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET eol_checked_at=now(), eol_error=err WHERE item_id=_item;
  END IF;
 END IF;

 f := _facts->'advisories';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  IF err IS NULL THEN
   IF jsonb_typeof(f->'ids') IS DISTINCT FROM 'array' OR (f->>'count')::integer < 0 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
   UPDATE public.technology_lifecycle SET advisory_count=(f->>'count')::integer, advisory_more=coalesce((f->>'more')::boolean,false),
    advisory_ids=(SELECT coalesce(jsonb_agg(v),'[]') FROM (SELECT v FROM jsonb_array_elements(f->'ids') v
                  WHERE jsonb_typeof(v)='string' AND v #>> '{}' ~ '^[A-Za-z0-9._:-]{3,80}$' LIMIT 50) t),
    advisories_checked_at=now(), advisory_error=NULL WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET advisories_checked_at=now(), advisory_error=err WHERE item_id=_item;
  END IF;
 END IF;

 f := _facts->'licence';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  lic := nullif(left(btrim(f->>'value'),200),'');
  IF err IS NULL AND lic IS NOT NULL THEN
   changed := old.licence IS NOT NULL AND upper(old.licence) <> upper(lic);
   UPDATE public.technology_lifecycle SET licence=lic, licence_version=left(f->>'version',100), licence_checked_at=now(), licence_error=NULL,
    licence_previous=CASE WHEN changed THEN old.licence ELSE licence_previous END,
    licence_changed_at=CASE WHEN changed THEN now() ELSE licence_changed_at END WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET licence_checked_at=now(), licence_error=coalesce(err,'not_found') WHERE item_id=_item;
  END IF;
 END IF;

 UPDATE public.technology_lifecycle SET checked_at=now() WHERE item_id=_item;

 IF changed THEN
  -- Committee notice through the existing committee path and hold.
  held := NOT public.feature_enabled('governance_committee')
          OR NOT coalesce((SELECT notices_released FROM public.gov_settings WHERE id), false);
  SELECT left(coalesce(data->>'name',id),120) INTO name FROM public.radar_items WHERE id=_item;
  key := 'lifecycle:licence:' || _item || ':' || md5(upper(old.licence) || '>' || upper(lic));
  msg := left('Licence change for ' || name || ': ' || old.licence || ' → ' || lic || '. Check the terms before new use.',300);
  IF NOT held THEN
   PERFORM public.notify_users(ARRAY(SELECT r.user_id FROM public.user_roles r WHERE public.gov_can_read(r.user_id)),
    key, 'committee', _item, msg, '');
  ELSE
   -- Held, not dropped (review 2026-11-27 M3): queued and sent by lifecycle_finish once released.
   INSERT INTO public.lifecycle_licence_notice_queue(event_key, item_id, licence_from, licence_to, message)
   VALUES (key, _item, left(old.licence,200), lic, msg) ON CONFLICT (event_key) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('ok',true,'licenceChanged',true,'committeeNotice',CASE WHEN held THEN 'held' ELSE 'sent' END);
 END IF;
 RETURN jsonb_build_object('ok',true,'licenceChanged',false);
END $$;
REVOKE ALL ON FUNCTION public.lifecycle_record(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_record(uuid,text,jsonb) TO service_role;

-- Releases queued licence notices on each run (adds `licenceNoticesSent` to the result).
CREATE OR REPLACE FUNCTION public.lifecycle_finish(_token uuid, _result jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.lifecycle_state; p record; due integer := 0; sent integer := 0; key text; lic_sent integer := 0;
 today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; out jsonb;
BEGIN
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token THEN RETURN jsonb_build_object('ok',false,'code','lease_lost'); END IF;
 IF public.feature_enabled('lifecycle_data') THEN
  FOR p IN SELECT * FROM public.lifecycle_eol_plan(today) LOOP
   key := 'lifecycle:eol:' || p.item_id || ':' || p.cycle || ':' || p.eol::text || ':' || p.stage;
   IF EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
   due := due + 1;
   IF s.delivery_released AND cardinality(p.recipients) > 0 THEN
    PERFORM public.notify_users(p.recipients, key, 'ops_alert', p.item_id,
     left(p.name || ' ' || p.cycle || ' reaches end of support on ' || p.eol::text || ' (' ||
      CASE WHEN p.stage='3m' THEN 'within 3 months' ELSE 'within 6 months' END || '). Plan the upgrade.', 300), '');
    sent := sent + 1;
   END IF;
  END LOOP;
 END IF;
 -- Licence notices held while the committee hold was on (M3) go out on the first run after release.
 IF public.feature_enabled('lifecycle_data') THEN lic_sent := public.lifecycle_licence_notices_release(); END IF;
 out := jsonb_build_object('run', CASE WHEN jsonb_typeof(_result)='object' AND length(_result::text) < 4000 THEN _result ELSE '{}'::jsonb END,
  'eolNoticesDue', due, 'eolNoticesSent', sent, 'licenceNoticesSent', lic_sent, 'delivery', CASE WHEN s.delivery_released THEN 'released' ELSE 'held' END);
 UPDATE public.lifecycle_state SET lease_token=NULL, lease_until=NULL, last_run_at=now(), last_result=out WHERE id=1;
 RETURN jsonb_build_object('ok',true) || out;
END $$;
REVOKE ALL ON FUNCTION public.lifecycle_finish(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_finish(uuid,jsonb) TO service_role;
