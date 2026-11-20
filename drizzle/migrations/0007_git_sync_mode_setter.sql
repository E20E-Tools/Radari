CREATE OR REPLACE FUNCTION public.governance_set_git_sync_mode(_mode text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _mode NOT IN ('direct','proposal') THEN RAISE EXCEPTION 'invalid_mode'; END IF;
  UPDATE public.governance_policy SET git_sync_mode=_mode, updated_at=now(), updated_by=auth.uid() WHERE id;
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'governance.git_sync_mode', 'governance_policy', 'mode=' || _mode);
  RETURN _mode;
END $$;
REVOKE ALL ON FUNCTION public.governance_set_git_sync_mode(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.governance_set_git_sync_mode(text) TO authenticated;