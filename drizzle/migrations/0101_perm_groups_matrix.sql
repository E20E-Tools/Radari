-- Users & permissions P4: admin-managed groups, editable permission grid, editor quadrant limits moved into groups.
-- Additive: new definer functions + backfill. editor_quadrants is kept (read-only, deprecated).

CREATE OR REPLACE FUNCTION public.perm_require_admin()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.perm_require_admin() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.perm_group_save(_id uuid, _name text, _description text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE gid uuid; old record;
BEGIN
  PERFORM public.perm_require_admin();
  _name := btrim(COALESCE(_name,''));
  IF length(_name) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  _description := NULLIF(left(btrim(COALESCE(_description,'')), 500), '');
  IF EXISTS (SELECT 1 FROM public.perm_groups WHERE lower(name)=lower(_name) AND id IS DISTINCT FROM _id) THEN
    RAISE EXCEPTION 'duplicate_name';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.perm_groups(name, description, created_by) VALUES (_name, _description, auth.uid()) RETURNING id INTO gid;
    INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
      VALUES (auth.uid(), 'group_create', 'group', gid, _name, jsonb_build_object('description', _description));
  ELSE
    SELECT * INTO old FROM public.perm_groups WHERE id=_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    UPDATE public.perm_groups SET name=_name, description=_description,
      renamed_manually = renamed_manually OR (auto_created AND name <> _name)
     WHERE id=_id;
    gid := _id;
    INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
      VALUES (auth.uid(), 'group_update', 'group', gid, _name,
              jsonb_build_object('before', jsonb_build_object('name', old.name, 'description', old.description),
                                 'after', jsonb_build_object('name', _name, 'description', _description)));
  END IF;
  RETURN gid;
END $$;

CREATE OR REPLACE FUNCTION public.perm_group_delete(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g record; n int;
BEGIN
  PERFORM public.perm_require_admin();
  SELECT * INTO g FROM public.perm_groups WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF g.auto_created THEN RAISE EXCEPTION 'quadrant_group_protected'; END IF;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE group_id=_id;
  DELETE FROM public.perm_service_grants WHERE subject_type='group' AND subject_id=_id;
  DELETE FROM public.perm_groups WHERE id=_id;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'group_delete', 'group', _id, g.name, jsonb_build_object('members', n));
END $$;

CREATE OR REPLACE FUNCTION public.perm_group_set_members(_group uuid, _users uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE before uuid[]; n int;
BEGIN
  PERFORM public.perm_require_admin();
  IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_group) THEN RAISE EXCEPTION 'not_found'; END IF;
  _users := COALESCE(_users, '{}');
  IF EXISTS (SELECT 1 FROM unnest(_users) u WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=u)) THEN
    RAISE EXCEPTION 'invalid_user';
  END IF;
  SELECT COALESCE(array_agg(user_id ORDER BY user_id), '{}') INTO before FROM public.perm_group_members WHERE group_id=_group;
  DELETE FROM public.perm_group_members WHERE group_id=_group AND NOT (user_id = ANY(_users));
  INSERT INTO public.perm_group_members(group_id, user_id, added_by)
    SELECT _group, u, auth.uid() FROM (SELECT DISTINCT unnest(_users) u) s ON CONFLICT DO NOTHING;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE group_id=_group;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_group_members', 'group', _group, 'members',
            jsonb_build_object('before', to_jsonb(before), 'after', to_jsonb(_users)));
  RETURN n;
END $$;

-- _level: 'inherit' (remove grant) | 'none' | 'view' | 'edit'. Expiry applies to direct user grants and technology grants.
CREATE OR REPLACE FUNCTION public.perm_set_quadrant_grant(_subject_type text, _subject uuid, _quadrant text, _level text, _expires timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v boolean; e boolean;
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','view','edit') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF COALESCE(btrim(_quadrant),'') = '' OR NOT EXISTS (
     SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) c
      WHERE c->>'id' = _quadrant) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  v := _level IN ('view','edit'); e := _level = 'edit';
  IF _subject_type = 'group' THEN
    IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_group_quadrants WHERE group_id=_subject AND quadrant_id=_quadrant;
    ELSE INSERT INTO public.perm_group_quadrants(group_id, quadrant_id, can_view, can_edit) VALUES (_subject,_quadrant,v,e)
      ON CONFLICT (group_id, quadrant_id) DO UPDATE SET can_view=v, can_edit=e; END IF;
  ELSIF _subject_type = 'user' THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_user_quadrants WHERE user_id=_subject AND quadrant_id=_quadrant;
    ELSE INSERT INTO public.perm_user_quadrants(user_id, quadrant_id, can_view, can_edit, expires_at) VALUES (_subject,_quadrant,v,e,_expires)
      ON CONFLICT (user_id, quadrant_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSE RAISE EXCEPTION 'invalid_subject'; END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_quadrant_grant', _subject_type, _subject, _quadrant, jsonb_build_object('level', _level, 'expires_at', _expires));
END $$;

CREATE OR REPLACE FUNCTION public.perm_set_technology_grant(_subject_type text, _subject uuid, _item text, _level text, _expires timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v boolean; e boolean;
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','view','edit') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'invalid_technology'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  v := _level IN ('view','edit'); e := _level = 'edit';
  IF _subject_type = 'group' THEN
    IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_group_technologies WHERE group_id=_subject AND item_id=_item;
    ELSE INSERT INTO public.perm_group_technologies(group_id, item_id, can_view, can_edit, expires_at) VALUES (_subject,_item,v,e,_expires)
      ON CONFLICT (group_id, item_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSIF _subject_type = 'user' THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_user_technologies WHERE user_id=_subject AND item_id=_item;
    ELSE INSERT INTO public.perm_user_technologies(user_id, item_id, can_view, can_edit, expires_at) VALUES (_subject,_item,v,e,_expires)
      ON CONFLICT (user_id, item_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSE RAISE EXCEPTION 'invalid_subject'; END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_technology_grant', _subject_type, _subject, _item, jsonb_build_object('level', _level, 'expires_at', _expires));
END $$;

-- _level: 'inherit' (remove grant) | 'none' | 'read' | 'write' | 'admin'.
CREATE OR REPLACE FUNCTION public.perm_set_service_grant(_subject_type text, _subject uuid, _service text, _level text, _expires timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','read','write','admin') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF _subject_type NOT IN ('user','group') THEN RAISE EXCEPTION 'invalid_subject'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perm_services WHERE key=_service) THEN RAISE EXCEPTION 'invalid_service'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  IF _subject_type='group' AND NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _subject_type='user' AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _level = 'inherit' THEN
    DELETE FROM public.perm_service_grants WHERE subject_type=_subject_type AND subject_id=_subject AND service_key=_service;
  ELSE
    INSERT INTO public.perm_service_grants(subject_type, subject_id, service_key, level, expires_at)
      VALUES (_subject_type,_subject,_service,_level,_expires)
      ON CONFLICT (subject_type, subject_id, service_key) DO UPDATE SET level=_level, expires_at=_expires;
  END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_service_grant', _subject_type, _subject, _service, jsonb_build_object('level', _level, 'expires_at', _expires));
END $$;

-- Caller's own effective service levels (one call for menus/pages).
CREATE OR REPLACE FUNCTION public.perm_my_services()
RETURNS TABLE(service_key text, level text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.key, public.perm_service_level(auth.uid(), s.key) FROM public.perm_services s WHERE auth.uid() IS NOT NULL ORDER BY s.sort $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['perm_group_save(uuid,text,text)','perm_group_delete(uuid)','perm_group_set_members(uuid,uuid[])',
    'perm_set_quadrant_grant(text,uuid,text,text,timestamptz)','perm_set_technology_grant(text,uuid,text,text,timestamptz)',
    'perm_set_service_grant(text,uuid,text,text,timestamptz)','perm_my_services()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- Backfill: each quadrant group can edit its own quadrant; editors with quadrant limits join the matching groups.
INSERT INTO public.perm_group_quadrants(group_id, quadrant_id, can_view, can_edit)
  SELECT g.id, g.quadrant_id, true, true FROM public.perm_groups g WHERE g.auto_created AND g.quadrant_id IS NOT NULL
  ON CONFLICT (group_id, quadrant_id) DO NOTHING;
INSERT INTO public.perm_group_members(group_id, user_id)
  SELECT g.id, e.user_id FROM public.editor_quadrants e JOIN public.perm_groups g ON g.auto_created AND g.quadrant_id = e.quadrant
  ON CONFLICT DO NOTHING;
INSERT INTO public.perm_audit(action, target, details)
  SELECT 'migrate_editor_quadrants', 'editor_quadrants', jsonb_build_object('rows', count(*)) FROM public.editor_quadrants;

COMMENT ON TABLE public.editor_quadrants IS 'DEPRECATED: replaced by perm_groups quadrant groups (P4); kept read-only for history and legacy fallback.';
