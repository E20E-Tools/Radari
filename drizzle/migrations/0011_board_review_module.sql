
CREATE TABLE public.board_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE,
  full_name_en text NOT NULL CHECK (length(full_name_en) BETWEEN 1 AND 200),
  full_name_ar text NOT NULL DEFAULT '' CHECK (length(full_name_ar) <= 200),
  position_en text NOT NULL DEFAULT '', position_ar text NOT NULL DEFAULT '',
  board_role text NOT NULL CHECK (board_role IN ('chair','vice_chair','member','secretary','observer','invited_expert')),
  voting boolean NOT NULL DEFAULT true,
  term_start date NOT NULL DEFAULT current_date, term_end date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (term_end IS NULL OR term_end >= term_start)
);
CREATE TABLE public.board_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  quarter int NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  sequence int NOT NULL DEFAULT 1 CHECK (sequence >= 1),
  title_en text NOT NULL DEFAULT '', title_ar text NOT NULL DEFAULT '',
  meeting_date timestamptz, location_en text NOT NULL DEFAULT '', location_ar text NOT NULL DEFAULT '',
  mode text NOT NULL DEFAULT 'in_person' CHECK (mode IN ('in_person','virtual','hybrid')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','agenda_ready','pack_sent','in_session','minutes_draft','minutes_approved','closed','cancelled')),
  quorum_required numeric NOT NULL DEFAULT 0.5 CHECK (quorum_required > 0 AND quorum_required <= 1),
  publication_id uuid,
  summary_en text NOT NULL DEFAULT '', summary_ar text NOT NULL DEFAULT '',
  minutes_en text NOT NULL DEFAULT '', minutes_ar text NOT NULL DEFAULT '',
  minutes_approved_by_secretary uuid, minutes_approved_by_chair uuid,
  locked_at timestamptz, published boolean NOT NULL DEFAULT false,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (year, quarter, sequence)
);
CREATE TABLE public.board_attendance (
  meeting_id uuid NOT NULL REFERENCES public.board_meetings(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.board_members(id),
  status text NOT NULL CHECK (status IN ('present','absent','apologized','proxy')),
  proxy_member_id uuid REFERENCES public.board_members(id),
  PRIMARY KEY (meeting_id, member_id),
  CHECK ((status = 'proxy') = (proxy_member_id IS NOT NULL)), CHECK (proxy_member_id IS DISTINCT FROM member_id)
);
CREATE TABLE public.board_agenda_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.board_meetings(id) ON DELETE CASCADE,
  position int NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('add','move','remove','direction','follow_up','other')),
  item_id text, proposed_name text, quadrant text,
  from_ring text CHECK (from_ring IN ('adopt','trial','assess','hold')),
  to_ring text CHECK (to_ring IN ('adopt','trial','assess','hold')),
  title_en text NOT NULL DEFAULT '', title_ar text NOT NULL DEFAULT '',
  rationale_en text NOT NULL DEFAULT '', rationale_ar text NOT NULL DEFAULT '',
  benefits_en text NOT NULL DEFAULT '', benefits_ar text NOT NULL DEFAULT '',
  risks_en text NOT NULL DEFAULT '', risks_ar text NOT NULL DEFAULT '',
  estimated_cost numeric CHECK (estimated_cost IS NULL OR estimated_cost >= 0), currency text NOT NULL DEFAULT 'SAR',
  assessment_score numeric,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('request','ai_review','assessment','review_cycle','manual','carried_over')),
  source_id text, presenter_member_id uuid REFERENCES public.board_members(id),
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(attachments) = 'array'),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','on_agenda','decided','withdrawn','carried_over')),
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX board_agenda_no_dupe ON public.board_agenda_items(meeting_id, kind, coalesce(item_id, lower(proposed_name), id::text)) WHERE status <> 'withdrawn';
CREATE TABLE public.board_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.board_meetings(id),
  agenda_item_id uuid NOT NULL REFERENCES public.board_agenda_items(id),
  decision text NOT NULL CHECK (decision IN ('approved','approved_with_conditions','rejected','deferred','needs_info')),
  conditions_en text NOT NULL DEFAULT '', conditions_ar text NOT NULL DEFAULT '',
  votes_for int NOT NULL DEFAULT 0 CHECK (votes_for >= 0), votes_against int NOT NULL DEFAULT 0 CHECK (votes_against >= 0), votes_abstain int NOT NULL DEFAULT 0 CHECK (votes_abstain >= 0),
  rationale_en text NOT NULL DEFAULT '', rationale_ar text NOT NULL DEFAULT '',
  effective_date date, applied_at timestamptz, applied_by uuid, change_event_id text, citation_id text,
  decided_by uuid NOT NULL, decided_at timestamptz NOT NULL DEFAULT now(),
  supersedes_id uuid REFERENCES public.board_decisions(id)
);
CREATE TABLE public.board_directions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.board_meetings(id),
  title_en text NOT NULL, title_ar text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '', description_ar text NOT NULL DEFAULT '',
  theme text NOT NULL DEFAULT 'other' CHECK (theme IN ('cloud','ai_data','security','cost','modernization','vendor','talent','other')),
  horizon text NOT NULL DEFAULT 'year' CHECK (horizon IN ('quarter','year','multi_year')),
  affected_quadrants text[] NOT NULL DEFAULT '{}',
  kpis jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(kpis) = 'array'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','achieved','retired','superseded')),
  owner_member_id uuid REFERENCES public.board_members(id), review_date date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.board_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.board_meetings(id),
  decision_id uuid REFERENCES public.board_decisions(id),
  title_en text NOT NULL, title_ar text NOT NULL DEFAULT '',
  owner_name text NOT NULL DEFAULT '', owner_user_id uuid, due_date date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','overdue','cancelled')),
  notes text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.board_events (
  id bigserial PRIMARY KEY, meeting_id uuid, actor uuid, action text NOT NULL, target text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.board_members, public.board_meetings, public.board_attendance, public.board_agenda_items,
  public.board_decisions, public.board_directions, public.board_actions, public.board_events TO authenticated;
GRANT ALL ON public.board_members, public.board_meetings, public.board_attendance, public.board_agenda_items,
  public.board_decisions, public.board_directions, public.board_actions, public.board_events TO service_role;
GRANT USAGE ON SEQUENCE public.board_events_id_seq TO service_role;
ALTER TABLE public.board_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_agenda_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_directions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_events ENABLE ROW LEVEL SECURITY;

-- Access helpers
CREATE OR REPLACE FUNCTION public.is_board_member(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
  SELECT _uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.board_members WHERE user_id=_uid AND active AND (term_end IS NULL OR term_end >= current_date)) $$;
CREATE OR REPLACE FUNCTION public.is_board_secretary(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
  SELECT _uid IS NOT NULL AND public.is_active_admin(_uid) AND (
    EXISTS (SELECT 1 FROM public.board_members WHERE user_id=_uid AND active AND board_role='secretary')
    OR NOT EXISTS (SELECT 1 FROM public.board_members WHERE active AND board_role='secretary' AND user_id IS NOT NULL)) $$;
CREATE OR REPLACE FUNCTION public.can_view_board(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
  SELECT _uid IS NOT NULL AND (public.is_active_admin(_uid) OR public.is_board_member(_uid)) $$;
REVOKE ALL ON FUNCTION public.is_board_member(uuid), public.is_board_secretary(uuid), public.can_view_board(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_board_member(uuid), public.is_board_secretary(uuid), public.can_view_board(uuid) TO authenticated, service_role;

CREATE POLICY "board viewers read members" ON public.board_members FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));
CREATE POLICY "board viewers read meetings" ON public.board_meetings FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));
CREATE POLICY "board viewers read attendance" ON public.board_attendance FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));
CREATE POLICY "board viewers or proposer read agenda" ON public.board_agenda_items FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()) OR created_by = auth.uid());
CREATE POLICY "board viewers read decisions" ON public.board_decisions FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));
CREATE POLICY "board viewers read directions" ON public.board_directions FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));
CREATE POLICY "board viewers read actions" ON public.board_actions FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));
CREATE POLICY "board viewers read events" ON public.board_events FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));

-- Append-only decisions and events
CREATE OR REPLACE FUNCTION public.board_block_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path TO public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'board_decisions' AND TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - array['applied_at','applied_by','change_event_id','citation_id']) = (to_jsonb(OLD) - array['applied_at','applied_by','change_event_id','citation_id'])
     AND OLD.applied_at IS NULL THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'append_only';
END $$;
CREATE TRIGGER board_decisions_append_only BEFORE UPDATE OR DELETE ON public.board_decisions FOR EACH ROW EXECUTE FUNCTION public.board_block_mutation();
CREATE TRIGGER board_events_append_only BEFORE UPDATE OR DELETE ON public.board_events FOR EACH ROW EXECUTE FUNCTION public.board_block_mutation();

-- Internal helpers
CREATE OR REPLACE FUNCTION public._board_log(_meeting uuid, _action text, _target text, _details jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN
  INSERT INTO public.board_events(meeting_id, actor, action, target, details) VALUES (_meeting, auth.uid(), _action, _target, coalesce(_details,'{}'::jsonb));
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'board.' || _action, _target, left(coalesce(_details,'{}'::jsonb)::text, 1000));
END $$;
CREATE OR REPLACE FUNCTION public._board_require_secretary() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN IF NOT public.is_board_secretary(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF; END $$;
CREATE OR REPLACE FUNCTION public._board_open_meeting(_id uuid) RETURNS public.board_meetings LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings;
BEGIN
  SELECT * INTO m FROM public.board_meetings WHERE id=_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'meeting_not_found'; END IF;
  IF m.locked_at IS NOT NULL THEN RAISE EXCEPTION 'meeting_locked'; END IF;
  IF m.status = 'cancelled' THEN RAISE EXCEPTION 'meeting_cancelled'; END IF;
  RETURN m;
END $$;
REVOKE ALL ON FUNCTION public._board_log(uuid,text,text,jsonb), public._board_require_secretary(), public._board_open_meeting(uuid) FROM PUBLIC, anon, authenticated;

-- Members
CREATE OR REPLACE FUNCTION public.board_member_upsert(_id uuid, _data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE rid uuid; r text := coalesce(_data->>'board_role','member');
BEGIN
  PERFORM public._board_require_secretary();
  INSERT INTO public.board_members AS b (id, user_id, full_name_en, full_name_ar, position_en, position_ar, board_role, voting, term_start, term_end, active)
  VALUES (coalesce(_id, gen_random_uuid()), nullif(_data->>'user_id','')::uuid, _data->>'full_name_en', coalesce(_data->>'full_name_ar',''),
    coalesce(_data->>'position_en',''), coalesce(_data->>'position_ar',''), r,
    coalesce((_data->>'voting')::boolean, r NOT IN ('observer','invited_expert','secretary')),
    coalesce((_data->>'term_start')::date, current_date), nullif(_data->>'term_end','')::date, coalesce((_data->>'active')::boolean, true))
  ON CONFLICT (id) DO UPDATE SET user_id=EXCLUDED.user_id, full_name_en=EXCLUDED.full_name_en, full_name_ar=EXCLUDED.full_name_ar,
    position_en=EXCLUDED.position_en, position_ar=EXCLUDED.position_ar, board_role=EXCLUDED.board_role, voting=EXCLUDED.voting,
    term_start=EXCLUDED.term_start, term_end=EXCLUDED.term_end, active=EXCLUDED.active, updated_at=now()
  RETURNING id INTO rid;
  PERFORM public._board_log(NULL, 'member_upsert', rid::text, jsonb_build_object('role', r));
  RETURN rid;
END $$;
CREATE OR REPLACE FUNCTION public.board_member_deactivate(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN
  PERFORM public._board_require_secretary();
  UPDATE public.board_members SET active=false, updated_at=now() WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'member_not_found'; END IF;
  PERFORM public._board_log(NULL, 'member_deactivate', _id::text, '{}');
END $$;

-- Meetings
CREATE OR REPLACE FUNCTION public.board_meeting_create(_year int, _quarter int, _data jsonb DEFAULT '{}'::jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE rid uuid; seq int;
BEGIN
  PERFORM public._board_require_secretary();
  SELECT coalesce(max(sequence),0)+1 INTO seq FROM public.board_meetings WHERE year=_year AND quarter=_quarter;
  INSERT INTO public.board_meetings(year, quarter, sequence, title_en, title_ar, meeting_date, location_en, location_ar, mode, quorum_required, created_by)
  VALUES (_year, _quarter, seq,
    coalesce(nullif(_data->>'title_en',''), format('Q%s %s board review', _quarter, _year)),
    coalesce(nullif(_data->>'title_ar',''), format('مراجعة مجلس الإدارة للربع %s %s', _quarter, _year)),
    nullif(_data->>'meeting_date','')::timestamptz, coalesce(_data->>'location_en',''), coalesce(_data->>'location_ar',''),
    coalesce(_data->>'mode','in_person'), coalesce((_data->>'quorum_required')::numeric, 0.5), auth.uid())
  RETURNING id INTO rid;
  PERFORM public._board_log(rid, 'meeting_create', rid::text, jsonb_build_object('year',_year,'quarter',_quarter,'sequence',seq));
  RETURN rid;
END $$;
CREATE OR REPLACE FUNCTION public.board_meeting_update(_id uuid, _data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings;
BEGIN
  PERFORM public._board_require_secretary(); m := public._board_open_meeting(_id);
  UPDATE public.board_meetings SET title_en=coalesce(_data->>'title_en',title_en), title_ar=coalesce(_data->>'title_ar',title_ar),
    meeting_date=coalesce(nullif(_data->>'meeting_date','')::timestamptz, meeting_date), location_en=coalesce(_data->>'location_en',location_en),
    location_ar=coalesce(_data->>'location_ar',location_ar), mode=coalesce(_data->>'mode',mode),
    quorum_required=coalesce((_data->>'quorum_required')::numeric, quorum_required),
    summary_en=coalesce(_data->>'summary_en',summary_en), summary_ar=coalesce(_data->>'summary_ar',summary_ar),
    publication_id=coalesce(nullif(_data->>'publication_id','')::uuid, publication_id), updated_at=now() WHERE id=_id;
  PERFORM public._board_log(_id, 'meeting_update', _id::text, '{}');
END $$;
CREATE OR REPLACE FUNCTION public.board_meeting_set_status(_id uuid, _status text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings; ok boolean;
BEGIN
  PERFORM public._board_require_secretary(); m := public._board_open_meeting(_id);
  ok := (m.status, _status) IN (('draft','agenda_ready'),('agenda_ready','pack_sent'),('pack_sent','in_session'),('in_session','minutes_draft'))
     OR (_status = 'cancelled' AND m.status IN ('draft','agenda_ready','pack_sent'));
  IF NOT ok THEN RAISE EXCEPTION 'invalid_transition'; END IF;
  UPDATE public.board_meetings SET status=_status, updated_at=now() WHERE id=_id;
  PERFORM public._board_log(_id, 'meeting_status', _id::text, jsonb_build_object('from', m.status, 'to', _status));
  RETURN _status;
END $$;
-- closed is reached from approved minutes only; meetings are locked by then, so a dedicated path
CREATE OR REPLACE FUNCTION public.board_meeting_close(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN
  PERFORM public._board_require_secretary();
  UPDATE public.board_meetings SET status='closed', updated_at=now() WHERE id=_id AND status='minutes_approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_transition'; END IF;
  PERFORM public._board_log(_id, 'meeting_status', _id::text, jsonb_build_object('from','minutes_approved','to','closed'));
END $$;

-- Agenda
CREATE OR REPLACE FUNCTION public._board_agenda_write(_meeting uuid, _id uuid, _d jsonb, _status text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE rid uuid; att jsonb := coalesce(_d->'attachments','[]'::jsonb);
BEGIN
  IF jsonb_typeof(att) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(att) a WHERE coalesce(a->>'url','') !~ '^https://[^\s<>"]+$' OR length(coalesce(a->>'title','')) > 200) THEN RAISE EXCEPTION 'invalid_attachment'; END IF;
  INSERT INTO public.board_agenda_items AS g (id, meeting_id, position, kind, item_id, proposed_name, quadrant, from_ring, to_ring, title_en, title_ar,
    rationale_en, rationale_ar, benefits_en, benefits_ar, risks_en, risks_ar, estimated_cost, currency, assessment_score, source, source_id, presenter_member_id, attachments, status, created_by)
  VALUES (coalesce(_id, gen_random_uuid()), _meeting, coalesce((_d->>'position')::int, (SELECT coalesce(max(position),0)+1 FROM public.board_agenda_items WHERE meeting_id=_meeting)),
    _d->>'kind', nullif(_d->>'item_id',''), nullif(_d->>'proposed_name',''), nullif(_d->>'quadrant',''), nullif(_d->>'from_ring',''), nullif(_d->>'to_ring',''),
    coalesce(_d->>'title_en',''), coalesce(_d->>'title_ar',''), coalesce(_d->>'rationale_en',''), coalesce(_d->>'rationale_ar',''),
    coalesce(_d->>'benefits_en',''), coalesce(_d->>'benefits_ar',''), coalesce(_d->>'risks_en',''), coalesce(_d->>'risks_ar',''),
    nullif(_d->>'estimated_cost','')::numeric, coalesce(nullif(_d->>'currency',''),'SAR'), nullif(_d->>'assessment_score','')::numeric,
    coalesce(nullif(_d->>'source',''),'manual'), nullif(_d->>'source_id',''), nullif(_d->>'presenter_member_id','')::uuid, att, _status, auth.uid())
  ON CONFLICT (id) DO UPDATE SET position=EXCLUDED.position, kind=EXCLUDED.kind, item_id=EXCLUDED.item_id, proposed_name=EXCLUDED.proposed_name,
    quadrant=EXCLUDED.quadrant, from_ring=EXCLUDED.from_ring, to_ring=EXCLUDED.to_ring, title_en=EXCLUDED.title_en, title_ar=EXCLUDED.title_ar,
    rationale_en=EXCLUDED.rationale_en, rationale_ar=EXCLUDED.rationale_ar, benefits_en=EXCLUDED.benefits_en, benefits_ar=EXCLUDED.benefits_ar,
    risks_en=EXCLUDED.risks_en, risks_ar=EXCLUDED.risks_ar, estimated_cost=EXCLUDED.estimated_cost, currency=EXCLUDED.currency,
    assessment_score=EXCLUDED.assessment_score, presenter_member_id=EXCLUDED.presenter_member_id, attachments=EXCLUDED.attachments,
    status=coalesce(nullif(_d->>'status',''), g.status)
  WHERE g.meeting_id = _meeting
  RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'agenda_item_not_found'; END IF;
  RETURN rid;
END $$;
REVOKE ALL ON FUNCTION public._board_agenda_write(uuid,uuid,jsonb,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.board_propose_item(_meeting uuid, _data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings; rid uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_active_admin(auth.uid()) OR public.has_role(auth.uid(),'editor') OR public.is_board_member(auth.uid())) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  m := public._board_open_meeting(_meeting);
  IF m.status NOT IN ('draft','agenda_ready') THEN RAISE EXCEPTION 'agenda_closed'; END IF;
  rid := public._board_agenda_write(_meeting, NULL, _data - 'status', 'proposed');
  PERFORM public._board_log(_meeting, 'agenda_propose', rid::text, jsonb_build_object('kind', _data->>'kind'));
  RETURN rid;
END $$;
CREATE OR REPLACE FUNCTION public.board_agenda_upsert(_meeting uuid, _id uuid, _data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings; rid uuid;
BEGIN
  PERFORM public._board_require_secretary(); m := public._board_open_meeting(_meeting);
  IF coalesce(_data->>'status','') NOT IN ('','proposed','on_agenda','withdrawn','carried_over') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  rid := public._board_agenda_write(_meeting, _id, _data, coalesce(nullif(_data->>'status',''),'on_agenda'));
  PERFORM public._board_log(_meeting, 'agenda_upsert', rid::text, jsonb_build_object('status', _data->>'status'));
  RETURN rid;
END $$;
CREATE OR REPLACE FUNCTION public.board_agenda_reorder(_meeting uuid, _ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings;
BEGIN
  PERFORM public._board_require_secretary(); m := public._board_open_meeting(_meeting);
  UPDATE public.board_agenda_items g SET position = o.ord FROM unnest(_ids) WITH ORDINALITY o(id, ord) WHERE g.id=o.id AND g.meeting_id=_meeting;
  PERFORM public._board_log(_meeting, 'agenda_reorder', _meeting::text, jsonb_build_object('count', cardinality(_ids)));
END $$;

-- Attendance and quorum
CREATE OR REPLACE FUNCTION public.board_attendance_set(_meeting uuid, _member uuid, _status text, _proxy uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings;
BEGIN
  PERFORM public._board_require_secretary(); m := public._board_open_meeting(_meeting);
  IF _proxy IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.board_members WHERE id=_proxy AND active AND voting) THEN RAISE EXCEPTION 'invalid_proxy'; END IF;
  INSERT INTO public.board_attendance(meeting_id, member_id, status, proxy_member_id) VALUES (_meeting, _member, _status, CASE WHEN _status='proxy' THEN _proxy END)
  ON CONFLICT (meeting_id, member_id) DO UPDATE SET status=EXCLUDED.status, proxy_member_id=EXCLUDED.proxy_member_id;
  PERFORM public._board_log(_meeting, 'attendance_set', _member::text, jsonb_build_object('status', _status));
END $$;
CREATE OR REPLACE FUNCTION public.board_quorum(_meeting uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE total int; present int; q numeric;
BEGIN
  IF NOT public.can_view_board(auth.uid()) AND auth.role() <> 'service_role' THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  SELECT quorum_required INTO q FROM public.board_meetings WHERE id=_meeting;
  SELECT count(*) INTO total FROM public.board_members WHERE active AND voting;
  SELECT count(*) INTO present FROM public.board_attendance a JOIN public.board_members b ON b.id=a.member_id
    WHERE a.meeting_id=_meeting AND b.active AND b.voting AND a.status IN ('present','proxy');
  RETURN jsonb_build_object('voting_present', present, 'voting_total', total, 'met', total > 0 AND present >= ceil(total * coalesce(q,0.5)));
END $$;

-- Decisions
CREATE OR REPLACE FUNCTION public.board_decide(_agenda uuid, _data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE g public.board_agenda_items; m public.board_meetings; q jsonb; rid uuid; prev uuid;
  d text := _data->>'decision'; vf int := coalesce((_data->>'votes_for')::int,0); va int := coalesce((_data->>'votes_against')::int,0); vb int := coalesce((_data->>'votes_abstain')::int,0);
BEGIN
  PERFORM public._board_require_secretary();
  SELECT * INTO g FROM public.board_agenda_items WHERE id=_agenda;
  IF NOT FOUND THEN RAISE EXCEPTION 'agenda_item_not_found'; END IF;
  m := public._board_open_meeting(g.meeting_id);
  IF m.status NOT IN ('in_session','minutes_draft') THEN RAISE EXCEPTION 'not_in_session'; END IF;
  IF g.status NOT IN ('on_agenda','decided') THEN RAISE EXCEPTION 'not_on_agenda'; END IF;
  q := public.board_quorum(g.meeting_id);
  IF NOT (q->>'met')::boolean THEN RAISE EXCEPTION 'quorum_not_met'; END IF;
  IF vf + va + vb > (q->>'voting_present')::int THEN RAISE EXCEPTION 'too_many_votes'; END IF;
  IF d = 'approved_with_conditions' AND btrim(coalesce(_data->>'conditions_en','') || coalesce(_data->>'conditions_ar','')) = '' THEN RAISE EXCEPTION 'conditions_required'; END IF;
  IF d <> 'approved' AND btrim(coalesce(_data->>'rationale_en','') || coalesce(_data->>'rationale_ar','')) = '' THEN RAISE EXCEPTION 'rationale_required'; END IF;
  SELECT id INTO prev FROM public.board_decisions x WHERE agenda_item_id=_agenda AND NOT EXISTS (SELECT 1 FROM public.board_decisions y WHERE y.supersedes_id=x.id) ORDER BY decided_at DESC LIMIT 1;
  INSERT INTO public.board_decisions(meeting_id, agenda_item_id, decision, conditions_en, conditions_ar, votes_for, votes_against, votes_abstain,
    rationale_en, rationale_ar, effective_date, decided_by, supersedes_id)
  VALUES (g.meeting_id, _agenda, d, coalesce(_data->>'conditions_en',''), coalesce(_data->>'conditions_ar',''), vf, va, vb,
    coalesce(_data->>'rationale_en',''), coalesce(_data->>'rationale_ar',''),
    coalesce(nullif(_data->>'effective_date','')::date, (coalesce(m.meeting_date, now()) + interval '14 days')::date), auth.uid(), prev)
  RETURNING id INTO rid;
  UPDATE public.board_agenda_items SET status = CASE WHEN d='deferred' THEN 'carried_over' ELSE 'decided' END WHERE id=_agenda;
  PERFORM public._board_log(g.meeting_id, 'decide', rid::text, jsonb_build_object('agenda', _agenda, 'decision', d, 'for', vf, 'against', va, 'abstain', vb, 'supersedes', prev));
  RETURN rid;
END $$;
CREATE OR REPLACE FUNCTION public.board_mark_applied(_decision uuid, _change_event text, _citation text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE x public.board_decisions; st text;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_active_admin(auth.uid()) OR public.has_role(auth.uid(),'editor')) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  SELECT * INTO x FROM public.board_decisions WHERE id=_decision;
  IF NOT FOUND THEN RAISE EXCEPTION 'decision_not_found'; END IF;
  SELECT status INTO st FROM public.board_meetings WHERE id=x.meeting_id;
  IF st NOT IN ('minutes_approved','closed') THEN RAISE EXCEPTION 'minutes_not_approved'; END IF;
  IF x.decision NOT IN ('approved','approved_with_conditions') THEN RAISE EXCEPTION 'not_approved'; END IF;
  IF x.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  UPDATE public.board_decisions SET applied_at=now(), applied_by=auth.uid(), change_event_id=_change_event, citation_id=_citation WHERE id=_decision;
  PERFORM public._board_log(x.meeting_id, 'mark_applied', _decision::text, jsonb_build_object('change_event', _change_event, 'citation', _citation));
END $$;

-- Directions and actions
CREATE OR REPLACE FUNCTION public.board_direction_upsert(_meeting uuid, _id uuid, _d jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE rid uuid; m public.board_meetings;
BEGIN
  PERFORM public._board_require_secretary();
  IF _id IS NULL THEN m := public._board_open_meeting(_meeting); END IF;
  INSERT INTO public.board_directions AS t (id, meeting_id, title_en, title_ar, description_en, description_ar, theme, horizon, affected_quadrants, kpis, status, owner_member_id, review_date)
  VALUES (coalesce(_id, gen_random_uuid()), _meeting, _d->>'title_en', coalesce(_d->>'title_ar',''), coalesce(_d->>'description_en',''), coalesce(_d->>'description_ar',''),
    coalesce(_d->>'theme','other'), coalesce(_d->>'horizon','year'), coalesce(ARRAY(SELECT jsonb_array_elements_text(_d->'affected_quadrants')), '{}'),
    coalesce(_d->'kpis','[]'::jsonb), coalesce(_d->>'status','active'), nullif(_d->>'owner_member_id','')::uuid, nullif(_d->>'review_date','')::date)
  ON CONFLICT (id) DO UPDATE SET title_en=EXCLUDED.title_en, title_ar=EXCLUDED.title_ar, description_en=EXCLUDED.description_en, description_ar=EXCLUDED.description_ar,
    theme=EXCLUDED.theme, horizon=EXCLUDED.horizon, affected_quadrants=EXCLUDED.affected_quadrants, kpis=EXCLUDED.kpis, status=EXCLUDED.status,
    owner_member_id=EXCLUDED.owner_member_id, review_date=EXCLUDED.review_date, updated_at=now()
  RETURNING id INTO rid;
  PERFORM public._board_log(_meeting, 'direction_upsert', rid::text, jsonb_build_object('status', _d->>'status'));
  RETURN rid;
END $$;
CREATE OR REPLACE FUNCTION public.board_action_upsert(_meeting uuid, _id uuid, _d jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE rid uuid;
BEGIN
  PERFORM public._board_require_secretary();
  INSERT INTO public.board_actions AS t (id, meeting_id, decision_id, title_en, title_ar, owner_name, owner_user_id, due_date, status, notes)
  VALUES (coalesce(_id, gen_random_uuid()), _meeting, nullif(_d->>'decision_id','')::uuid, _d->>'title_en', coalesce(_d->>'title_ar',''),
    coalesce(_d->>'owner_name',''), nullif(_d->>'owner_user_id','')::uuid, nullif(_d->>'due_date','')::date, coalesce(_d->>'status','open'), coalesce(_d->>'notes',''))
  ON CONFLICT (id) DO UPDATE SET title_en=EXCLUDED.title_en, title_ar=EXCLUDED.title_ar, owner_name=EXCLUDED.owner_name, owner_user_id=EXCLUDED.owner_user_id,
    due_date=EXCLUDED.due_date, status=EXCLUDED.status, notes=EXCLUDED.notes, decision_id=EXCLUDED.decision_id, updated_at=now()
  RETURNING id INTO rid;
  PERFORM public._board_log(_meeting, 'action_upsert', rid::text, jsonb_build_object('status', _d->>'status'));
  RETURN rid;
END $$;

-- Minutes
CREATE OR REPLACE FUNCTION public.board_minutes_save(_meeting uuid, _en text, _ar text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings;
BEGIN
  PERFORM public._board_require_secretary(); m := public._board_open_meeting(_meeting);
  IF m.status <> 'minutes_draft' THEN RAISE EXCEPTION 'not_minutes_draft'; END IF;
  IF length(coalesce(_en,'')) > 100000 OR length(coalesce(_ar,'')) > 100000 THEN RAISE EXCEPTION 'too_long'; END IF;
  UPDATE public.board_meetings SET minutes_en=coalesce(_en,''), minutes_ar=coalesce(_ar,''), minutes_approved_by_secretary=NULL, updated_at=now() WHERE id=_meeting;
  PERFORM public._board_log(_meeting, 'minutes_save', _meeting::text, '{}');
END $$;
CREATE OR REPLACE FUNCTION public.board_minutes_approve(_meeting uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings; uid uuid := auth.uid(); is_chair boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  m := public._board_open_meeting(_meeting);
  IF m.status <> 'minutes_draft' THEN RAISE EXCEPTION 'not_minutes_draft'; END IF;
  IF m.minutes_approved_by_secretary IS NULL THEN
    PERFORM public._board_require_secretary();
    UPDATE public.board_meetings SET minutes_approved_by_secretary=uid, updated_at=now() WHERE id=_meeting;
    PERFORM public._board_log(_meeting, 'minutes_secretary_approve', _meeting::text, '{}');
    RETURN 'awaiting_chair';
  END IF;
  is_chair := EXISTS (SELECT 1 FROM public.board_members WHERE user_id=uid AND active AND board_role='chair');
  IF NOT is_chair THEN RAISE EXCEPTION 'chair_required' USING ERRCODE='42501'; END IF;
  IF uid = m.minutes_approved_by_secretary THEN RAISE EXCEPTION 'same_approver'; END IF;
  UPDATE public.board_meetings SET minutes_approved_by_chair=uid, status='minutes_approved', locked_at=now(), updated_at=now() WHERE id=_meeting;
  PERFORM public._board_log(_meeting, 'minutes_chair_approve', _meeting::text, '{}');
  RETURN 'minutes_approved';
END $$;
CREATE OR REPLACE FUNCTION public.board_publish_toggle(_meeting uuid, _published boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN
  PERFORM public._board_require_secretary();
  UPDATE public.board_meetings SET published=_published, updated_at=now() WHERE id=_meeting AND status IN ('minutes_approved','closed');
  IF NOT FOUND THEN RAISE EXCEPTION 'minutes_not_approved'; END IF;
  PERFORM public._board_log(_meeting, 'publish_toggle', _meeting::text, jsonb_build_object('published', _published));
END $$;

-- Public summary: published approved meetings only; no votes, minutes or member list beyond the chair.
CREATE OR REPLACE FUNCTION public.board_public() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'year', m.year, 'quarter', m.quarter, 'meeting_date', m.meeting_date, 'title_en', m.title_en, 'title_ar', m.title_ar,
    'summary_en', m.summary_en, 'summary_ar', m.summary_ar,
    'chair', (SELECT jsonb_build_object('name_en', full_name_en, 'name_ar', full_name_ar, 'position_en', position_en, 'position_ar', position_ar)
              FROM public.board_members WHERE board_role='chair' AND active LIMIT 1),
    'decisions', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', coalesce(g.proposed_name, g.item_id, g.title_en), 'title_en', g.title_en, 'title_ar', g.title_ar,
                    'kind', g.kind, 'decision', d.decision, 'from_ring', g.from_ring, 'to_ring', g.to_ring, 'effective_date', d.effective_date) ORDER BY g.position), '[]'::jsonb)
                  FROM public.board_decisions d JOIN public.board_agenda_items g ON g.id=d.agenda_item_id
                  WHERE d.meeting_id=m.id AND NOT EXISTS (SELECT 1 FROM public.board_decisions s WHERE s.supersedes_id=d.id)),
    'directions', (SELECT coalesce(jsonb_agg(jsonb_build_object('title_en', t.title_en, 'title_ar', t.title_ar, 'description_en', t.description_en, 'description_ar', t.description_ar,
                    'theme', t.theme, 'horizon', t.horizon, 'affected_quadrants', t.affected_quadrants)), '[]'::jsonb)
                   FROM public.board_directions t WHERE t.meeting_id=m.id AND t.status='active')
  ) ORDER BY m.year DESC, m.quarter DESC, m.sequence DESC), '[]'::jsonb)
  FROM public.board_meetings m WHERE m.published AND m.status IN ('minutes_approved','closed') $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['board_member_upsert(uuid,jsonb)','board_member_deactivate(uuid)','board_meeting_create(int,int,jsonb)','board_meeting_update(uuid,jsonb)',
    'board_meeting_set_status(uuid,text)','board_meeting_close(uuid)','board_propose_item(uuid,jsonb)','board_agenda_upsert(uuid,uuid,jsonb)','board_agenda_reorder(uuid,uuid[])',
    'board_attendance_set(uuid,uuid,text,uuid)','board_quorum(uuid)','board_decide(uuid,jsonb)','board_mark_applied(uuid,text,text)','board_direction_upsert(uuid,uuid,jsonb)',
    'board_action_upsert(uuid,uuid,jsonb)','board_minutes_save(uuid,text,text)','board_minutes_approve(uuid)','board_publish_toggle(uuid,boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.board_block_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.board_public() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.board_public() TO anon, authenticated, service_role;
