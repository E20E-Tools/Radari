CREATE TABLE public.admin_credential_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user uuid NOT NULL,
  requested_by uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('email','password')),
  new_email text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  CHECK ((action = 'email') = (new_email IS NOT NULL))
);
GRANT SELECT ON public.admin_credential_requests TO authenticated;
GRANT ALL ON public.admin_credential_requests TO service_role;
ALTER TABLE public.admin_credential_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Active admins read credential requests" ON public.admin_credential_requests
  FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));
CREATE INDEX admin_credential_requests_pending ON public.admin_credential_requests (status, created_at DESC);

-- Atomically claims a pending request for a different active admin (not requester, not target).
CREATE OR REPLACE FUNCTION public.credential_request_decide(_id uuid, _actor uuid, _approve boolean)
RETURNS public.admin_credential_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.admin_credential_requests;
BEGIN
  SELECT * INTO r FROM public.admin_credential_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'not_pending'; END IF;
  IF r.expires_at <= now() THEN
    UPDATE public.admin_credential_requests SET status = 'expired' WHERE id = _id;
    RAISE EXCEPTION 'expired';
  END IF;
  IF _actor = r.requested_by OR _actor = r.target_user THEN RAISE EXCEPTION 'self'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
     WHERE ur.user_id = _actor AND ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now()))
  THEN RAISE EXCEPTION 'forbidden'; END IF;
  UPDATE public.admin_credential_requests
    SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = _actor, decided_at = now()
    WHERE id = _id RETURNING * INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.credential_request_decide(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credential_request_decide(uuid, uuid, boolean) TO service_role;

-- 15-minute fixed-window counter for the emergency sign-in (5 attempts per key).
CREATE OR REPLACE FUNCTION public.recovery_attempt_hit(_client text, _scope text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _win timestamptz := to_timestamp(floor(extract(epoch FROM now()) / 900) * 900); _count integer; _ep text;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _scope NOT IN ('ip','email') THEN
    RETURN jsonb_build_object('allowed', false, 'count', 0);
  END IF;
  _ep := 'recovery:' || _scope;
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _ep, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > 5 THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _ep AND window_start = _win;
  END IF;
  RETURN jsonb_build_object('allowed', _count <= 5, 'count', _count, 'reset', extract(epoch FROM _win + interval '15 minutes')::bigint);
END $$;
REVOKE ALL ON FUNCTION public.recovery_attempt_hit(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recovery_attempt_hit(text, text) TO service_role;

-- Emergency sign-in eligibility: a current, unsuspended admin; admin_bootstrap only when no active admin exists.
CREATE OR REPLACE FUNCTION public.recovery_admin_eligible(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH active AS (
    SELECT ur.user_id FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
    WHERE ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now())
  )
  SELECT EXISTS (SELECT 1 FROM active WHERE user_id = _uid)
      OR (EXISTS (SELECT 1 FROM public.admin_bootstrap b JOIN auth.users u ON u.id = b.user_id
                  WHERE b.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now()))
          AND NOT EXISTS (SELECT 1 FROM active))
$$;
REVOKE ALL ON FUNCTION public.recovery_admin_eligible(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recovery_admin_eligible(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.active_admin_ids()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(ur.user_id), '{}') FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
  WHERE ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now())
$$;
REVOKE ALL ON FUNCTION public.active_admin_ids() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.active_admin_ids() TO service_role;

-- Allow account-security notices through the shared in-app notifier.
CREATE OR REPLACE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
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