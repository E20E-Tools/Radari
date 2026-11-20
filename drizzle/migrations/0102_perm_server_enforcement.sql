-- Users & permissions: server-side enforcement of explicit "No access" (additive; no grants = no behaviour change).
-- A service is denied only when a live explicit grant (user or group) resolves to 'none'. Admins never denied.
CREATE OR REPLACE FUNCTION public.perm_service_denied(_uid uuid, _svc text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT _uid IS NOT NULL AND NOT public.is_active_admin(_uid)
    AND EXISTS (SELECT 1 FROM public.perm_service_grants g
       WHERE g.service_key = _svc AND public.perm_live(g.expires_at)
         AND ((g.subject_type='user' AND g.subject_id=_uid)
           OR (g.subject_type='group' AND g.subject_id IN (SELECT group_id FROM public.perm_group_members WHERE user_id=_uid))))
    AND public.perm_service_level(_uid, _svc) = 'none' $$;
REVOKE ALL ON FUNCTION public.perm_service_denied(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.perm_service_denied(uuid,text) TO service_role;

-- Caller-only check used by server functions; raises 42501 permission_denied:<service>.
CREATE OR REPLACE FUNCTION public.perm_require_service(_svc text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF public.perm_service_denied(auth.uid(), _svc) THEN
    RAISE EXCEPTION 'permission_denied:%', _svc USING ERRCODE = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.perm_require_service(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perm_require_service(text) TO authenticated, service_role;

-- Caller's explicitly denied services and technology edit locks (display only; the database stays the authority).
CREATE OR REPLACE FUNCTION public.perm_my_denied_services()
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.key FROM public.perm_services s WHERE public.perm_service_denied(auth.uid(), s.key) ORDER BY s.sort $$;
REVOKE ALL ON FUNCTION public.perm_my_denied_services() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perm_my_denied_services() TO authenticated;

-- Explicit technology edit lock: a live direct grant without edit, or group grants none of which allow edit.
CREATE OR REPLACE FUNCTION public.perm_technology_locked(_uid uuid, _item text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d record; g boolean;
BEGIN
  IF _uid IS NULL OR public.is_active_admin(_uid) THEN RETURN false; END IF;
  SELECT can_edit INTO d FROM public.perm_user_technologies WHERE user_id=_uid AND item_id=_item AND public.perm_live(expires_at);
  IF FOUND THEN RETURN NOT d.can_edit; END IF;
  SELECT bool_or(gt.can_edit) INTO g FROM public.perm_group_technologies gt
    JOIN public.perm_group_members m ON m.group_id=gt.group_id
   WHERE m.user_id=_uid AND gt.item_id=_item AND public.perm_live(gt.expires_at);
  RETURN g IS NOT NULL AND NOT g;
END $$;
REVOKE ALL ON FUNCTION public.perm_technology_locked(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.perm_technology_locked(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.perm_my_locked_technologies()
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT t.item_id FROM (
    SELECT item_id FROM public.perm_user_technologies WHERE user_id=auth.uid()
    UNION SELECT gt.item_id FROM public.perm_group_technologies gt JOIN public.perm_group_members m ON m.group_id=gt.group_id WHERE m.user_id=auth.uid()
  ) t WHERE public.perm_technology_locked(auth.uid(), t.item_id) $$;
REVOKE ALL ON FUNCTION public.perm_my_locked_technologies() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perm_my_locked_technologies() TO authenticated;

-- Quadrant edit grants from groups/direct grants now count as explicit staff access (widens only for granted users).
CREATE OR REPLACE FUNCTION public.technology_explicit_quadrant(_uid uuid, _quadrant text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR
 (public.has_role(_uid,'editor') AND EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid AND quadrant=_quadrant))
 OR ((EXISTS (SELECT 1 FROM public.perm_user_quadrants WHERE user_id=_uid AND quadrant_id=_quadrant AND public.perm_live(expires_at))
      OR EXISTS (SELECT 1 FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id
                 WHERE m.user_id=_uid AND gq.quadrant_id=_quadrant))
     AND public.perm_can_quadrant(_uid,_quadrant,true)))
$$;
REVOKE ALL ON FUNCTION public.technology_explicit_quadrant(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technology_explicit_quadrant(uuid,text) TO service_role;

-- Technology writes: explicit service deny or technology lock blocks every write path (RPCs, imports, direct).
CREATE OR REPLACE FUNCTION public.perm_radar_items_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN coalesce(NEW, OLD); END IF;
  IF public.perm_service_denied(uid, 'technologies.edit') THEN
    RAISE EXCEPTION 'permission_denied:technologies.edit' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'INSERT' AND public.perm_technology_locked(uid, OLD.id) THEN
    RAISE EXCEPTION 'permission_denied:technology' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.perm_radar_items_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER radar_items_01_perm_guard BEFORE INSERT OR UPDATE OR DELETE ON public.radar_items
  FOR EACH ROW EXECUTE FUNCTION public.perm_radar_items_guard();

-- New requests: explicit deny of requests.submit blocks submission on every path.
CREATE OR REPLACE FUNCTION public.perm_requests_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF public.perm_service_denied(auth.uid(), 'requests.submit') THEN
    RAISE EXCEPTION 'permission_denied:requests.submit' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.perm_requests_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER technology_requests_01_perm_guard BEFORE INSERT ON public.technology_requests
  FOR EACH ROW EXECUTE FUNCTION public.perm_requests_guard();
