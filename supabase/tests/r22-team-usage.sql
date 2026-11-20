-- R22 rehearsal only. Not installed on the shared backend; staged for review.
-- Structured team usage + Hold compliance. Admins manage teams; team owners
-- update their own team's usage. All writes via definer functions; every
-- change appended to team_usage_events. Owners hear when a used item moves to Hold.

CREATE TABLE public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teams_name_len CHECK (char_length(btrim(name)) BETWEEN 2 AND 80)
);
CREATE UNIQUE INDEX teams_name_uq ON public.teams (lower(btrim(name)));

CREATE TABLE public.team_usage (
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  item_id text NOT NULL REFERENCES public.radar_items(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('evaluating','using','retiring')),
  since date NOT NULL DEFAULT current_date,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, item_id)
);

CREATE TABLE public.team_usage_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid,
  action text NOT NULL,
  team_id uuid,
  item_id text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Team names and usage are not secret but stay signed-in only (owner ids are user ids).
GRANT SELECT ON public.teams, public.team_usage TO authenticated;
GRANT SELECT ON public.team_usage_events TO authenticated;
GRANT ALL ON public.teams, public.team_usage, public.team_usage_events TO service_role;

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_usage_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY teams_read ON public.teams FOR SELECT TO authenticated USING (true);
CREATE POLICY team_usage_read ON public.team_usage FOR SELECT TO authenticated USING (true);
CREATE POLICY team_usage_events_read ON public.team_usage_events FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));

-- notify_users lives in r21-r22-notify.sql (one ordered definition for both releases).

-- Admin: create/rename/reassign a team (null id = create).
CREATE FUNCTION public.team_upsert(_id uuid, _name text, _owner uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _uid uuid := auth.uid(); _out uuid;
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
  IF _owner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id=_owner) THEN
    RAISE EXCEPTION 'unknown owner' USING ERRCODE='22023';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.teams(name, owner_user_id) VALUES (btrim(_name), _owner) RETURNING id INTO _out;
  ELSE
    UPDATE public.teams SET name=btrim(_name), owner_user_id=_owner WHERE id=_id RETURNING id INTO _out;
    IF _out IS NULL THEN RAISE EXCEPTION 'unknown team' USING ERRCODE='22023'; END IF;
  END IF;
  INSERT INTO public.team_usage_events(actor, action, team_id, detail)
  VALUES (_uid, CASE WHEN _id IS NULL THEN 'team.create' ELSE 'team.update' END, _out,
          jsonb_build_object('name', btrim(_name), 'owner', _owner));
  RETURN _out;
END $$;

-- Admin or the team owner sets/clears usage (null status = remove).
CREATE FUNCTION public.team_usage_set(_team uuid, _item text, _status text, _since date DEFAULT NULL, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _uid uuid := auth.uid(); _owner uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE='42501'; END IF;
  SELECT owner_user_id INTO _owner FROM public.teams WHERE id=_team;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown team' USING ERRCODE='22023'; END IF;
  IF NOT (public.is_active_admin(_uid) OR _owner = _uid) THEN
    RAISE EXCEPTION 'only admins or the team owner' USING ERRCODE='42501';
  END IF;
  IF _status IS NULL THEN
    DELETE FROM public.team_usage WHERE team_id=_team AND item_id=_item;
  ELSE
    IF _status NOT IN ('evaluating','using','retiring') THEN RAISE EXCEPTION 'invalid status' USING ERRCODE='22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'unknown technology' USING ERRCODE='22023'; END IF;
    INSERT INTO public.team_usage(team_id,item_id,status,since,note,updated_by,updated_at)
    VALUES (_team,_item,_status,coalesce(_since,current_date),nullif(btrim(coalesce(_note,'')),''),_uid,now())
    ON CONFLICT (team_id,item_id) DO UPDATE SET status=EXCLUDED.status, since=EXCLUDED.since,
      note=EXCLUDED.note, updated_by=EXCLUDED.updated_by, updated_at=now();
  END IF;
  INSERT INTO public.team_usage_events(actor, action, team_id, item_id, detail)
  VALUES (_uid, CASE WHEN _status IS NULL THEN 'usage.remove' ELSE 'usage.set' END, _team, _item,
          jsonb_build_object('status', _status, 'since', _since, 'note', _note));
END $$;

-- Admin one-time helper: suggest team matches from legacy free-text teamsUsing.
-- Read-only; an admin confirms each suggestion through team_usage_set.
CREATE FUNCTION public.team_usage_suggestions()
RETURNS TABLE(item_id text, legacy_name text, team_id uuid, team_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
  RETURN QUERY
  SELECT r.id, btrim(part), t.id, t.name
  FROM public.radar_items r
  CROSS JOIN LATERAL regexp_split_to_table(coalesce(r.data->>'teamsUsing',''), '[,،;|\n]+') AS part
  JOIN public.teams t ON lower(btrim(t.name)) = lower(btrim(part))
  WHERE btrim(part) <> ''
    AND NOT EXISTS (SELECT 1 FROM public.team_usage u WHERE u.team_id=t.id AND u.item_id=r.id);
END $$;

-- Notify team owners when an item they use/evaluate moves into Hold.
CREATE FUNCTION public.team_usage_hold_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _owners uuid[];
BEGIN
  IF lower(coalesce(NEW.data->>'ring','')) = 'hold'
     AND lower(coalesce(OLD.data->>'ring','')) IS DISTINCT FROM 'hold' THEN
    SELECT array_agg(DISTINCT t.owner_user_id) INTO _owners
    FROM public.team_usage u JOIN public.teams t ON t.id=u.team_id
    WHERE u.item_id=NEW.id AND u.status IN ('evaluating','using') AND t.owner_user_id IS NOT NULL;
    IF _owners IS NOT NULL THEN
      PERFORM public.notify_users(_owners, 'team-hold:'||NEW.id||':'||extract(epoch from now())::bigint,
        'team_hold', NEW.id,
        coalesce(NEW.data->>'name',NEW.id)||' moved to Hold — your team uses it',
        '');
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER radar_items_team_hold_notify AFTER UPDATE OF data ON public.radar_items
  FOR EACH ROW EXECUTE FUNCTION public.team_usage_hold_notify();

-- Hold compliance report (role holders): teams on Hold items + Assess items without review date.
CREATE FUNCTION public.hold_compliance_report()
RETURNS TABLE(kind text, item_id text, item_name text, ring text, quadrant text, team_name text, status text, since date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) THEN
    RAISE EXCEPTION 'role holders only' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT 'hold_usage', r.id, r.data->>'name', 'hold', r.data->>'quadrant', t.name, u.status, u.since
  FROM public.team_usage u JOIN public.teams t ON t.id=u.team_id JOIN public.radar_items r ON r.id=u.item_id
  WHERE lower(r.data->>'ring')='hold'
  UNION ALL
  SELECT 'assess_no_review', r.id, r.data->>'name', 'assess', r.data->>'quadrant', NULL, NULL, NULL
  FROM public.radar_items r
  WHERE lower(r.data->>'ring')='assess' AND coalesce(btrim(r.data->>'nextReviewDate'),'')='';
END $$;

REVOKE ALL ON FUNCTION public.team_upsert(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.team_usage_set(uuid,text,text,date,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.team_usage_suggestions() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hold_compliance_report() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.team_usage_hold_notify() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_upsert(uuid,text,uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.team_usage_set(uuid,text,text,date,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.team_usage_suggestions() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.hold_compliance_report() TO authenticated, service_role;

-- Feature switch: rebuilt from the LIVE defaults view so later keys survive.
DO $do$
DECLARE _def text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.feature_registry_defaults WHERE key = 'team_usage') THEN
    _def := rtrim(btrim(pg_get_viewdef('public.feature_registry_defaults'::regclass, true)), ';');
    EXECUTE 'CREATE OR REPLACE VIEW public.feature_registry_defaults AS '
      || 'SELECT * FROM (' || _def || ') base '
      || 'UNION ALL SELECT ''team_usage''::text, false, true, ''{}''::text[], ''{}''::text[]';
  END IF;
END $do$;
INSERT INTO public.feature_registry SELECT * FROM public.feature_registry_defaults ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key, enabled, audience, reason)
VALUES ('team_usage', true, 'signed_in', 'R22 team usage launch default')
ON CONFLICT(key) DO NOTHING;
