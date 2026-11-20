-- Users & permissions P3: admins set a user's group membership in one audited call.
CREATE OR REPLACE FUNCTION public.perm_set_user_groups(_user uuid, _groups uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE before uuid[]; n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_user) THEN RAISE EXCEPTION 'not_found'; END IF;
  _groups := COALESCE(_groups, '{}');
  IF EXISTS (SELECT 1 FROM unnest(_groups) g WHERE NOT EXISTS (SELECT 1 FROM public.perm_groups p WHERE p.id=g)) THEN
    RAISE EXCEPTION 'invalid_group';
  END IF;
  SELECT COALESCE(array_agg(group_id ORDER BY group_id), '{}') INTO before FROM public.perm_group_members WHERE user_id=_user;
  DELETE FROM public.perm_group_members WHERE user_id=_user AND NOT (group_id = ANY(_groups));
  INSERT INTO public.perm_group_members(group_id, user_id, added_by)
    SELECT DISTINCT g, _user, auth.uid() FROM unnest(_groups) g ON CONFLICT DO NOTHING;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE user_id=_user;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_user_groups', 'user', _user, 'groups',
            jsonb_build_object('before', to_jsonb(before), 'after', to_jsonb(_groups)));
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.perm_set_user_groups(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perm_set_user_groups(uuid, uuid[]) TO authenticated;
