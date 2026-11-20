-- Governance committee module (feature `governance_committee`). Reads via RLS for
-- admins + committee managers only; every write goes through definer functions.
-- (0055 was an accidental empty placeholder; this is the real change.)

CREATE OR REPLACE VIEW public.feature_registry_defaults AS
SELECT v.key, v.core, true AS default_on, v.depends_on, v.depends_on_any
FROM (VALUES
 ('radar_home',true,'{}'::text[],'{}'::text[]),('tech_detail',true,'{}','{}'),
 ('technologies_list',false,'{}','{}'),('sections',false,'{}','{}'),('search_palette',false,'{}','{}'),
 ('compare',false,'{}','{}'),('inspector',false,'{}','{}'),('follows',false,'{}','{}'),
 ('history',false,'{}','{}'),('timeline',false,'{}','{}'),('decision_links',false,'{}','{}'),
 ('trends',false,'{}','{}'),('requests',false,'{}','{}'),('assessments',false,'{}','{}'),
 ('reviews',false,'{}','{}'),('dashboard',false,'{}','{}'),('dependencies',false,'{}','{}'),
 ('governance_center',true,'{}','{}'),('ai',false,'{}','{}'),('ai_assistant',false,'{ai}','{}'),
 ('ai_analyst',false,'{ai}','{}'),('ai_monthly_review',false,'{ai}','{}'),('ai_classify',false,'{ai}','{}'),
 ('ai_insights',false,'{ai}','{}'),
 ('excel_import',false,'{}','{}'),('git_sync',false,'{}','{}'),('reports_activity',false,'{}','{}'),
 ('appearance',true,'{}','{}'),('backups',true,'{}','{}'),('public_api',false,'{}','{}'),
 ('public_export_feed',false,'{}','{}'),('embed',false,'{}','{}'),('integrations_center',false,'{}','{}'),
 ('webhooks',false,'{}','{}'),('adr_viewer',false,'{}','{}'),('sso',false,'{}','{}'),
 ('api_keys',false,'{}','{public_api,git_sync}'),('weekly_digest',false,'{follows}','{}'),
 ('qr_share',false,'{}','{}'),('print_pdf',false,'{}','{}'),('intro_video',false,'{}','{}'),
 ('help_booklet',false,'{}','{}'),('visitor_analytics',false,'{}','{}'),
 ('discussion',false,'{}','{}'),('team_usage',false,'{}','{}'),
 ('saved_views',false,'{dashboard}','{}'),('governance_committee',false,'{}','{}')
) v(key, core, depends_on, depends_on_any);

INSERT INTO public.feature_registry (key, core, default_on, depends_on, depends_on_any)
SELECT key, core, default_on, depends_on, depends_on_any FROM public.feature_registry_defaults
WHERE key = 'governance_committee' ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.committee_managers (
  user_id uuid PRIMARY KEY,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.committee_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  job_title text NOT NULL DEFAULT '' CHECK (length(job_title) <= 120),
  email text NOT NULL CHECK (length(email) <= 254 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE UNIQUE INDEX committee_members_email_uq ON public.committee_members (lower(email));
CREATE TABLE public.committee_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  cadence text NOT NULL DEFAULT 'quarterly' CHECK (cadence IN ('quarterly','semiannual')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.committee_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE public.committee_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  meets_at timestamptz NOT NULL,
  location text NOT NULL DEFAULT '' CHECK (length(location) <= 300),
  period_label text NOT NULL DEFAULT '' CHECK (length(period_label) <= 40),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','held','finalized')),
  summary text NOT NULL DEFAULT '' CHECK (length(summary) <= 4000),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  finalized_by uuid
);
CREATE TABLE public.committee_attendance (
  meeting_id uuid NOT NULL REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.committee_members(id),
  status text NOT NULL CHECK (status IN ('present','absent','apologised')),
  PRIMARY KEY (meeting_id, member_id)
);
CREATE TABLE public.committee_agenda_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  sort integer NOT NULL DEFAULT 0,
  source_kind text NOT NULL CHECK (source_kind IN ('radar','request','ai','new')),
  source_ref text,
  item_id text,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  source_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision text CHECK (decision IN ('add','remove','move','no_change','defer')),
  target_quadrant text,
  from_ring text,
  to_ring text,
  rationale text NOT NULL DEFAULT '' CHECK (length(rationale) <= 2000),
  vote_note text NOT NULL DEFAULT '' CHECK (length(vote_note) <= 500),
  decided_by uuid,
  decided_at timestamptz,
  applied_change_event_id bigint,
  applied_at timestamptz,
  applied_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX committee_agenda_meeting_idx ON public.committee_agenda_items (meeting_id, sort);
CREATE TABLE public.committee_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 500),
  owner_member_id uuid REFERENCES public.committee_members(id),
  owner_name text NOT NULL DEFAULT '' CHECK (length(owner_name) <= 120),
  due_date date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX committee_actions_meeting_idx ON public.committee_actions (meeting_id);

REVOKE ALL ON public.committee_managers, public.committee_members, public.committee_settings,
  public.committee_meetings, public.committee_attendance, public.committee_agenda_items,
  public.committee_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.committee_managers, public.committee_members, public.committee_settings,
  public.committee_meetings, public.committee_attendance, public.committee_agenda_items,
  public.committee_actions TO authenticated;
GRANT ALL ON public.committee_managers, public.committee_members, public.committee_settings,
  public.committee_meetings, public.committee_attendance, public.committee_agenda_items,
  public.committee_actions TO service_role;

ALTER TABLE public.committee_managers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_agenda_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_actions ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.committee_is_manager(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT _uid IS NOT NULL AND (public.is_active_admin(_uid) OR EXISTS (
    SELECT 1 FROM public.committee_managers m JOIN auth.users u ON u.id = m.user_id
    WHERE m.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now())))
$$;
REVOKE ALL ON FUNCTION public.committee_is_manager(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_is_manager(uuid) TO service_role;

CREATE FUNCTION public.committee_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('governance_committee', auth.uid())
    AND public.committee_is_manager(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.committee_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.committee_access() TO authenticated, service_role;

CREATE FUNCTION public.committee_require() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('governance_committee', auth.uid());
  IF NOT public.committee_is_manager(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.committee_require() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_require() TO service_role;

CREATE FUNCTION public.committee_audit(_action text, _target text, _details text, _outcome text DEFAULT 'success') RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), left(_action, 80),
    left(_target, 200), left(_details, 500), 'database', _outcome)
$$;
REVOKE ALL ON FUNCTION public.committee_audit(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_audit(text, text, text, text) TO service_role;

CREATE POLICY "Admins and self read committee managers" ON public.committee_managers
  FOR SELECT TO authenticated USING (public.committee_access() AND (user_id = auth.uid() OR public.is_active_admin(auth.uid())));
CREATE POLICY "Committee reads members" ON public.committee_members FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads settings" ON public.committee_settings FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads meetings" ON public.committee_meetings FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads attendance" ON public.committee_attendance FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads agenda" ON public.committee_agenda_items FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads actions" ON public.committee_actions FOR SELECT TO authenticated USING (public.committee_access());

CREATE TRIGGER committee_managers_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_managers FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_members_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_members FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_settings_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_settings FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_meetings_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_attendance_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_attendance FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_agenda_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_agenda_items FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_actions_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_actions FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');

CREATE FUNCTION public.committee_finalized_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _mid uuid; _skip text[] := ARRAY['applied_change_event_id','applied_at','applied_by','item_id'];
BEGIN
  IF TG_TABLE_NAME = 'committee_meetings' THEN
    IF OLD.status = 'finalized' THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  _mid := CASE WHEN TG_OP = 'DELETE' THEN OLD.meeting_id ELSE NEW.meeting_id END;
  IF EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _mid AND status = 'finalized')
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = OLD.meeting_id AND status = 'finalized')) THEN
    IF TG_TABLE_NAME = 'committee_agenda_items' AND TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - _skip) = (to_jsonb(OLD) - _skip) THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'meeting_finalized';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.committee_finalized_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER committee_meetings_lock BEFORE UPDATE OR DELETE ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();
CREATE TRIGGER committee_attendance_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_attendance FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();
CREATE TRIGGER committee_agenda_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_agenda_items FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();
CREATE TRIGGER committee_actions_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_actions FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();

CREATE FUNCTION public.committee_manager_set(_user uuid, _grant boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('governance_committee', auth.uid());
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) THEN RAISE EXCEPTION 'user_not_found'; END IF;
  IF _grant THEN
    INSERT INTO public.committee_managers(user_id, granted_by) VALUES (_user, auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.committee_managers WHERE user_id = _user;
  END IF;
  PERFORM public.committee_audit(CASE WHEN _grant THEN 'committee.manager_granted' ELSE 'committee.manager_revoked' END, _user::text, NULL);
END $$;

CREATE FUNCTION public.committee_managers_list() RETURNS TABLE(user_id uuid, email text, granted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT m.user_id, u.email::text, m.granted_at FROM public.committee_managers m
    JOIN auth.users u ON u.id = m.user_id ORDER BY u.email;
END $$;

CREATE FUNCTION public.committee_member_save(_id uuid, _full_name text, _job_title text, _email text, _active boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_email), '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF coalesce(btrim(_full_name), '') = '' THEN RAISE EXCEPTION 'name_required'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_members WHERE lower(email) = lower(btrim(_email)) AND id IS DISTINCT FROM _id) THEN RAISE EXCEPTION 'email_in_use'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_members(full_name, job_title, email, active, updated_by)
    VALUES (btrim(_full_name), btrim(coalesce(_job_title, '')), btrim(_email), coalesce(_active, true), auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_members SET full_name = btrim(_full_name), job_title = btrim(coalesce(_job_title, '')),
      email = btrim(_email), active = coalesce(_active, true), updated_at = now(), updated_by = auth.uid()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.member_saved', _r::text, NULL);
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_settings_save(_cadence text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _cadence NOT IN ('quarterly','semiannual') THEN RAISE EXCEPTION 'invalid_cadence'; END IF;
  INSERT INTO public.committee_settings(id, cadence, updated_by) VALUES (1, _cadence, auth.uid())
  ON CONFLICT (id) DO UPDATE SET cadence = EXCLUDED.cadence, updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.settings_saved', 'cadence', _cadence);
END $$;

CREATE FUNCTION public.committee_meeting_save(_id uuid, _title text, _meets_at timestamptz, _location text, _period text, _summary text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_title), '') = '' OR _meets_at IS NULL THEN RAISE EXCEPTION 'title_and_date_required'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_meetings(title, meets_at, location, period_label, summary, created_by)
    VALUES (btrim(_title), _meets_at, btrim(coalesce(_location, '')), btrim(coalesce(_period, '')), coalesce(_summary, ''), auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_meetings SET title = btrim(_title), meets_at = _meets_at, location = btrim(coalesce(_location, '')),
      period_label = btrim(coalesce(_period, '')), summary = coalesce(_summary, ''), updated_at = now()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.meeting_saved', _r::text, NULL);
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_meeting_set_status(_id uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cur text;
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _cur FROM public.committee_meetings WHERE id = _id FOR UPDATE;
  IF _cur IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF NOT ((_cur = 'draft' AND _status = 'held') OR (_cur = 'held' AND _status IN ('draft','finalized'))) THEN
    RAISE EXCEPTION 'invalid_status_change';
  END IF;
  IF _status = 'finalized' AND EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id AND decision IS NULL) THEN
    RAISE EXCEPTION 'undecided_agenda_items';
  END IF;
  UPDATE public.committee_meetings SET status = _status, updated_at = now(),
    finalized_at = CASE WHEN _status = 'finalized' THEN now() END,
    finalized_by = CASE WHEN _status = 'finalized' THEN auth.uid() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_' || _status, _id::text, NULL);
END $$;

CREATE FUNCTION public.committee_meeting_delete(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _id AND status = 'draft') THEN RAISE EXCEPTION 'only_draft_meetings_can_be_deleted'; END IF;
  DELETE FROM public.committee_meetings WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_deleted', _id::text, NULL);
END $$;

CREATE FUNCTION public.committee_attendance_set(_meeting uuid, _member uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL THEN
    DELETE FROM public.committee_attendance WHERE meeting_id = _meeting AND member_id = _member;
  ELSE
    IF _status NOT IN ('present','absent','apologised') THEN RAISE EXCEPTION 'invalid_status'; END IF;
    INSERT INTO public.committee_attendance(meeting_id, member_id, status) VALUES (_meeting, _member, _status)
    ON CONFLICT (meeting_id, member_id) DO UPDATE SET status = EXCLUDED.status;
  END IF;
END $$;

CREATE FUNCTION public.committee_agenda_sources() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  RETURN jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.data->>'name', 'ring', i.data->>'ring',
       'quadrant', i.data->>'quadrant', 'revision', i.revision) ORDER BY lower(i.data->>'name')) FROM public.radar_items i), '[]'),
    'requests', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'title', coalesce(r.payload->>'name', r.kind), 'kind', r.kind,
       'status', r.status, 'itemId', r.item_id, 'ring', r.payload->>'ring', 'quadrant', r.payload->>'quadrant') ORDER BY r.created_at DESC)
       FROM public.technology_requests r WHERE r.status IN ('pending','needs_info') OR (r.status = 'approved' AND r.published_at IS NULL)), '[]'),
    'ai', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'period', s.period,
       'entries', CASE WHEN s.kind = 'monthly_candidates' THEN coalesce(s.content->'candidates', '[]') ELSE
         coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(coalesce(s.content->'reviews', '[]')) e WHERE e->>'action' = 'move'), '[]') END))
       FROM (SELECT DISTINCT ON (kind) * FROM public.ai_suggestions WHERE lang = 'en' AND kind IN ('monthly_candidates','monthly_review')
             ORDER BY kind, created_at DESC) s), '[]'));
END $$;

CREATE FUNCTION public.committee_agenda_add(_meeting uuid, _kind text, _ref text, _entry integer, _title text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid; _title_t text; _item text; _snap jsonb; _row record; _e jsonb;
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _kind = 'radar' THEN
    SELECT id, data, revision INTO _row FROM public.radar_items WHERE id = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := _row.data->>'name'; _item := _row.id;
    _snap := jsonb_build_object('name', _row.data->>'name', 'ring', _row.data->>'ring', 'quadrant', _row.data->>'quadrant', 'revision', _row.revision);
  ELSIF _kind = 'request' THEN
    SELECT id, kind, status, item_id, payload INTO _row FROM public.technology_requests WHERE id::text = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := coalesce(_row.payload->>'name', _row.kind); _item := _row.item_id;
    _snap := jsonb_build_object('kind', _row.kind, 'status', _row.status, 'ring', _row.payload->>'ring', 'quadrant', _row.payload->>'quadrant');
  ELSIF _kind = 'ai' THEN
    SELECT id, kind, period, content INTO _row FROM public.ai_suggestions WHERE id::text = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _e := CASE WHEN _row.kind = 'monthly_candidates' THEN _row.content->'candidates' ELSE _row.content->'reviews' END -> coalesce(_entry, -1);
    IF _e IS NULL THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := _e->>'name';
    IF _row.kind = 'monthly_review' AND EXISTS (SELECT 1 FROM public.radar_items WHERE id = _e->>'ref') THEN _item := _e->>'ref'; END IF;
    _snap := jsonb_build_object('suggestionKind', _row.kind, 'period', _row.period, 'entry', _entry,
      'quadrant', _e->>'quadrant', 'ring', coalesce(_e->>'ring', _e->>'current'), 'suggestedRing', _e->>'suggested', 'reason', left(_e->>'reason', 500));
  ELSIF _kind = 'new' THEN
    _title_t := btrim(coalesce(_title, '')); _snap := '{}'::jsonb;
  ELSE RAISE EXCEPTION 'invalid_source'; END IF;
  IF coalesce(btrim(_title_t), '') = '' THEN RAISE EXCEPTION 'title_required'; END IF;
  INSERT INTO public.committee_agenda_items(meeting_id, sort, source_kind, source_ref, item_id, title, source_snapshot)
  VALUES (_meeting, coalesce((SELECT max(sort) + 1 FROM public.committee_agenda_items WHERE meeting_id = _meeting), 0),
    _kind, CASE WHEN _kind = 'new' THEN NULL ELSE _ref END, _item, left(btrim(_title_t), 160), _snap) RETURNING id INTO _r;
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_agenda_remove(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _id AND applied_at IS NOT NULL) THEN RAISE EXCEPTION 'already_applied'; END IF;
  DELETE FROM public.committee_agenda_items WHERE id = _id;
END $$;

CREATE FUNCTION public.committee_decision_save(_id uuid, _decision text, _quadrant text, _to_ring text, _rationale text, _vote_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _cur jsonb; _cats jsonb; _from text;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  IF _decision IS NOT NULL AND length(btrim(coalesce(_rationale, ''))) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF _decision = 'add' THEN
    IF _a.item_id IS NOT NULL THEN RAISE EXCEPTION 'already_on_radar'; END IF;
    SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_cats, '[]')) c WHERE c->>'id' = _quadrant) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
    IF public.ring_rank(_to_ring) IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _decision IN ('move','remove') THEN
    SELECT data INTO _cur FROM public.radar_items WHERE id = _a.item_id;
    IF _cur IS NULL THEN RAISE EXCEPTION 'not_on_radar'; END IF;
    _from := _cur->>'ring';
    IF _decision = 'move' AND (public.ring_rank(_to_ring) IS NULL OR _to_ring = _from) THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _decision IS NOT NULL AND _decision NOT IN ('no_change','defer') THEN
    RAISE EXCEPTION 'invalid_decision';
  END IF;
  UPDATE public.committee_agenda_items SET decision = _decision,
    target_quadrant = CASE WHEN _decision = 'add' THEN _quadrant END,
    from_ring = CASE WHEN _decision IN ('move','remove') THEN _from END,
    to_ring = CASE WHEN _decision IN ('add','move') THEN _to_ring END,
    rationale = btrim(coalesce(_rationale, '')), vote_note = btrim(coalesce(_vote_note, '')),
    decided_by = CASE WHEN _decision IS NULL THEN NULL ELSE auth.uid() END,
    decided_at = CASE WHEN _decision IS NULL THEN NULL ELSE now() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_saved', _id::text, coalesce(_decision, 'cleared'));
END $$;

CREATE FUNCTION public.committee_apply_decision(_id uuid, _expected_revision integer) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _m public.committee_meetings; _cur public.radar_items;
  _reason text; _res jsonb; _item text; _ev bigint; _slug text;
BEGIN
  PERFORM public.committee_require();
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  IF _a.decision IS NULL OR _a.decision NOT IN ('add','move','remove') THEN RAISE EXCEPTION 'nothing_to_apply'; END IF;
  SELECT * INTO _m FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _m.status = 'draft' THEN RAISE EXCEPTION 'meeting_not_held'; END IF;
  _reason := left(format('Committee: %s%s, decision %s: %s', _m.title,
    CASE WHEN _m.period_label <> '' THEN ' (' || _m.period_label || ')' ELSE '' END, left(_a.id::text, 8), _a.rationale), 300);
  IF _a.decision = 'add' THEN
    IF NOT public.can_edit_quadrant(auth.uid(), _a.target_quadrant) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _slug := trim(both '-' from regexp_replace(lower(_a.title), '[^a-z0-9]+', '-', 'g'));
    _item := left(coalesce(nullif(_slug, ''), 'tech'), 100) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
    _res := public.radar_mutate_item('create', jsonb_build_object('id', _item, 'name', _a.title, 'nameAr', '',
      'quadrant', _a.target_quadrant, 'ring', _a.to_ring, 'tags', '[]'::jsonb, 'description', '', 'descriptionAr', '',
      'rationale', _a.rationale, 'rationaleAr', ''), NULL, _reason, 'manage');
  ELSE
    SELECT * INTO _cur FROM public.radar_items WHERE id = _a.item_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_on_radar'; END IF;
    IF NOT public.can_edit_quadrant(auth.uid(), _cur.data->>'quadrant') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _item := _cur.id;
    IF _a.decision = 'move' THEN
      IF (_cur.data->>'ring') IS DISTINCT FROM _a.from_ring THEN RAISE EXCEPTION 'ring_changed_since_decision'; END IF;
      _res := public.radar_mutate_item('update', _cur.data || jsonb_build_object('id', _cur.id, 'ring', _a.to_ring), _expected_revision, _reason, 'manage');
    ELSE
      _res := public.radar_mutate_item('delete', jsonb_build_object('id', _item), _expected_revision, _reason, 'manage');
    END IF;
  END IF;
  SELECT id INTO _ev FROM public.radar_change_events WHERE item_id = _item ORDER BY id DESC LIMIT 1;
  UPDATE public.committee_agenda_items SET applied_change_event_id = _ev, applied_at = now(), applied_by = auth.uid(),
    item_id = _item WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_applied', _id::text, _a.decision || ' ' || _item || ' event ' || coalesce(_ev::text, '-'));
  RETURN _ev;
END $$;

CREATE FUNCTION public.committee_action_save(_id uuid, _meeting uuid, _description text, _owner_member uuid, _owner_name text, _due date, _status text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_description), '') = '' THEN RAISE EXCEPTION 'description_required'; END IF;
  IF coalesce(_status, 'open') NOT IN ('open','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_actions(meeting_id, description, owner_member_id, owner_name, due_date, status)
    VALUES (_meeting, btrim(_description), _owner_member, btrim(coalesce(_owner_name, '')), _due, coalesce(_status, 'open')) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_actions SET description = btrim(_description), owner_member_id = _owner_member,
      owner_name = btrim(coalesce(_owner_name, '')), due_date = _due, status = coalesce(_status, 'open')
    WHERE id = _id AND meeting_id = _meeting RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_action_remove(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  DELETE FROM public.committee_actions WHERE id = _id;
END $$;

CREATE FUNCTION public.committee_mom_send_begin(_meeting uuid) RETURNS TABLE(member_id uuid, full_name text, email text, active boolean, attendance text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND target = _meeting::text
      AND created_at > now() - interval '1 hour') >= 3
     OR (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND user_id = auth.uid()
      AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;
  PERFORM public.committee_audit('committee.mom_send', _meeting::text, 'started');
  RETURN QUERY SELECT m.id, m.full_name, m.email, m.active, a.status FROM public.committee_attendance a
    JOIN public.committee_members m ON m.id = a.member_id WHERE a.meeting_id = _meeting;
END $$;

CREATE FUNCTION public.committee_mom_send_finish(_meeting uuid, _recipients integer, _ok boolean, _code text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  PERFORM public.committee_audit('committee.mom_sent', _meeting::text,
    format('recipients=%s code=%s', greatest(coalesce(_recipients, 0), 0), left(regexp_replace(coalesce(_code, ''), '[^A-Za-z0-9_.-]', '', 'g'), 40)),
    CASE WHEN _ok THEN 'success' ELSE 'failed' END);
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.committee_manager_set(uuid, boolean)', 'public.committee_managers_list()',
    'public.committee_member_save(uuid, text, text, text, boolean)', 'public.committee_settings_save(text)',
    'public.committee_meeting_save(uuid, text, timestamptz, text, text, text)', 'public.committee_meeting_set_status(uuid, text)',
    'public.committee_meeting_delete(uuid)', 'public.committee_attendance_set(uuid, uuid, text)',
    'public.committee_agenda_sources()', 'public.committee_agenda_add(uuid, text, text, integer, text)',
    'public.committee_agenda_remove(uuid)', 'public.committee_decision_save(uuid, text, text, text, text, text)',
    'public.committee_apply_decision(uuid, integer)',
    'public.committee_action_save(uuid, uuid, text, uuid, text, date, text)', 'public.committee_action_remove(uuid)',
    'public.committee_mom_send_begin(uuid)', 'public.committee_mom_send_finish(uuid, integer, boolean, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;