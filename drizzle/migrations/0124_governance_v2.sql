-- Governance committee V2: full rebuild (owner decision 2026-11-20; spec/SPEC-committee-v2.md).
-- Creates the gov_* engine beside V1; 0126 removes the V1 committee_* tables and functions:
-- pipeline -> meetings / circulation / fast track -> ADR decisions -> actions -> targets -> metrics.
-- Policy kept from V1: voters are active chairs/members; quorum auto = floor(n/2)+1 of non-recused
-- voters (or fixed); majority simple / two-thirds / unanimous with abstentions excluded; requesters
-- are recused automatically; decisions are locked; ring changes go through radar_mutate_item.

-- 2. Tables --------------------------------------------------------------------------------------
CREATE TABLE public.gov_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  quorum_mode text NOT NULL DEFAULT 'auto' CHECK (quorum_mode IN ('auto', 'fixed')),
  quorum_fixed integer NOT NULL DEFAULT 0 CHECK (quorum_fixed BETWEEN 0 AND 100),
  majority_rule text NOT NULL DEFAULT 'simple' CHECK (majority_rule IN ('simple', 'two_thirds', 'unanimous')),
  decision_sla_days integer NOT NULL DEFAULT 14 CHECK (decision_sla_days BETWEEN 1 AND 365),
  circulation_days integer NOT NULL DEFAULT 5 CHECK (circulation_days BETWEEN 1 AND 60),
  requirements jsonb NOT NULL DEFAULT '[
    {"key":"owner","label":"Owner named"},
    {"key":"security","label":"Security review done"},
    {"key":"assessment","label":"Assessment attached"},
    {"key":"summary","label":"Short summary written"}]'::jsonb,
  notices_released boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.gov_settings (id) VALUES (true);

CREATE TABLE public.gov_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 120),
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('chair', 'member', 'secretary', 'observer')),
  is_manager boolean NOT NULL DEFAULT false,
  term_start date,
  term_end date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (term_end IS NULL OR term_start IS NULL OR term_end >= term_start)
);

CREATE TABLE public.gov_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  scheduled_at timestamptz NOT NULL,
  location text NOT NULL DEFAULT '' CHECK (length(location) <= 300),
  stage text NOT NULL DEFAULT 'planned' CHECK (stage IN ('planned', 'prepared', 'in_session', 'minutes', 'closed')),
  quorum_required integer,
  opened_at timestamptz,
  closed_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.gov_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('request', 'ring_move', 'new_technology', 'retire', 'policy', 'exception', 'other')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 200),
  summary text NOT NULL DEFAULT '' CHECK (length(summary) <= 4000),
  technology_id text REFERENCES public.radar_items (id) ON DELETE SET NULL,
  proposed_ring text CHECK (proposed_ring IS NULL OR proposed_ring IN ('adopt', 'trial', 'assess', 'hold')),
  request_id uuid REFERENCES public.technology_requests (id) ON DELETE SET NULL,
  requested_by uuid,
  presenter_member uuid REFERENCES public.gov_members (id) ON DELETE SET NULL,
  risk text NOT NULL DEFAULT 'medium' CHECK (risk IN ('low', 'medium', 'high')),
  fast_track boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'in_review', 'scheduled', 'in_circulation', 'decided', 'withdrawn')),
  requirements jsonb NOT NULL DEFAULT '[]'::jsonb,
  meeting_id uuid REFERENCES public.gov_meetings (id) ON DELETE SET NULL,
  agenda_order integer NOT NULL DEFAULT 0,
  ai_summary text NOT NULL DEFAULT '' CHECK (length(ai_summary) <= 4000),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  decided_at timestamptz,
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT fast_track OR risk = 'low')
);
CREATE INDEX gov_items_status_idx ON public.gov_items (status);
CREATE INDEX gov_items_meeting_idx ON public.gov_items (meeting_id);
CREATE INDEX gov_items_technology_idx ON public.gov_items (technology_id);

CREATE TABLE public.gov_attendance (
  meeting_id uuid NOT NULL REFERENCES public.gov_meetings (id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.gov_members (id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'excused')),
  PRIMARY KEY (meeting_id, member_id)
);

CREATE TABLE public.gov_recusals (
  item_id uuid NOT NULL REFERENCES public.gov_items (id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.gov_members (id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, member_id)
);

CREATE TABLE public.gov_circulations (
  item_id uuid PRIMARY KEY REFERENCES public.gov_items (id) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closes_at timestamptz NOT NULL,
  closed_at timestamptz,
  opened_by uuid
);

CREATE TABLE public.gov_votes (
  item_id uuid NOT NULL REFERENCES public.gov_items (id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.gov_members (id) ON DELETE CASCADE,
  vote text NOT NULL CHECK (vote IN ('approve', 'reject', 'abstain')),
  channel text NOT NULL CHECK (channel IN ('meeting', 'circulation')),
  cast_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid,
  PRIMARY KEY (item_id, member_id)
);

CREATE TABLE public.gov_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.gov_items (id) ON DELETE CASCADE,
  meeting_id uuid REFERENCES public.gov_meetings (id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('meeting', 'circulation', 'fast_track')),
  outcome text NOT NULL CHECK (outcome IN ('approved', 'approved_with_conditions', 'rejected', 'changes_requested', 'deferred')),
  context text NOT NULL DEFAULT '' CHECK (length(context) <= 4000),
  options text NOT NULL DEFAULT '' CHECK (length(options) <= 4000),
  decision text NOT NULL CHECK (length(btrim(decision)) BETWEEN 5 AND 4000),
  consequences text NOT NULL DEFAULT '' CHECK (length(consequences) <= 4000),
  conditions text NOT NULL DEFAULT '' CHECK (length(conditions) <= 2000),
  condition_expires date,
  review_on date,
  impact_status text CHECK (impact_status IS NULL OR impact_status IN ('achieved', 'partly', 'not_achieved')),
  impact_note text NOT NULL DEFAULT '' CHECK (length(impact_note) <= 2000),
  impact_recorded_at timestamptz,
  votes_for integer NOT NULL DEFAULT 0,
  votes_against integer NOT NULL DEFAULT 0,
  votes_abstain integer NOT NULL DEFAULT 0,
  quorum_required integer,
  is_public boolean NOT NULL DEFAULT true,
  applied_at timestamptz,
  applied_by uuid,
  decided_by uuid,
  decided_at timestamptz NOT NULL DEFAULT now(),
  CHECK (outcome <> 'approved_with_conditions' OR (length(btrim(conditions)) > 0 AND condition_expires IS NOT NULL))
);
CREATE INDEX gov_decisions_item_idx ON public.gov_decisions (item_id);
CREATE INDEX gov_decisions_decided_idx ON public.gov_decisions (decided_at);

CREATE TABLE public.gov_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id uuid REFERENCES public.gov_decisions (id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.gov_items (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 300),
  owner_member uuid REFERENCES public.gov_members (id) ON DELETE SET NULL,
  owner_user uuid,
  due_on date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  done_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gov_actions_decision_idx ON public.gov_actions (decision_id);

CREATE TABLE public.gov_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  technology_id text REFERENCES public.radar_items (id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 200),
  standard text NOT NULL DEFAULT '' CHECK (length(standard) <= 500),
  rationale text NOT NULL DEFAULT '' CHECK (length(rationale) <= 2000),
  decision_id uuid REFERENCES public.gov_decisions (id) ON DELETE SET NULL,
  granted_on date NOT NULL DEFAULT current_date,
  expires_on date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_on >= granted_on)
);

CREATE TABLE public.gov_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period text NOT NULL CHECK (period ~ '^[0-9]{4}-Q[1-4]$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 200),
  metric text NOT NULL CHECK (metric IN ('decision_lead_time', 'decisions_on_time', 'execution_rate', 'actions_on_time', 'impact_achieved', 'manual')),
  target numeric NOT NULL CHECK (target >= 0),
  manual_value numeric,
  owner_member uuid REFERENCES public.gov_members (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.gov_minutes (
  meeting_id uuid PRIMARY KEY REFERENCES public.gov_meetings (id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 50000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  approved_by uuid,
  approved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Access helpers ------------------------------------------------------------------------------
CREATE FUNCTION public.gov_member_of(_u uuid) RETURNS uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT id FROM public.gov_members WHERE user_id = _u AND active LIMIT 1
$$;

CREATE FUNCTION public.gov_is_manager(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT _u IS NOT NULL AND (public.is_active_admin(_u)
    OR EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND is_manager))
$$;

/** Managers plus the chair and secretary run meetings (attendance, votes, minutes, decisions). */
CREATE FUNCTION public.gov_can_run(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.gov_is_manager(_u)
    OR EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND role IN ('chair', 'secretary'))
$$;

CREATE FUNCTION public.gov_can_read(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.feature_allowed('governance_committee', _u)
    AND (public.gov_is_manager(_u) OR public.gov_member_of(_u) IS NOT NULL)
$$;

CREATE FUNCTION public.gov_require(_level text) RETURNS uuid
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL OR NOT public.feature_allowed('governance_committee', u) THEN
    RAISE EXCEPTION 'The governance committee is not available.' USING ERRCODE = '42501';
  END IF;
  IF (_level = 'manager' AND NOT public.gov_is_manager(u))
     OR (_level = 'run' AND NOT public.gov_can_run(u))
     OR (_level = 'read' AND NOT public.gov_can_read(u))
     OR (_level = 'admin' AND NOT public.is_active_admin(u)) THEN
    RAISE EXCEPTION 'You do not have permission for this committee action.' USING ERRCODE = '42501';
  END IF;
  RETURN u;
END $$;

/** Voting members: active chairs/members within their term. */
CREATE FUNCTION public.gov_is_voter(m public.gov_members) RETURNS boolean
 LANGUAGE sql STABLE AS $$
  SELECT m.active AND m.role IN ('chair', 'member')
    AND (m.term_start IS NULL OR m.term_start <= current_date)
    AND (m.term_end IS NULL OR m.term_end >= current_date)
$$;

/** A member is recused from an item they requested or declared a conflict on. */
CREATE FUNCTION public.gov_is_recused(_item uuid, _member uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (SELECT 1 FROM public.gov_recusals WHERE item_id = _item AND member_id = _member)
    OR EXISTS (SELECT 1 FROM public.gov_items i JOIN public.gov_members m ON m.id = _member
               WHERE i.id = _item AND i.requested_by IS NOT NULL AND m.user_id = i.requested_by)
$$;

/** Votes, quorum and result for one item under the current settings. */
CREATE FUNCTION public.gov_tally(_item uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE s public.gov_settings; n int; q int; f int; a int; ab int; passed boolean;
BEGIN
  SELECT * INTO s FROM public.gov_settings WHERE id;
  SELECT count(*) INTO n FROM public.gov_members m WHERE public.gov_is_voter(m) AND NOT public.gov_is_recused(_item, m.id);
  q := CASE WHEN n = 0 THEN NULL WHEN s.quorum_mode = 'fixed' AND s.quorum_fixed > 0 THEN least(s.quorum_fixed, n) ELSE floor(n / 2.0)::int + 1 END;
  SELECT count(*) FILTER (WHERE v.vote = 'approve'), count(*) FILTER (WHERE v.vote = 'reject'), count(*) FILTER (WHERE v.vote = 'abstain')
    INTO f, a, ab
    FROM public.gov_votes v JOIN public.gov_members m ON m.id = v.member_id
   WHERE v.item_id = _item AND public.gov_is_voter(m) AND NOT public.gov_is_recused(_item, m.id);
  passed := CASE s.majority_rule
    WHEN 'unanimous' THEN f > 0 AND a = 0
    WHEN 'two_thirds' THEN f > 0 AND f * 3 >= (f + a) * 2
    ELSE f > a END;
  RETURN jsonb_build_object('voters', n, 'quorum', q, 'for', f, 'against', a, 'abstain', ab,
    'quorum_met', q IS NOT NULL AND f + a + ab >= q, 'passed', passed, 'rule', s.majority_rule);
END $$;

-- 4. Settings and members ------------------------------------------------------------------------
CREATE FUNCTION public.gov_settings_save(_p jsonb) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('admin');
BEGIN
  UPDATE public.gov_settings SET
    quorum_mode = coalesce(_p->>'quorum_mode', quorum_mode),
    quorum_fixed = coalesce((_p->>'quorum_fixed')::int, quorum_fixed),
    majority_rule = coalesce(_p->>'majority_rule', majority_rule),
    decision_sla_days = coalesce((_p->>'decision_sla_days')::int, decision_sla_days),
    circulation_days = coalesce((_p->>'circulation_days')::int, circulation_days),
    requirements = CASE WHEN jsonb_typeof(_p->'requirements') = 'array' THEN _p->'requirements' ELSE requirements END,
    notices_released = coalesce((_p->>'notices_released')::boolean, notices_released),
    updated_at = now(), updated_by = u
  WHERE id;
  PERFORM public.audit_record(u, 'gov.settings_saved', 'gov_settings', 'success', left(_p::text, 500));
END $$;

CREATE FUNCTION public.gov_member_save(_id uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid;
BEGIN
  IF (_p->>'is_manager')::boolean AND NOT public.is_active_admin(u) THEN
    RAISE EXCEPTION 'Only an admin can make someone a committee manager.' USING ERRCODE = '42501';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.gov_members (user_id, name, title, role, is_manager, term_start, term_end, active)
    VALUES (nullif(_p->>'user_id', '')::uuid, _p->>'name', coalesce(_p->>'title', ''), coalesce(_p->>'role', 'member'),
      coalesce((_p->>'is_manager')::boolean, false), nullif(_p->>'term_start', '')::date, nullif(_p->>'term_end', '')::date,
      coalesce((_p->>'active')::boolean, true))
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_members SET
      user_id = CASE WHEN _p ? 'user_id' THEN nullif(_p->>'user_id', '')::uuid ELSE user_id END,
      name = coalesce(_p->>'name', name), title = coalesce(_p->>'title', title), role = coalesce(_p->>'role', role),
      is_manager = CASE WHEN public.is_active_admin(u) THEN coalesce((_p->>'is_manager')::boolean, is_manager) ELSE is_manager END,
      term_start = CASE WHEN _p ? 'term_start' THEN nullif(_p->>'term_start', '')::date ELSE term_start END,
      term_end = CASE WHEN _p ? 'term_end' THEN nullif(_p->>'term_end', '')::date ELSE term_end END,
      active = coalesce((_p->>'active')::boolean, active)
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Member not found.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.member_saved', 'gov_members:' || r, 'success', coalesce(_p->>'role', ''));
  RETURN r;
END $$;

-- 5. Pipeline ------------------------------------------------------------------------------------
CREATE FUNCTION public.gov_requirements_template() RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', r->>'key', 'label', r->>'label', 'done', false)), '[]'::jsonb)
  FROM public.gov_settings s, jsonb_array_elements(s.requirements) r WHERE s.id
$$;

CREATE FUNCTION public.gov_item_save(_id uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid; cur public.gov_items; sla int;
BEGIN
  SELECT decision_sla_days INTO sla FROM public.gov_settings WHERE id;
  IF _id IS NULL THEN
    INSERT INTO public.gov_items (kind, title, summary, technology_id, proposed_ring, risk, fast_track, presenter_member,
      requirements, due_at, created_by, requested_by)
    VALUES (coalesce(_p->>'kind', 'other'), _p->>'title', coalesce(_p->>'summary', ''), nullif(_p->>'technology_id', ''),
      nullif(_p->>'proposed_ring', ''), coalesce(_p->>'risk', 'medium'), coalesce((_p->>'fast_track')::boolean, false),
      nullif(_p->>'presenter_member', '')::uuid, public.gov_requirements_template(), now() + make_interval(days => sla), u, NULL)
    RETURNING id INTO r;
  ELSE
    SELECT * INTO cur FROM public.gov_items WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
    IF cur.status IN ('decided', 'withdrawn') THEN RAISE EXCEPTION 'A decided or withdrawn item cannot be edited.'; END IF;
    UPDATE public.gov_items SET
      kind = coalesce(_p->>'kind', kind), title = coalesce(_p->>'title', title), summary = coalesce(_p->>'summary', summary),
      technology_id = CASE WHEN _p ? 'technology_id' THEN nullif(_p->>'technology_id', '') ELSE technology_id END,
      proposed_ring = CASE WHEN _p ? 'proposed_ring' THEN nullif(_p->>'proposed_ring', '') ELSE proposed_ring END,
      risk = coalesce(_p->>'risk', risk), fast_track = coalesce((_p->>'fast_track')::boolean, fast_track),
      presenter_member = CASE WHEN _p ? 'presenter_member' THEN nullif(_p->>'presenter_member', '')::uuid ELSE presenter_member END,
      updated_at = now()
    WHERE id = _id RETURNING id INTO r;
  END IF;
  PERFORM public.audit_record(u, 'gov.item_saved', 'gov_items:' || r, 'success', coalesce(_p->>'title', ''));
  RETURN r;
END $$;

CREATE FUNCTION public.gov_item_from_request(_request uuid, _note text) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager'); q public.technology_requests; r uuid; sla int;
BEGIN
  SELECT * INTO q FROM public.technology_requests WHERE id = _request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found.'; END IF;
  IF q.status NOT IN ('pending', 'needs_info') THEN RAISE EXCEPTION 'Only open requests can go to the committee.'; END IF;
  IF EXISTS (SELECT 1 FROM public.gov_items WHERE request_id = _request AND status NOT IN ('decided', 'withdrawn')) THEN
    RAISE EXCEPTION 'This request is already with the committee.';
  END IF;
  SELECT decision_sla_days INTO sla FROM public.gov_settings WHERE id;
  INSERT INTO public.gov_items (kind, title, summary, technology_id, proposed_ring, request_id, requested_by, requirements, due_at, created_by)
  VALUES ('request', left(coalesce(nullif(q.payload->>'name', ''), 'Technology request'), 200),
    left(concat_ws(E'\n\n', nullif(q.payload->>'description', ''), nullif(q.payload->>'reason', ''), nullif(btrim(coalesce(_note, '')), '')), 4000),
    (SELECT id FROM public.radar_items WHERE id = q.item_id), nullif(q.payload->>'ring', ''), q.id, q.user_id,
    public.gov_requirements_template(), now() + make_interval(days => sla), u)
  RETURNING id INTO r;
  UPDATE public.technology_requests SET committee_outcome = 'pending', updated_at = now(),
    conversation = conversation || jsonb_build_array(jsonb_build_object('author', 'admin', 'userId', u, 'source', 'committee',
      'message', left('Sent to committee' || coalesce(nullif(': ' || btrim(coalesce(_note, '')), ': '), ''), 5000), 'date', now()))
  WHERE id = q.id;
  PERFORM public.audit_record(u, 'gov.item_from_request', 'gov_items:' || r, 'success', q.id::text);
  RETURN r;
END $$;

CREATE FUNCTION public.gov_item_requirement(_id uuid, _key text, _done boolean) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  UPDATE public.gov_items SET updated_at = now(), requirements = (
    SELECT coalesce(jsonb_agg(CASE WHEN r->>'key' = _key
      THEN r || jsonb_build_object('done', _done, 'by', u, 'at', now()) ELSE r END), '[]'::jsonb)
    FROM jsonb_array_elements(requirements) r)
  WHERE id = _id AND status NOT IN ('decided', 'withdrawn');
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found or already closed.'; END IF;
END $$;

CREATE FUNCTION public.gov_item_set_status(_id uuid, _status text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager'); cur public.gov_items;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
  IF NOT ((cur.status = 'submitted' AND _status = 'in_review')
       OR (cur.status IN ('submitted', 'in_review', 'scheduled') AND _status = 'withdrawn')) THEN
    RAISE EXCEPTION 'This status change is not allowed.';
  END IF;
  IF cur.status = 'scheduled' AND EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = cur.meeting_id AND stage = 'in_session') THEN
    RAISE EXCEPTION 'The item is being discussed in a meeting now.';
  END IF;
  UPDATE public.gov_items SET status = _status, meeting_id = CASE WHEN _status = 'withdrawn' THEN NULL ELSE meeting_id END, updated_at = now() WHERE id = _id;
  IF _status = 'withdrawn' AND cur.request_id IS NOT NULL THEN
    UPDATE public.technology_requests SET committee_outcome = NULL, updated_at = now() WHERE id = cur.request_id AND committee_outcome = 'pending';
  END IF;
  PERFORM public.audit_record(u, 'gov.item_status', 'gov_items:' || _id, 'success', cur.status || '->' || _status);
END $$;

CREATE FUNCTION public.gov_requirements_done(_r jsonb) RETURNS boolean
 LANGUAGE sql IMMUTABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_r, '[]'::jsonb)) x WHERE NOT coalesce((x->>'done')::boolean, false))
$$;

CREATE FUNCTION public.gov_item_schedule(_id uuid, _meeting uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run'); cur public.gov_items; m public.gov_meetings;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
  IF _meeting IS NULL THEN
    IF cur.status <> 'scheduled' OR EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = cur.meeting_id AND stage NOT IN ('planned', 'prepared')) THEN
      RAISE EXCEPTION 'Only items on a meeting that has not started can be taken off the agenda.';
    END IF;
    UPDATE public.gov_items SET status = 'in_review', meeting_id = NULL, updated_at = now() WHERE id = _id;
    RETURN;
  END IF;
  SELECT * INTO m FROM public.gov_meetings WHERE id = _meeting;
  IF NOT FOUND OR m.stage NOT IN ('planned', 'prepared') THEN RAISE EXCEPTION 'Items can only be added to a meeting that has not started.'; END IF;
  IF cur.status NOT IN ('in_review', 'scheduled') THEN RAISE EXCEPTION 'Move the item to review before scheduling it.'; END IF;
  IF NOT public.gov_requirements_done(cur.requirements) THEN RAISE EXCEPTION 'Complete the item requirements before scheduling it.'; END IF;
  UPDATE public.gov_items SET status = 'scheduled', meeting_id = _meeting, updated_at = now(),
    agenda_order = coalesce((SELECT max(agenda_order) + 1 FROM public.gov_items WHERE meeting_id = _meeting), 1)
  WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.item_scheduled', 'gov_items:' || _id, 'success', _meeting::text);
END $$;

CREATE FUNCTION public.gov_item_ai_summary(_id uuid, _text text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  UPDATE public.gov_items SET ai_summary = left(coalesce(_text, ''), 4000), updated_at = now() WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
END $$;

-- 6. Meetings ------------------------------------------------------------------------------------
CREATE FUNCTION public.gov_meeting_save(_id uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_meetings (title, scheduled_at, location, created_by)
    VALUES (_p->>'title', (_p->>'scheduled_at')::timestamptz, coalesce(_p->>'location', ''), u) RETURNING id INTO r;
  ELSE
    UPDATE public.gov_meetings SET title = coalesce(_p->>'title', title),
      scheduled_at = coalesce((_p->>'scheduled_at')::timestamptz, scheduled_at), location = coalesce(_p->>'location', location)
    WHERE id = _id AND stage IN ('planned', 'prepared') RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Only a meeting that has not started can be edited.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.meeting_saved', 'gov_meetings:' || r, 'success', coalesce(_p->>'title', ''));
  RETURN r;
END $$;

CREATE FUNCTION public.gov_meeting_delete(_id uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _id AND stage IN ('planned', 'prepared')) THEN
    RAISE EXCEPTION 'Only a meeting that has not started can be deleted.';
  END IF;
  UPDATE public.gov_items SET status = 'in_review', meeting_id = NULL, updated_at = now() WHERE meeting_id = _id AND status = 'scheduled';
  DELETE FROM public.gov_meetings WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.meeting_deleted', 'gov_meetings:' || _id, 'success', '');
END $$;

CREATE FUNCTION public.gov_attendance_set(_meeting uuid, _member uuid, _status text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _meeting AND stage IN ('planned', 'prepared', 'in_session')) THEN
    RAISE EXCEPTION 'Attendance can no longer be changed for this meeting.';
  END IF;
  INSERT INTO public.gov_attendance (meeting_id, member_id, status) VALUES (_meeting, _member, _status)
  ON CONFLICT (meeting_id, member_id) DO UPDATE SET status = excluded.status;
END $$;

CREATE FUNCTION public.gov_agenda_order(_meeting uuid, _ids uuid[]) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run'); i int;
BEGIN
  FOR i IN 1 .. coalesce(array_length(_ids, 1), 0) LOOP
    UPDATE public.gov_items SET agenda_order = i WHERE id = _ids[i] AND meeting_id = _meeting;
  END LOOP;
END $$;

/** One-way meeting steps: planned -> prepared -> in_session -> minutes -> closed. */
CREATE FUNCTION public.gov_meeting_advance(_id uuid, _to text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run'); m public.gov_meetings; s public.gov_settings; n int; present int; q int;
BEGIN
  SELECT * INTO m FROM public.gov_meetings WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting not found.'; END IF;
  SELECT * INTO s FROM public.gov_settings WHERE id;
  IF m.stage = 'planned' AND _to = 'prepared' THEN
    IF NOT EXISTS (SELECT 1 FROM public.gov_items WHERE meeting_id = _id AND status = 'scheduled') THEN
      RAISE EXCEPTION 'Add at least one item to the agenda first.';
    END IF;
  ELSIF m.stage = 'prepared' AND _to = 'in_session' THEN
    SELECT count(*) INTO n FROM public.gov_members mm WHERE public.gov_is_voter(mm);
    SELECT count(*) INTO present FROM public.gov_attendance a JOIN public.gov_members mm ON mm.id = a.member_id
      WHERE a.meeting_id = _id AND a.status = 'present' AND public.gov_is_voter(mm);
    q := CASE WHEN n = 0 THEN NULL WHEN s.quorum_mode = 'fixed' AND s.quorum_fixed > 0 THEN least(s.quorum_fixed, n) ELSE floor(n / 2.0)::int + 1 END;
    IF q IS NULL OR present < q THEN
      RAISE EXCEPTION 'Quorum not met: % of % voting members present.', present, coalesce(q, 0);
    END IF;
    UPDATE public.gov_meetings SET quorum_required = q, opened_at = now() WHERE id = _id;
  ELSIF m.stage = 'in_session' AND _to = 'minutes' THEN
    IF EXISTS (SELECT 1 FROM public.gov_items WHERE meeting_id = _id AND status = 'scheduled') THEN
      RAISE EXCEPTION 'Decide or defer every agenda item first.';
    END IF;
    INSERT INTO public.gov_minutes (meeting_id) VALUES (_id) ON CONFLICT DO NOTHING;
  ELSIF m.stage = 'minutes' AND _to = 'closed' THEN
    IF NOT EXISTS (SELECT 1 FROM public.gov_minutes WHERE meeting_id = _id AND status = 'approved') THEN
      RAISE EXCEPTION 'Approve the minutes before closing the meeting.';
    END IF;
    UPDATE public.gov_meetings SET closed_at = now() WHERE id = _id;
  ELSE
    RAISE EXCEPTION 'A meeting cannot move from % to %.', m.stage, _to;
  END IF;
  UPDATE public.gov_meetings SET stage = _to WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.meeting_advanced', 'gov_meetings:' || _id, 'success', m.stage || '->' || _to);
END $$;

CREATE FUNCTION public.gov_minutes_save(_meeting uuid, _body text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _meeting AND stage IN ('in_session', 'minutes')) THEN
    RAISE EXCEPTION 'Minutes can be written during and after the session, before closing.';
  END IF;
  INSERT INTO public.gov_minutes (meeting_id, body) VALUES (_meeting, left(coalesce(_body, ''), 50000))
  ON CONFLICT (meeting_id) DO UPDATE SET body = excluded.body, updated_at = now() WHERE gov_minutes.status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved minutes are locked.'; END IF;
END $$;

CREATE FUNCTION public.gov_minutes_approve(_meeting uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := auth.uid();
BEGIN
  PERFORM public.gov_require('read');
  IF NOT (public.gov_is_manager(u) OR EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = u AND active AND role = 'chair')) THEN
    RAISE EXCEPTION 'Only the chair or a manager can approve minutes.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.gov_minutes SET status = 'approved', approved_by = u, approved_at = now()
  WHERE meeting_id = _meeting AND status = 'draft' AND length(btrim(body)) > 0
    AND EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _meeting AND stage = 'minutes');
  IF NOT FOUND THEN RAISE EXCEPTION 'Write the minutes and finish the session before approving.'; END IF;
  PERFORM public.audit_record(u, 'gov.minutes_approved', 'gov_meetings:' || _meeting, 'success', '');
END $$;

-- 7. Voting, recusal, circulation ----------------------------------------------------------------
CREATE FUNCTION public.gov_vote_open(_item uuid) RETURNS text
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT CASE
    WHEN i.status = 'scheduled' AND m.stage = 'in_session' THEN 'meeting'
    WHEN i.status = 'in_circulation' AND c.closed_at IS NULL AND c.closes_at > now() THEN 'circulation'
    ELSE NULL END
  FROM public.gov_items i LEFT JOIN public.gov_meetings m ON m.id = i.meeting_id
  LEFT JOIN public.gov_circulations c ON c.item_id = i.id WHERE i.id = _item
$$;

CREATE FUNCTION public.gov_vote_write(_item uuid, _member uuid, _vote text, _by uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE ch text := public.gov_vote_open(_item); m public.gov_members;
BEGIN
  IF ch IS NULL THEN RAISE EXCEPTION 'Voting is not open for this item.'; END IF;
  SELECT * INTO m FROM public.gov_members WHERE id = _member;
  IF NOT FOUND OR NOT public.gov_is_voter(m) THEN RAISE EXCEPTION 'Only active chairs and members vote.'; END IF;
  IF public.gov_is_recused(_item, _member) THEN RAISE EXCEPTION 'This member is recused from the item.'; END IF;
  INSERT INTO public.gov_votes (item_id, member_id, vote, channel, recorded_by) VALUES (_item, _member, _vote, ch, _by)
  ON CONFLICT (item_id, member_id) DO UPDATE SET vote = excluded.vote, channel = excluded.channel, cast_at = now(), recorded_by = excluded.recorded_by;
END $$;
REVOKE ALL ON FUNCTION public.gov_vote_write(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;

/** A member casts their own vote (meeting in session or open circulation). */
CREATE FUNCTION public.gov_vote_cast(_item uuid, _vote text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('read'); me uuid := public.gov_member_of(auth.uid());
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'You are not a committee member.' USING ERRCODE = '42501'; END IF;
  PERFORM public.gov_vote_write(_item, me, _vote, u);
END $$;

/** The chair, secretary or a manager records a vote said aloud in the meeting. */
CREATE FUNCTION public.gov_vote_record(_item uuid, _member uuid, _vote text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  IF public.gov_vote_open(_item) IS DISTINCT FROM 'meeting' THEN RAISE EXCEPTION 'Votes can be recorded only during a meeting.'; END IF;
  PERFORM public.gov_vote_write(_item, _member, _vote, u);
END $$;

CREATE FUNCTION public.gov_recusal_set(_item uuid, _member uuid, _on boolean, _note text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('read');
BEGIN
  IF NOT (public.gov_can_run(u) OR public.gov_member_of(u) = _member) THEN
    RAISE EXCEPTION 'You can only declare your own conflicts.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gov_items WHERE id = _item AND status IN ('decided', 'withdrawn')) THEN
    RAISE EXCEPTION 'The item is closed.';
  END IF;
  IF _on THEN
    INSERT INTO public.gov_recusals (item_id, member_id, note) VALUES (_item, _member, coalesce(_note, '')) ON CONFLICT DO NOTHING;
    DELETE FROM public.gov_votes WHERE item_id = _item AND member_id = _member;
  ELSE
    DELETE FROM public.gov_recusals WHERE item_id = _item AND member_id = _member;
  END IF;
  PERFORM public.audit_record(u, 'gov.recusal', 'gov_items:' || _item, 'success', _member || ':' || _on);
END $$;

CREATE FUNCTION public.gov_circulation_open(_item uuid, _days integer) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run'); cur public.gov_items; d int;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND OR cur.status <> 'in_review' THEN RAISE EXCEPTION 'Only items in review can be circulated.'; END IF;
  IF NOT public.gov_requirements_done(cur.requirements) THEN RAISE EXCEPTION 'Complete the item requirements before circulating it.'; END IF;
  SELECT coalesce(_days, circulation_days) INTO d FROM public.gov_settings WHERE id;
  IF d NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Choose between 1 and 60 days.'; END IF;
  DELETE FROM public.gov_votes WHERE item_id = _item;
  INSERT INTO public.gov_circulations (item_id, closes_at, opened_by) VALUES (_item, now() + make_interval(days => d), u)
  ON CONFLICT (item_id) DO UPDATE SET opened_at = now(), closes_at = excluded.closes_at, closed_at = NULL, opened_by = u;
  UPDATE public.gov_items SET status = 'in_circulation', updated_at = now() WHERE id = _item;
  PERFORM public.audit_record(u, 'gov.circulation_opened', 'gov_items:' || _item, 'success', d || ' days');
END $$;

-- 8. Decisions -----------------------------------------------------------------------------------
/** Carries a committee outcome back to the linked request, as V1 did when a meeting was finalized. */
CREATE FUNCTION public.gov_sync_request(_item public.gov_items, _outcome text, _text text, _actor uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE q public.technology_requests; o text; label text; label_ar text; msg text; nm text;
BEGIN
  IF _item.request_id IS NULL THEN RETURN; END IF;
  SELECT * INTO q FROM public.technology_requests WHERE id = _item.request_id FOR UPDATE;
  IF NOT FOUND OR q.status NOT IN ('pending', 'needs_info') THEN RETURN; END IF;
  o := CASE _outcome WHEN 'approved_with_conditions' THEN 'approved' ELSE _outcome END;
  label := CASE o WHEN 'approved' THEN 'Approved' WHEN 'rejected' THEN 'Rejected' WHEN 'changes_requested' THEN 'Needs info' ELSE 'Deferred' END;
  label_ar := CASE o WHEN 'approved' THEN 'تمت الموافقة' WHEN 'rejected' THEN 'مرفوض' WHEN 'changes_requested' THEN 'طُلبت تعديلات' ELSE 'مؤجل' END;
  msg := 'Committee decision: ' || label || coalesce(nullif(' — ' || btrim(coalesce(_text, '')), ' — '), '');
  UPDATE public.technology_requests SET committee_outcome = o,
    status = CASE o WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' WHEN 'changes_requested' THEN 'needs_info' ELSE status END,
    stage = CASE WHEN o IN ('approved', 'rejected') THEN 'decided' ELSE stage END,
    decided_at = CASE WHEN o IN ('approved', 'rejected') THEN now() ELSE decided_at END,
    stage_due_at = CASE WHEN o IN ('approved', 'rejected') THEN NULL ELSE stage_due_at END,
    updated_at = now(),
    conversation = conversation || jsonb_build_array(jsonb_build_object('author', 'admin', 'userId', _actor,
      'action', CASE o WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' WHEN 'changes_requested' THEN 'needs_info' ELSE 'committee_deferred' END,
      'source', 'committee', 'message', left(msg, 5000), 'date', now()))
  WHERE id = q.id;
  INSERT INTO public.request_decisions (request_id, round, stage, action, actor_id, reason, details)
  VALUES (q.id, q.round, q.stage, 'committee_outcome', _actor, left(msg, 5000), jsonb_build_object('outcome', o, 'gov_item', _item.id));
  nm := left(coalesce(q.payload->>'name', 'request'), 120);
  PERFORM public.notify_request_owner(q, 'request-committee:' || _item.id || ':' || o,
    'Committee decision on your request “' || nm || '”: ' || label, 'قرار اللجنة بشأن طلبك “' || nm || '”: ' || label_ar);
END $$;
REVOKE ALL ON FUNCTION public.gov_sync_request(public.gov_items, text, text, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.gov_record_decision(_item uuid, _channel text, _p jsonb, _t jsonb, _u uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE cur public.gov_items; o text := _p->>'outcome'; d uuid; final boolean;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  final := o IN ('approved', 'approved_with_conditions', 'rejected');
  INSERT INTO public.gov_decisions (item_id, meeting_id, channel, outcome, context, options, decision, consequences, conditions,
    condition_expires, review_on, votes_for, votes_against, votes_abstain, quorum_required, is_public, decided_by)
  VALUES (_item, CASE WHEN _channel = 'meeting' THEN cur.meeting_id END, _channel, o, coalesce(_p->>'context', ''),
    coalesce(_p->>'options', ''), coalesce(_p->>'decision', ''), coalesce(_p->>'consequences', ''), coalesce(_p->>'conditions', ''),
    nullif(_p->>'condition_expires', '')::date, nullif(_p->>'review_on', '')::date,
    coalesce((_t->>'for')::int, 0), coalesce((_t->>'against')::int, 0), coalesce((_t->>'abstain')::int, 0),
    (_t->>'quorum')::int, coalesce((_p->>'is_public')::boolean, true), _u)
  RETURNING id INTO d;
  UPDATE public.gov_items SET
    status = CASE WHEN final THEN 'decided' ELSE 'in_review' END,
    meeting_id = CASE WHEN final THEN meeting_id ELSE NULL END,
    decided_at = CASE WHEN final THEN now() ELSE decided_at END, updated_at = now()
  WHERE id = _item;
  UPDATE public.gov_circulations SET closed_at = now() WHERE item_id = _item AND closed_at IS NULL;
  PERFORM public.gov_sync_request(cur, o, _p->>'decision', _u);
  IF final AND public.webhook_wants('committee_decision') THEN
    INSERT INTO public.team_webhook_queue (item_id, from_ring, to_ring, event, summary)
    SELECT coalesce(cur.technology_id, ''), r.data->>'ring', coalesce(cur.proposed_ring, ''), 'committee_decision',
      jsonb_strip_nulls(jsonb_build_object('name', left(coalesce(r.data->>'name', cur.title), 150), 'outcome', o, 'decidedBy', 'committee'))
    FROM (SELECT 1) one LEFT JOIN public.radar_items r ON r.id = cur.technology_id;
  END IF;
  PERFORM public.audit_record(_u, 'gov.decision', 'gov_items:' || _item, 'success', _channel || ':' || o);
  RETURN d;
END $$;
REVOKE ALL ON FUNCTION public.gov_record_decision(uuid, text, jsonb, jsonb, uuid) FROM PUBLIC, anon, authenticated;

/** Records the committee's decision on an item in a meeting in session or after a circulation. */
CREATE FUNCTION public.gov_decide(_item uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run'); cur public.gov_items; ch text; t jsonb; o text := _p->>'outcome'; mstage text;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
  SELECT stage INTO mstage FROM public.gov_meetings WHERE id = cur.meeting_id;
  ch := CASE WHEN cur.status = 'scheduled' AND mstage = 'in_session' THEN 'meeting'
             WHEN cur.status = 'in_circulation' THEN 'circulation' END;
  IF ch IS NULL THEN RAISE EXCEPTION 'The item must be in a meeting in session or in circulation.'; END IF;
  IF o IS NULL OR o NOT IN ('approved', 'approved_with_conditions', 'rejected', 'changes_requested', 'deferred') THEN
    RAISE EXCEPTION 'Choose an outcome.';
  END IF;
  t := public.gov_tally(_item);
  IF o IN ('approved', 'approved_with_conditions', 'rejected') THEN
    IF NOT (t->>'quorum_met')::boolean THEN
      RAISE EXCEPTION 'Not enough votes: % cast, quorum is %.', (t->>'for')::int + (t->>'against')::int + (t->>'abstain')::int, coalesce(t->>'quorum', '0');
    END IF;
    IF o <> 'rejected' AND NOT (t->>'passed')::boolean THEN RAISE EXCEPTION 'The votes do not approve this item.'; END IF;
    IF o = 'rejected' AND (t->>'passed')::boolean THEN RAISE EXCEPTION 'The votes approve this item; it cannot be recorded as rejected.'; END IF;
  END IF;
  IF ch = 'circulation' AND o IN ('approved', 'approved_with_conditions', 'rejected')
     AND EXISTS (SELECT 1 FROM public.gov_circulations WHERE item_id = _item AND closes_at > now())
     AND (t->>'for')::int + (t->>'against')::int + (t->>'abstain')::int < (t->>'voters')::int THEN
    RAISE EXCEPTION 'Circulation is still open and not everyone has voted.';
  END IF;
  RETURN public.gov_record_decision(_item, ch, _p, t, u);
END $$;

/** Low-risk fast-track items: the chair (or an admin) decides alone; reported at the next meeting. */
CREATE FUNCTION public.gov_fast_track(_item uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('read'); cur public.gov_items;
BEGIN
  IF NOT (public.is_active_admin(u) OR EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = u AND active AND role = 'chair')) THEN
    RAISE EXCEPTION 'Only the chair or an admin can use the fast track.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND OR cur.status NOT IN ('submitted', 'in_review') THEN RAISE EXCEPTION 'Only open items can be fast-tracked.'; END IF;
  IF NOT cur.fast_track OR cur.risk <> 'low' THEN RAISE EXCEPTION 'Only low-risk items marked for the fast track qualify.'; END IF;
  IF coalesce(_p->>'outcome', '') NOT IN ('approved', 'rejected', 'changes_requested') THEN RAISE EXCEPTION 'Choose approve, reject or request changes.'; END IF;
  RETURN public.gov_record_decision(_item, 'fast_track', _p, '{}'::jsonb, u);
END $$;

/** Applies an approved ring change to the radar (through radar_mutate_item) or marks it carried out. */
CREATE FUNCTION public.gov_decision_apply(_id uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager'); d public.gov_decisions; i public.gov_items; r public.radar_items;
BEGIN
  SELECT * INTO d FROM public.gov_decisions WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR d.outcome NOT IN ('approved', 'approved_with_conditions') THEN RAISE EXCEPTION 'Only approvals can be applied.'; END IF;
  IF d.applied_at IS NOT NULL THEN RAISE EXCEPTION 'Already applied.'; END IF;
  SELECT * INTO i FROM public.gov_items WHERE id = d.item_id;
  IF i.technology_id IS NOT NULL AND i.proposed_ring IS NOT NULL THEN
    SELECT * INTO r FROM public.radar_items WHERE id = i.technology_id;
    IF FOUND AND r.data->>'ring' IS DISTINCT FROM i.proposed_ring THEN
      PERFORM public.radar_mutate_item('move', r.data || jsonb_build_object('id', r.id, 'ring', i.proposed_ring), r.revision,
        left('Committee decision GOV-' || i.ref || ': ' || d.decision, 500), 'manage');
    END IF;
  END IF;
  UPDATE public.gov_decisions SET applied_at = now(), applied_by = u WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.decision_applied', 'gov_decisions:' || _id, 'success', coalesce(i.proposed_ring, ''));
END $$;

CREATE FUNCTION public.gov_decision_review(_id uuid, _status text, _note text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  UPDATE public.gov_decisions SET impact_status = _status, impact_note = left(coalesce(_note, ''), 2000), impact_recorded_at = now()
  WHERE id = _id AND outcome IN ('approved', 'approved_with_conditions');
  IF NOT FOUND THEN RAISE EXCEPTION 'Only approvals have an impact review.'; END IF;
  PERFORM public.audit_record(u, 'gov.impact_review', 'gov_decisions:' || _id, 'success', _status);
END $$;

-- 9. Actions, exceptions, targets ----------------------------------------------------------------
CREATE FUNCTION public.gov_action_save(_id uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('run'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_actions (decision_id, item_id, title, owner_member, owner_user, due_on, created_by)
    VALUES (nullif(_p->>'decision_id', '')::uuid, nullif(_p->>'item_id', '')::uuid, _p->>'title',
      nullif(_p->>'owner_member', '')::uuid, nullif(_p->>'owner_user', '')::uuid, nullif(_p->>'due_on', '')::date, u)
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_actions SET title = coalesce(_p->>'title', title),
      owner_member = CASE WHEN _p ? 'owner_member' THEN nullif(_p->>'owner_member', '')::uuid ELSE owner_member END,
      owner_user = CASE WHEN _p ? 'owner_user' THEN nullif(_p->>'owner_user', '')::uuid ELSE owner_user END,
      due_on = CASE WHEN _p ? 'due_on' THEN nullif(_p->>'due_on', '')::date ELSE due_on END, updated_at = now()
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Action not found.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.action_saved', 'gov_actions:' || r, 'success', coalesce(_p->>'title', ''));
  RETURN r;
END $$;

/** Progress on an action: by the people who run the committee or by the action's owner. */
CREATE FUNCTION public.gov_action_progress(_id uuid, _progress integer, _status text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('read'); a public.gov_actions; st text; pr int;
BEGIN
  SELECT * INTO a FROM public.gov_actions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Action not found.'; END IF;
  IF NOT (public.gov_can_run(u) OR a.owner_user = u OR a.owner_member = public.gov_member_of(u)) THEN
    RAISE EXCEPTION 'Only the action owner or the committee can update it.' USING ERRCODE = '42501';
  END IF;
  st := coalesce(_status, CASE WHEN _progress >= 100 THEN 'done' WHEN _progress > 0 THEN 'in_progress' ELSE a.status END);
  pr := CASE WHEN st = 'done' THEN 100 ELSE least(greatest(coalesce(_progress, a.progress), 0), 99) END;
  UPDATE public.gov_actions SET status = st, progress = CASE WHEN st = 'cancelled' THEN a.progress ELSE pr END,
    done_at = CASE WHEN st = 'done' THEN coalesce(a.done_at, now()) ELSE NULL END, updated_at = now()
  WHERE id = _id;
END $$;

CREATE FUNCTION public.gov_exception_save(_id uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_exceptions (technology_id, title, standard, rationale, decision_id, granted_on, expires_on, created_by)
    VALUES (nullif(_p->>'technology_id', ''), _p->>'title', coalesce(_p->>'standard', ''), coalesce(_p->>'rationale', ''),
      nullif(_p->>'decision_id', '')::uuid, coalesce(nullif(_p->>'granted_on', '')::date, current_date), (_p->>'expires_on')::date, u)
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_exceptions SET title = coalesce(_p->>'title', title), standard = coalesce(_p->>'standard', standard),
      rationale = coalesce(_p->>'rationale', rationale), expires_on = coalesce(nullif(_p->>'expires_on', '')::date, expires_on),
      status = coalesce(_p->>'status', status)
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Exception not found.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.exception_saved', 'gov_exceptions:' || r, 'success', coalesce(_p->>'status', ''));
  RETURN r;
END $$;

CREATE FUNCTION public.gov_target_save(_id uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_targets (period, title, metric, target, manual_value, owner_member)
    VALUES (_p->>'period', _p->>'title', _p->>'metric', (_p->>'target')::numeric, nullif(_p->>'manual_value', '')::numeric,
      nullif(_p->>'owner_member', '')::uuid)
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_targets SET period = coalesce(_p->>'period', period), title = coalesce(_p->>'title', title),
      metric = coalesce(_p->>'metric', metric), target = coalesce((_p->>'target')::numeric, target),
      manual_value = CASE WHEN _p ? 'manual_value' THEN nullif(_p->>'manual_value', '')::numeric ELSE manual_value END,
      owner_member = CASE WHEN _p ? 'owner_member' THEN nullif(_p->>'owner_member', '')::uuid ELSE owner_member END
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Target not found.'; END IF;
  END IF;
  RETURN r;
END $$;

CREATE FUNCTION public.gov_target_delete(_id uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('manager');
BEGIN
  DELETE FROM public.gov_targets WHERE id = _id;
END $$;

-- 10. Metrics, public log, reminders -------------------------------------------------------------
/** Committee measures for a period; read by managers and members. */
CREATE FUNCTION public.gov_metrics(_from timestamptz, _to timestamptz) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('read'); r jsonb;
BEGIN
  WITH dec AS (
    SELECT d.*, i.submitted_at, i.due_at FROM public.gov_decisions d JOIN public.gov_items i ON i.id = d.item_id
    WHERE d.decided_at >= _from AND d.decided_at < _to
  ), fin AS (SELECT * FROM dec WHERE outcome IN ('approved', 'approved_with_conditions', 'rejected')),
  act AS (SELECT * FROM public.gov_actions WHERE status <> 'cancelled' AND created_at < _to
            AND (created_at >= _from OR status IN ('open', 'in_progress'))),
  meet AS (SELECT id FROM public.gov_meetings WHERE opened_at >= _from AND opened_at < _to)
  SELECT jsonb_build_object(
    'waiting', (SELECT count(*) FROM public.gov_items WHERE status IN ('submitted', 'in_review', 'scheduled', 'in_circulation')),
    'past_due', (SELECT count(*) FROM public.gov_items WHERE status IN ('submitted', 'in_review', 'scheduled', 'in_circulation') AND due_at < now()),
    'by_status', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status, count(*) n FROM public.gov_items GROUP BY status) s),
    'decisions', (SELECT count(*) FROM fin),
    'outcomes', (SELECT coalesce(jsonb_object_agg(outcome, n), '{}') FROM (SELECT outcome, count(*) n FROM dec GROUP BY outcome) o),
    'channels', (SELECT coalesce(jsonb_object_agg(channel, n), '{}') FROM (SELECT channel, count(*) n FROM fin GROUP BY channel) c),
    'avg_lead_days', (SELECT round(avg(extract(epoch FROM decided_at - submitted_at) / 86400)::numeric, 1) FROM fin),
    'decided_on_time', (SELECT count(*) FROM fin WHERE decided_at <= due_at),
    'actions_total', (SELECT count(*) FROM act),
    'actions_done', (SELECT count(*) FROM act WHERE status = 'done'),
    'actions_done_on_time', (SELECT count(*) FROM act WHERE status = 'done' AND (due_on IS NULL OR done_at::date <= due_on)),
    'actions_overdue', (SELECT count(*) FROM public.gov_actions WHERE status IN ('open', 'in_progress') AND due_on < current_date),
    'impact_reviewed', (SELECT count(*) FROM public.gov_decisions WHERE impact_status IS NOT NULL AND impact_recorded_at >= _from AND impact_recorded_at < _to),
    'impact_achieved', (SELECT count(*) FROM public.gov_decisions WHERE impact_status = 'achieved' AND impact_recorded_at >= _from AND impact_recorded_at < _to),
    'reviews_due', (SELECT count(*) FROM public.gov_decisions WHERE review_on <= current_date AND impact_status IS NULL AND outcome IN ('approved', 'approved_with_conditions')),
    'conditions_expiring', (SELECT count(*) FROM public.gov_decisions WHERE outcome = 'approved_with_conditions' AND condition_expires BETWEEN current_date AND current_date + 30),
    'exceptions_active', (SELECT count(*) FROM public.gov_exceptions WHERE status = 'active' AND expires_on >= current_date),
    'exceptions_expiring', (SELECT count(*) FROM public.gov_exceptions WHERE status = 'active' AND expires_on BETWEEN current_date AND current_date + 30),
    'not_applied', (SELECT count(*) FROM public.gov_decisions WHERE outcome IN ('approved', 'approved_with_conditions') AND applied_at IS NULL),
    'by_month', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', m, 'decisions', n) ORDER BY m), '[]')
                 FROM (SELECT to_char(decided_at, 'YYYY-MM') m, count(*) n FROM fin GROUP BY 1) bm),
    'meetings', (SELECT count(*) FROM meet),
    'members', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'role', m.role, 'title', m.title, 'is_manager', m.is_manager, 'active', m.active,
        'term_start', m.term_start, 'term_end', m.term_end, 'user_id', m.user_id,
        'meetings', (SELECT count(*) FROM public.gov_attendance a WHERE a.member_id = m.id AND a.meeting_id IN (SELECT id FROM meet)),
        'present', (SELECT count(*) FROM public.gov_attendance a WHERE a.member_id = m.id AND a.status = 'present' AND a.meeting_id IN (SELECT id FROM meet)),
        'votes', (SELECT count(*) FROM public.gov_votes v WHERE v.member_id = m.id AND v.cast_at >= _from AND v.cast_at < _to),
        'open_actions', (SELECT count(*) FROM public.gov_actions x WHERE x.owner_member = m.id AND x.status IN ('open', 'in_progress')),
        'overdue_actions', (SELECT count(*) FROM public.gov_actions x WHERE x.owner_member = m.id AND x.status IN ('open', 'in_progress') AND x.due_on < current_date))
        ORDER BY m.active DESC, m.role, m.name), '[]') FROM public.gov_members m)
  ) INTO r;
  RETURN r;
END $$;

/** Read-only decision log for every signed-in person: decisions and reasons, never votes or people. */
CREATE FUNCTION public.gov_public_decisions(_technology text DEFAULT NULL)
 RETURNS TABLE (ref bigint, title text, technology_id text, proposed_ring text, outcome text, channel text,
   decision text, consequences text, conditions text, condition_expires date, decided_at timestamptz, applied boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT i.ref, i.title, i.technology_id, i.proposed_ring, d.outcome, d.channel, d.decision, d.consequences, d.conditions,
    d.condition_expires, d.decided_at, d.applied_at IS NOT NULL
  FROM public.gov_decisions d JOIN public.gov_items i ON i.id = d.item_id
  WHERE d.is_public AND d.outcome IN ('approved', 'approved_with_conditions', 'rejected')
    AND public.feature_allowed('governance_committee', auth.uid())
    AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid())
    AND (_technology IS NULL OR i.technology_id = _technology)
  ORDER BY d.decided_at DESC
  LIMIT 500
$$;

/** Counts for the scheduled reminder job (service role); notices stay held until released. */
CREATE FUNCTION public.gov_reminder_counts() RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT jsonb_build_object(
    'released', (SELECT notices_released FROM public.gov_settings WHERE id),
    'overdue_actions', (SELECT count(*) FROM public.gov_actions WHERE status IN ('open', 'in_progress') AND due_on < current_date),
    'conditions_expiring', (SELECT count(*) FROM public.gov_decisions WHERE outcome = 'approved_with_conditions' AND condition_expires BETWEEN current_date AND current_date + 14),
    'exceptions_expiring', (SELECT count(*) FROM public.gov_exceptions WHERE status = 'active' AND expires_on BETWEEN current_date AND current_date + 14),
    'reviews_due', (SELECT count(*) FROM public.gov_decisions WHERE review_on <= current_date AND impact_status IS NULL AND outcome IN ('approved', 'approved_with_conditions')),
    'circulations_closing', (SELECT count(*) FROM public.gov_circulations WHERE closed_at IS NULL AND closes_at < now() + interval '1 day'))
$$;
REVOKE ALL ON FUNCTION public.gov_reminder_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gov_reminder_counts() TO service_role;

-- 11. Row level security: reads for managers and members, writes only through the functions above -
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['gov_settings', 'gov_members', 'gov_meetings', 'gov_items', 'gov_attendance', 'gov_recusals',
    'gov_circulations', 'gov_decisions', 'gov_actions', 'gov_exceptions', 'gov_targets', 'gov_minutes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.gov_can_read(auth.uid()))', t || '_read', t);
  END LOOP;
END $$;
ALTER TABLE public.gov_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gov_votes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.gov_votes TO authenticated;
GRANT ALL ON public.gov_votes TO service_role;
CREATE POLICY gov_votes_read ON public.gov_votes FOR SELECT TO authenticated
  USING (public.gov_can_read(auth.uid()) AND (public.gov_can_run(auth.uid()) OR member_id = public.gov_member_of(auth.uid())));

-- Function grants: everything callable by signed-in users checks permissions inside.
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'gov\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.f);
    IF r.proname NOT IN ('gov_vote_write', 'gov_sync_request', 'gov_record_decision', 'gov_reminder_counts') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
  END LOOP;
END $$;
