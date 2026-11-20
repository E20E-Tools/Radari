ALTER TABLE public.governance_policy ADD COLUMN IF NOT EXISTS allow_static_sync_secret boolean NOT NULL DEFAULT false;
-- This install already uses the static secret; keep it working until an admin turns it off.
UPDATE public.governance_policy SET allow_static_sync_secret = true WHERE id;

CREATE OR REPLACE FUNCTION public.governance_set_static_sync_secret(_allow boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _allow IS NULL THEN RAISE EXCEPTION 'invalid_value' USING ERRCODE='22023'; END IF;
  UPDATE public.governance_policy SET allow_static_sync_secret=_allow, updated_at=now(), updated_by=auth.uid() WHERE id;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (auth.uid(), 'governance.static_sync_secret', 'governance_policy', 'allow=' || _allow::text);
  RETURN _allow;
END $$;
REVOKE ALL ON FUNCTION public.governance_set_static_sync_secret(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.governance_set_static_sync_secret(boolean) TO authenticated, service_role;