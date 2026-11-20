CREATE TABLE public.editor_quadrants (
  user_id uuid NOT NULL,
  quadrant text NOT NULL,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quadrant)
);
GRANT SELECT ON public.editor_quadrants TO authenticated;
GRANT ALL ON public.editor_quadrants TO service_role;
ALTER TABLE public.editor_quadrants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own or admin can read quadrant scope" ON public.editor_quadrants
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_active_admin(auth.uid()));

-- Admins edit everything. An editor with no assigned quadrants keeps access to all quadrants;
-- once quadrants are assigned, the editor may only add/edit/move/delete inside them.
CREATE OR REPLACE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_role(_uid, 'admin')
      OR NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid AND quadrant = _quadrant);
$$;
REVOKE ALL ON FUNCTION public.can_edit_quadrant(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_quadrant(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.radar_items_quadrant_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN COALESCE(NEW, OLD); END IF; -- service jobs
  IF TG_OP IN ('UPDATE','DELETE') AND NOT public.can_edit_quadrant(uid, OLD.data->>'quadrant') THEN
    RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE = '42501', DETAIL = OLD.data->>'quadrant';
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') AND NOT public.can_edit_quadrant(uid, NEW.data->>'quadrant') THEN
    RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE = '42501', DETAIL = NEW.data->>'quadrant';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER radar_items_quadrant_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.radar_items
  FOR EACH ROW EXECUTE FUNCTION public.radar_items_quadrant_guard();

CREATE OR REPLACE FUNCTION public.editor_quadrants_set(_user uuid, _quadrants text[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _user IS NULL THEN RAISE EXCEPTION 'invalid_user'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(_quadrants,'{}')) q
             WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c WHERE c->>'id' = q)) THEN
    RAISE EXCEPTION 'invalid_quadrant';
  END IF;
  DELETE FROM public.editor_quadrants WHERE user_id = _user;
  INSERT INTO public.editor_quadrants(user_id, quadrant, granted_by)
    SELECT DISTINCT _user, q, auth.uid() FROM unnest(COALESCE(_quadrants,'{}')) q;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO public.admin_activity(user_id, action, target, details)
    VALUES (auth.uid(), 'editor_quadrants_set', _user::text, CASE WHEN n = 0 THEN 'all quadrants' ELSE array_to_string(_quadrants, ', ') END);
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.editor_quadrants_set(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editor_quadrants_set(uuid, text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.radar_items_quadrant_guard() FROM PUBLIC, anon, authenticated;