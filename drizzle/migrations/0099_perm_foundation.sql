-- Users & permissions P1+P2: additive RBAC tables, quadrant auto-groups and effective-permission
-- resolution. Legacy user_roles stays the baseline: users without perm_ grants keep today's access.
CREATE TABLE public.perm_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description text,
  quadrant_id text,
  is_quadrant_group boolean NOT NULL DEFAULT false,
  auto_created boolean NOT NULL DEFAULT false,
  renamed_manually boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.perm_group_members (
  group_id uuid NOT NULL REFERENCES public.perm_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  added_by uuid,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE TABLE public.perm_group_quadrants (
  group_id uuid NOT NULL REFERENCES public.perm_groups(id) ON DELETE CASCADE,
  quadrant_id text NOT NULL,
  can_view boolean NOT NULL DEFAULT true,
  can_edit boolean NOT NULL DEFAULT false,
  PRIMARY KEY (group_id, quadrant_id)
);
CREATE TABLE public.perm_user_quadrants (
  user_id uuid NOT NULL,
  quadrant_id text NOT NULL,
  can_view boolean NOT NULL DEFAULT true,
  can_edit boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  PRIMARY KEY (user_id, quadrant_id)
);
CREATE TABLE public.perm_user_technologies (
  user_id uuid NOT NULL,
  item_id text NOT NULL REFERENCES public.radar_items(id) ON DELETE CASCADE,
  can_view boolean NOT NULL DEFAULT true,
  can_edit boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  PRIMARY KEY (user_id, item_id)
);
CREATE TABLE public.perm_group_technologies (
  group_id uuid NOT NULL REFERENCES public.perm_groups(id) ON DELETE CASCADE,
  item_id text NOT NULL REFERENCES public.radar_items(id) ON DELETE CASCADE,
  can_view boolean NOT NULL DEFAULT true,
  can_edit boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  PRIMARY KEY (group_id, item_id)
);
CREATE TABLE public.perm_services (
  key text PRIMARY KEY,
  label_en text NOT NULL,
  section text NOT NULL CHECK (section IN ('content','manage','api')),
  sort int NOT NULL DEFAULT 0
);
CREATE TABLE public.perm_service_grants (
  subject_type text NOT NULL CHECK (subject_type IN ('user','group')),
  subject_id uuid NOT NULL,
  service_key text NOT NULL REFERENCES public.perm_services(key) ON DELETE CASCADE,
  level text NOT NULL DEFAULT 'read' CHECK (level IN ('none','read','write','admin')),
  expires_at timestamptz,
  PRIMARY KEY (subject_type, subject_id, service_key)
);
CREATE TABLE public.perm_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid,
  action text NOT NULL,
  subject_type text,
  subject_id uuid,
  target text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.perm_groups, public.perm_group_members, public.perm_group_quadrants,
  public.perm_user_quadrants, public.perm_user_technologies, public.perm_group_technologies,
  public.perm_services, public.perm_service_grants, public.perm_audit TO authenticated;
GRANT ALL ON public.perm_groups, public.perm_group_members, public.perm_group_quadrants,
  public.perm_user_quadrants, public.perm_user_technologies, public.perm_group_technologies,
  public.perm_services, public.perm_service_grants, public.perm_audit TO service_role;

ALTER TABLE public.perm_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_group_quadrants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_user_quadrants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_user_technologies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_group_technologies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_service_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perm_audit ENABLE ROW LEVEL SECURITY;

-- Reads: admins see everything; members see their own rows. Writes only via definer functions.
CREATE POLICY "perm groups readable" ON public.perm_groups FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()) OR EXISTS (SELECT 1 FROM public.perm_group_members m WHERE m.group_id = id AND m.user_id = auth.uid()));
CREATE POLICY "perm members own or admin" ON public.perm_group_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_active_admin(auth.uid()));
CREATE POLICY "perm group quadrants admin" ON public.perm_group_quadrants FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));
CREATE POLICY "perm user quadrants own or admin" ON public.perm_user_quadrants FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_active_admin(auth.uid()));
CREATE POLICY "perm user tech own or admin" ON public.perm_user_technologies FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_active_admin(auth.uid()));
CREATE POLICY "perm group tech admin" ON public.perm_group_technologies FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));
CREATE POLICY "perm services readable" ON public.perm_services FOR SELECT TO authenticated USING (true);
CREATE POLICY "perm service grants own or admin" ON public.perm_service_grants FOR SELECT TO authenticated
  USING ((subject_type = 'user' AND subject_id = auth.uid()) OR public.is_active_admin(auth.uid()));
CREATE POLICY "perm audit admin" ON public.perm_audit FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));

INSERT INTO public.perm_services(key, label_en, section, sort) VALUES
 ('radar.view','View radar','content',1),('technologies.view','View technologies','content',2),
 ('technologies.edit','Edit technologies','content',3),('history.view','History','content',4),
 ('compare.view','Compare','content',5),('inspector.view','Inspector','content',6),
 ('timeline.view','Timeline','content',7),('editions.view','Editions','content',8),
 ('requests.submit','Submit requests','content',9),('requests.review','Review requests','manage',10),
 ('trends.view','AI trends','content',11),('ai.use','Use AI','content',12),('ai.manage','Manage AI','manage',13),
 ('dependencies.view','Dependencies','content',14),('reviews.view','Reviews','content',15),
 ('notifications.view','Notifications','content',16),('dashboard.view','Dashboard','content',17),
 ('security.view','Security','manage',18),('monitoring.view','Monitoring','manage',19),
 ('committee.view','Committee','manage',20),('committee.manage','Manage committee','manage',21),
 ('integrations.manage','Integrations','manage',22),('reports.export','Export reports','manage',23),
 ('api.keys','API keys','api',24),('manage.users','Manage users','manage',25),
 ('manage.settings','Manage settings','manage',26),('manage.appearance','Manage appearance','manage',27);

-- Quadrant auto-groups: quadrants live in radar_config 'categories' (JSON array of {id,name}).
CREATE OR REPLACE FUNCTION public.perm_sync_quadrant_groups_core()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer := 0; cat jsonb; qname text;
BEGIN
  FOR cat IN SELECT jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) LOOP
    CONTINUE WHEN COALESCE(cat->>'id','') = '';
    qname := left(COALESCE(NULLIF(btrim(cat->>'name'),''), cat->>'id'), 80);
    IF EXISTS (SELECT 1 FROM public.perm_groups WHERE quadrant_id = cat->>'id' AND auto_created) THEN
      UPDATE public.perm_groups SET name = qname
       WHERE quadrant_id = cat->>'id' AND auto_created AND NOT renamed_manually AND name <> qname
         AND NOT EXISTS (SELECT 1 FROM public.perm_groups g2 WHERE g2.name = qname);
    ELSIF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE name = qname) THEN
      INSERT INTO public.perm_groups(name, quadrant_id, is_quadrant_group, auto_created)
        VALUES (qname, cat->>'id', true, true);
      n := n + 1;
    END IF;
  END LOOP;
  -- Quadrant removed: drop its auto group (grants cascade); manual groups are kept.
  DELETE FROM public.perm_groups g WHERE g.auto_created AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) c
    WHERE c->>'id' = g.quadrant_id);
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.perm_sync_quadrant_groups_core() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.perm_sync_quadrant_groups()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  n := public.perm_sync_quadrant_groups_core();
  INSERT INTO public.perm_audit(actor, action, target, details) VALUES (auth.uid(), 'sync_groups', 'quadrants', jsonb_build_object('created', n));
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.perm_sync_quadrant_groups() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perm_sync_quadrant_groups() TO authenticated;

CREATE OR REPLACE FUNCTION public.perm_categories_sync_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.key = 'categories' THEN PERFORM public.perm_sync_quadrant_groups_core(); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.perm_categories_sync_trigger() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER perm_categories_sync AFTER INSERT OR UPDATE ON public.radar_config
  FOR EACH ROW EXECUTE FUNCTION public.perm_categories_sync_trigger();

SELECT public.perm_sync_quadrant_groups_core();

-- Effective-permission resolution.
CREATE OR REPLACE FUNCTION public.perm_live(_exp timestamptz) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$ SELECT _exp IS NULL OR _exp > now() $$;

CREATE OR REPLACE FUNCTION public.perm_level_rank(_l text) RETURNS int
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE _l WHEN 'admin' THEN 3 WHEN 'write' THEN 2 WHEN 'read' THEN 1 ELSE 0 END $$;

CREATE OR REPLACE FUNCTION public.perm_service_level(_uid uuid, _svc text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE lvls text[]; sec text;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN 'none'; END IF;
  IF public.is_active_admin(_uid) THEN RETURN 'admin'; END IF;
  SELECT array_agg(g.level) INTO lvls FROM public.perm_service_grants g
   WHERE g.service_key = _svc AND public.perm_live(g.expires_at)
     AND ((g.subject_type='user' AND g.subject_id=_uid)
       OR (g.subject_type='group' AND g.subject_id IN (SELECT group_id FROM public.perm_group_members WHERE user_id=_uid)));
  IF lvls IS NOT NULL THEN
    IF 'none' = ANY(lvls) THEN RETURN 'none'; END IF;
    RETURN (SELECT l FROM unnest(lvls) l ORDER BY public.perm_level_rank(l) DESC LIMIT 1);
  END IF;
  SELECT section INTO sec FROM public.perm_services WHERE key=_svc;
  IF public.has_role(_uid,'editor') THEN RETURN CASE WHEN sec='content' THEN 'write' ELSE 'read' END; END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_uid) THEN RETURN CASE WHEN sec='content' THEN 'read' ELSE 'none' END; END IF;
  RETURN 'none';
END $$;

CREATE OR REPLACE FUNCTION public.perm_can_service(_uid uuid, _svc text, _need text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.perm_level_rank(public.perm_service_level(_uid,_svc)) >= public.perm_level_rank(_need) $$;

-- Quadrant: direct live grant wins; else group grants; else, if the user has any quadrant-scoped
-- group/direct grants, unlisted quadrants are view-only; else legacy role (+ editor_quadrants).
CREATE OR REPLACE FUNCTION public.perm_can_quadrant(_uid uuid, _q text, _edit boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d record; g_edit boolean; g_view boolean;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN false; END IF;
  IF public.is_active_admin(_uid) THEN RETURN true; END IF;
  SELECT can_view, can_edit INTO d FROM public.perm_user_quadrants
   WHERE user_id=_uid AND quadrant_id=_q AND public.perm_live(expires_at);
  IF FOUND THEN RETURN CASE WHEN _edit THEN d.can_edit ELSE (d.can_view OR d.can_edit) END; END IF;
  SELECT bool_or(gq.can_edit), bool_or(gq.can_view OR gq.can_edit) INTO g_edit, g_view
    FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id
   WHERE m.user_id=_uid AND gq.quadrant_id=_q;
  IF g_view IS NOT NULL THEN RETURN CASE WHEN _edit THEN g_edit ELSE g_view END; END IF;
  IF EXISTS (SELECT 1 FROM public.perm_user_quadrants WHERE user_id=_uid AND public.perm_live(expires_at))
     OR EXISTS (SELECT 1 FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id WHERE m.user_id=_uid AND gq.can_edit) THEN
    RETURN NOT _edit;
  END IF;
  IF NOT _edit THEN RETURN true; END IF;
  RETURN public.has_role(_uid,'editor') AND (
    NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid)
    OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid AND quadrant=_q));
END $$;

CREATE OR REPLACE FUNCTION public.perm_can_technology(_uid uuid, _item text, _edit boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d record; q text;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN false; END IF;
  IF public.is_active_admin(_uid) THEN RETURN true; END IF;
  SELECT can_view, can_edit INTO d FROM public.perm_user_technologies
   WHERE user_id=_uid AND item_id=_item AND public.perm_live(expires_at);
  IF FOUND THEN RETURN CASE WHEN _edit THEN d.can_edit ELSE (d.can_view OR d.can_edit) END; END IF;
  SELECT bool_or(gt.can_edit), bool_or(gt.can_view OR gt.can_edit) INTO d
    FROM public.perm_group_technologies gt JOIN public.perm_group_members m ON m.group_id=gt.group_id
   WHERE m.user_id=_uid AND gt.item_id=_item AND public.perm_live(gt.expires_at);
  IF d.bool_or IS NOT NULL AND (CASE WHEN _edit THEN d.bool_or ELSE true END) THEN RETURN true; END IF;
  SELECT data->>'quadrant' INTO q FROM public.radar_items WHERE id=_item;
  RETURN public.perm_can_quadrant(_uid, q, _edit);
END $$;

-- Existing quadrant guard now resolves through the new layer (identical for users without grants).
CREATE OR REPLACE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_role(_uid, 'admin') OR public.perm_can_quadrant(_uid, _quadrant, true) $$;

REVOKE ALL ON FUNCTION public.perm_live(timestamptz), public.perm_level_rank(text),
  public.perm_service_level(uuid,text), public.perm_can_service(uuid,text,text),
  public.perm_can_quadrant(uuid,text,boolean), public.perm_can_technology(uuid,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perm_service_level(uuid,text), public.perm_can_service(uuid,text,text),
  public.perm_can_quadrant(uuid,text,boolean), public.perm_can_technology(uuid,text,boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.perm_live(timestamptz), public.perm_level_rank(text) TO authenticated, service_role;
