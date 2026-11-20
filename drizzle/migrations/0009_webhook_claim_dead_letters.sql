ALTER TABLE public.team_webhook_queue ADD COLUMN IF NOT EXISTS claimed_until timestamptz;
ALTER TABLE public.webhook_deliveries DROP CONSTRAINT IF EXISTS webhook_deliveries_status_check;
ALTER TABLE public.webhook_deliveries ADD CONSTRAINT webhook_deliveries_status_check CHECK (status IN ('pending','sent','failed','dead'));

-- Atomic claim with a 5-minute lease so overlapping cron runs never post the same row twice.
CREATE OR REPLACE FUNCTION public.webhook_claim_batch(_limit integer DEFAULT 20)
RETURNS SETOF public.team_webhook_queue LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  RETURN QUERY
  UPDATE public.team_webhook_queue q SET claimed_until = now() + interval '5 minutes'
  WHERE q.id IN (
    SELECT id FROM public.team_webhook_queue
    WHERE sent_at IS NULL AND (claimed_until IS NULL OR claimed_until < now())
      AND coalesce(last_error, '') <> 'dead'
    ORDER BY id LIMIT greatest(1, least(coalesce(_limit, 20), 100))
    FOR UPDATE SKIP LOCKED)
  RETURNING q.*;
END $$;
REVOKE ALL ON FUNCTION public.webhook_claim_batch(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.webhook_claim_batch(integer) TO service_role;

-- Admin "Retry" for dead deliveries: resets attempts and makes the row claimable again.
CREATE OR REPLACE FUNCTION public.webhook_retry_dead(_queue_id bigint)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  UPDATE public.webhook_deliveries SET status='failed', attempts=0, next_attempt_at=NULL WHERE queue_id=_queue_id AND status='dead';
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.team_webhook_queue SET last_error=NULL, claimed_until=NULL WHERE id=_queue_id AND sent_at IS NULL;
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'webhook.retry_dead', _queue_id::text, 'deliveries=' || n);
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.webhook_retry_dead(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.webhook_retry_dead(bigint) TO authenticated;