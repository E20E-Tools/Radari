CREATE OR REPLACE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security','board') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
 INSERT INTO public.notification_outbox(event_key,kind,item_id,payload,processed_at,attempts)
 VALUES (_key,_kind,_item,jsonb_build_object('title_en',left(_en,300),'title_ar',left(_ar,300)),now(),1)
 ON CONFLICT(event_key) DO NOTHING RETURNING id INTO _outbox;
 IF _outbox IS NULL THEN
   SELECT id INTO _outbox FROM public.notification_outbox WHERE event_key=_key;
 END IF;
 INSERT INTO public.notifications(user_id,outbox_id,dedupe_key,kind,item_id,title_en,title_ar,delivery,email_status)
 SELECT DISTINCT u.id,_outbox,_key,_kind,_item,left(_en,300),left(_ar,300),
   CASE WHEN coalesce(p.instant,true) THEN 'instant' ELSE 'digest' END,
   CASE WHEN coalesce(p.email_requested,false) THEN 'unavailable' ELSE 'not_requested' END
 FROM unnest(_user_ids) AS u(id)
 LEFT JOIN public.notification_preferences p ON p.user_id=u.id
 WHERE u.id IS NOT NULL AND NOT coalesce(p.unsubscribed_all,false)
 ON CONFLICT(user_id,dedupe_key) DO NOTHING;
END $function$;

CREATE OR REPLACE FUNCTION public.board_notify_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE ids uuid[];
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('agenda_ready','pack_sent') THEN
    SELECT array_agg(user_id) INTO ids FROM public.board_members WHERE active AND user_id IS NOT NULL;
    IF ids IS NOT NULL THEN
      PERFORM public.notify_users(ids, 'board:' || NEW.id || ':' || NEW.status, 'board', NULL,
        CASE NEW.status WHEN 'agenda_ready' THEN format('Board agenda ready: Q%s %s', NEW.quarter, NEW.year) ELSE format('Board pack sent: Q%s %s', NEW.quarter, NEW.year) END,
        CASE NEW.status WHEN 'agenda_ready' THEN format('جدول أعمال المجلس جاهز: الربع %s %s', NEW.quarter, NEW.year) ELSE format('أُرسلت حزمة اجتماع المجلس: الربع %s %s', NEW.quarter, NEW.year) END);
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER board_meetings_notify AFTER UPDATE OF status ON public.board_meetings FOR EACH ROW EXECUTE FUNCTION public.board_notify_status();

CREATE OR REPLACE FUNCTION public.board_notify_decision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE g public.board_agenda_items; requester uuid; label text;
BEGIN
  SELECT * INTO g FROM public.board_agenda_items WHERE id=NEW.agenda_item_id;
  IF g.source='request' AND g.source_id ~ '^[0-9a-f-]{36}$' THEN
    SELECT user_id INTO requester FROM public.technology_requests WHERE id=g.source_id::uuid;
  END IF;
  IF requester IS NOT NULL THEN
    label := coalesce(nullif(g.title_en,''), g.proposed_name, g.item_id, 'item');
    PERFORM public.notify_users(ARRAY[requester], 'board-decision:' || NEW.id, 'board', g.item_id,
      format('Board decision recorded for %s: %s', label, replace(NEW.decision,'_',' ')),
      format('سُجّل قرار المجلس بشأن %s: %s', coalesce(nullif(g.title_ar,''), label),
        CASE NEW.decision WHEN 'approved' THEN 'موافقة' WHEN 'approved_with_conditions' THEN 'موافقة مشروطة' WHEN 'rejected' THEN 'رفض' WHEN 'deferred' THEN 'تأجيل' ELSE 'يحتاج معلومات' END));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER board_decisions_notify AFTER INSERT ON public.board_decisions FOR EACH ROW EXECUTE FUNCTION public.board_notify_decision();
REVOKE ALL ON FUNCTION public.board_notify_status(), public.board_notify_decision() FROM PUBLIC, anon, authenticated;
