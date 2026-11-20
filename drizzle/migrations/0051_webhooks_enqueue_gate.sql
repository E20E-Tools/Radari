CREATE OR REPLACE FUNCTION public.team_webhook_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE ev text; snapshot jsonb;
BEGIN
  IF NOT public.feature_enabled('webhooks') OR NOT EXISTS (SELECT 1 FROM public.webhook_channels WHERE enabled) THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) THEN RETURN NEW; END IF;
  IF NEW.before IS NULL AND NEW.after IS NOT NULL THEN ev := 'added';
  ELSIF NEW.after IS NULL AND NEW.before IS NOT NULL THEN ev := 'removed';
  ELSIF NEW.after->>'ring' IS DISTINCT FROM NEW.before->>'ring' THEN ev := 'ring_move';
  ELSE RETURN NEW; END IF;
  snapshot := coalesce(NEW.after, NEW.before);
  INSERT INTO public.team_webhook_queue(change_event_id,item_id,from_ring,to_ring,reason,event,item_snapshot)
  VALUES(NEW.id,NEW.item_id,NEW.before->>'ring',coalesce(snapshot->>'ring','unknown'),left(NEW.reason,500),ev,snapshot)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.webhook_assessment_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE snapshot jsonb;
BEGIN
  IF NOT public.feature_enabled('webhooks') OR NOT EXISTS (SELECT 1 FROM public.webhook_channels WHERE enabled) THEN RETURN NEW; END IF;
  IF NEW.status <> 'approved' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  SELECT data INTO snapshot FROM public.radar_items WHERE id = NEW.item_id;
  INSERT INTO public.team_webhook_queue(item_id,to_ring,event,item_snapshot)
  VALUES(NEW.item_id,coalesce(snapshot->>'ring','unknown'),'assessment_approved',snapshot);
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.webhook_claim_batch(_limit integer DEFAULT 20)
 RETURNS SETOF team_webhook_queue
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  UPDATE public.team_webhook_queue q SET claimed_until = now() + interval '5 minutes'
  WHERE q.id IN (
    SELECT id FROM public.team_webhook_queue
    WHERE sent_at IS NULL AND (claimed_until IS NULL OR claimed_until < now())
      AND coalesce(last_error, '') NOT IN ('dead', 'discarded')
    ORDER BY id LIMIT greatest(1, least(coalesce(_limit, 20), 100))
    FOR UPDATE SKIP LOCKED)
  RETURNING q.*;
END $function$;

UPDATE public.team_webhook_queue SET last_error = 'discarded', claimed_until = NULL WHERE sent_at IS NULL;