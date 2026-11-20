-- Governance committee rebuild (forward-only, additive). Adds member roles and quorum, a Review
-- stage, per-item proposals/outcomes, recorded votes, item discussion and links, agenda ordering,
-- follow-up links and an in-progress follow-up status. Existing meetings, decisions, follow-ups
-- and members are kept and backfilled. Legacy functions keep working for the published app.
-- Unchanged rules: admins + committee managers only (committee_require / committee_access),
-- RLS reads, definer-only writes, append-only admin_activity audit, finalized minutes locked,
-- radar changes only through committee_apply_decision -> radar_mutate_item.

-- 1. Members: Chair / Member / Observer
ALTER TABLE public.committee_members ADD COLUMN role text NOT NULL DEFAULT 'member';
ALTER TABLE public.committee_members ADD CONSTRAINT committee_members_role_check
  CHECK (role IN ('chair','member','observer'));

-- 2. Settings: quorum (0 = no quorum)
ALTER TABLE public.committee_settings ADD COLUMN quorum smallint NOT NULL DEFAULT 0;
ALTER TABLE public.committee_settings ADD CONSTRAINT committee_settings_quorum_check
  CHECK (quorum BETWEEN 0 AND 50);

-- 3. Meetings gain the Review stage (draft = Agenda, review, held = Decide, finalized)
ALTER TABLE public.committee_meetings DROP CONSTRAINT committee_meetings_status_check;
ALTER TABLE public.committee_meetings ADD CONSTRAINT committee_meetings_status_check
  CHECK (status IN ('draft','review','held','finalized'));

-- 4. Attendance gains "invited" (on the list, not yet marked)
ALTER TABLE public.committee_attendance DROP CONSTRAINT committee_attendance_status_check;
ALTER TABLE public.committee_attendance ADD CONSTRAINT committee_attendance_status_check
  CHECK (status IN ('invited','present','absent','apologised'));

-- 5. Agenda items: proposal, outcome, links
ALTER TABLE public.committee_agenda_items
  ADD COLUMN proposal text CHECK (proposal IN ('add','move','remove','keep')),
  ADD COLUMN proposal_quadrant text CHECK (length(proposal_quadrant) <= 80),
  ADD COLUMN proposal_ring text CHECK (proposal_ring IN ('adopt','trial','assess','hold')),
  ADD COLUMN proposal_note text NOT NULL DEFAULT '' CHECK (length(proposal_note) <= 2000),
  ADD COLUMN outcome text CHECK (outcome IN ('approved','rejected','deferred','changes_requested')),
  ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(attachments) = 'array' AND jsonb_array_length(attachments) <= 10);
COMMENT ON COLUMN public.committee_agenda_items.decision IS
  'Radar effect derived from outcome + proposal (add/move/remove/no_change/defer); read by apply, minutes and the technology page.';
COMMENT ON COLUMN public.committee_agenda_items.vote_note IS
  'Vote tally captured when the decision is recorded (legacy free-text notes kept).';

-- Backfill existing decisions (finalized rows included; the lock trigger is paused for this statement only).
ALTER TABLE public.committee_agenda_items DISABLE TRIGGER committee_agenda_lock;
UPDATE public.committee_agenda_items SET
  proposal = CASE decision WHEN 'add' THEN 'add' WHEN 'move' THEN 'move' WHEN 'remove' THEN 'remove' WHEN 'no_change' THEN 'keep' END,
  proposal_quadrant = CASE WHEN decision = 'add' THEN left(target_quadrant, 80) END,
  proposal_ring = CASE WHEN decision IN ('add','move') AND to_ring IN ('adopt','trial','assess','hold') THEN to_ring END,
  outcome = CASE WHEN decision IN ('add','move','remove','no_change') THEN 'approved' WHEN decision = 'defer' THEN 'deferred' END
WHERE decision IS NOT NULL AND outcome IS NULL;
ALTER TABLE public.committee_agenda_items ENABLE TRIGGER committee_agenda_lock;

-- 6. Follow-ups: link to an agenda item, in-progress status
ALTER TABLE public.committee_actions
  ADD COLUMN agenda_item_id uuid REFERENCES public.committee_agenda_items(id) ON DELETE SET NULL;
ALTER TABLE public.committee_actions DROP CONSTRAINT committee_actions_status_check;
ALTER TABLE public.committee_actions ADD CONSTRAINT committee_actions_status_check
  CHECK (status IN ('open','in_progress','done'));
CREATE INDEX committee_actions_item_idx ON public.committee_actions (agenda_item_id);

-- 7. Votes and discussion
CREATE TABLE public.committee_votes (
  agenda_item_id uuid NOT NULL REFERENCES public.committee_agenda_items(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.committee_members(id),
  vote text NOT NULL CHECK (vote IN ('for','against','abstain')),
  recorded_by uuid,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agenda_item_id, member_id)
);
CREATE TABLE public.committee_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agenda_item_id uuid NOT NULL REFERENCES public.committee_agenda_items(id) ON DELETE CASCADE,
  author_id uuid,
  author_label text NOT NULL DEFAULT '' CHECK (length(author_label) <= 120),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX committee_comments_item_idx ON public.committee_comments (agenda_item_id, created_at);

REVOKE ALL ON public.committee_votes, public.committee_comments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.committee_votes, public.committee_comments TO authenticated;
GRANT ALL ON public.committee_votes, public.committee_comments TO service_role;
ALTER TABLE public.committee_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Committee reads votes" ON public.committee_votes FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads comments" ON public.committee_comments FOR SELECT TO authenticated USING (public.committee_access());
CREATE TRIGGER committee_votes_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_votes FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_comments_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_comments FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');

-- Votes and comments lock with their meeting's minutes; comments are never edited.
CREATE FUNCTION public.committee_item_child_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _item uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.agenda_item_id ELSE NEW.agenda_item_id END;
BEGIN
  IF TG_TABLE_NAME = 'committee_comments' AND TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'comment_immutable'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
             WHERE a.id = _item AND m.status = 'finalized') THEN
    RAISE EXCEPTION 'meeting_finalized';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.committee_item_child_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER committee_votes_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_votes FOR EACH ROW EXECUTE FUNCTION public.committee_item_child_guard();
CREATE TRIGGER committee_comments_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_comments FOR EACH ROW EXECUTE FUNCTION public.committee_item_child_guard();

-- 8. Helpers
CREATE FUNCTION public.committee_present_voters(_meeting uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*)::int FROM public.committee_attendance a JOIN public.committee_members m ON m.id = a.member_id
  WHERE a.meeting_id = _meeting AND a.status = 'present' AND m.active AND m.role IN ('chair','member')
$$;
REVOKE ALL ON FUNCTION public.committee_present_voters(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_present_voters(uuid) TO service_role;

CREATE FUNCTION public.committee_valid_quadrant(_q text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT _q IS NOT NULL AND EXISTS (SELECT 1 FROM public.radar_config c, jsonb_array_elements(coalesce(c.value, '[]'::jsonb)) e
    WHERE c.key = 'categories' AND e->>'id' = _q)
$$;
REVOKE ALL ON FUNCTION public.committee_valid_quadrant(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_valid_quadrant(text) TO service_role;

-- 9. Members and settings
CREATE FUNCTION public.committee_member_upsert(_id uuid, _full_name text, _job_title text, _email text, _active boolean, _role text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(_role, '') NOT IN ('chair','member','observer') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  IF coalesce(btrim(_email), '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF coalesce(btrim(_full_name), '') = '' THEN RAISE EXCEPTION 'name_required'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_members WHERE lower(email) = lower(btrim(_email)) AND id IS DISTINCT FROM _id) THEN RAISE EXCEPTION 'email_in_use'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_members(full_name, job_title, email, active, role, updated_by)
    VALUES (btrim(_full_name), btrim(coalesce(_job_title, '')), btrim(_email), coalesce(_active, true), _role, auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_members SET full_name = btrim(_full_name), job_title = btrim(coalesce(_job_title, '')),
      email = btrim(_email), active = coalesce(_active, true), role = _role, updated_at = now(), updated_by = auth.uid()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.member_saved', _r::text, _role);
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_settings_update(_cadence text, _quorum integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _cadence NOT IN ('quarterly','semiannual') THEN RAISE EXCEPTION 'invalid_cadence'; END IF;
  IF _quorum IS NULL OR _quorum < 0 OR _quorum > 50 THEN RAISE EXCEPTION 'invalid_quorum'; END IF;
  INSERT INTO public.committee_settings(id, cadence, quorum, updated_by) VALUES (1, _cadence, _quorum, auth.uid())
  ON CONFLICT (id) DO UPDATE SET cadence = EXCLUDED.cadence, quorum = EXCLUDED.quorum, updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.settings_saved', 'cadence/quorum', _cadence || ' quorum=' || _quorum);
END $$;

-- 10. Sessions
CREATE FUNCTION public.committee_meeting_create(_title text, _meets_at timestamptz, _location text, _period text, _members uuid[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_title), '') = '' OR _meets_at IS NULL THEN RAISE EXCEPTION 'title_and_date_required'; END IF;
  IF coalesce(cardinality(_members), 0) > 100 THEN RAISE EXCEPTION 'too_many_members'; END IF;
  INSERT INTO public.committee_meetings(title, meets_at, location, period_label, created_by)
  VALUES (left(btrim(_title), 200), _meets_at, left(btrim(coalesce(_location, '')), 300), left(btrim(coalesce(_period, '')), 40), auth.uid())
  RETURNING id INTO _r;
  INSERT INTO public.committee_attendance(meeting_id, member_id, status)
  SELECT _r, m.id, 'invited' FROM public.committee_members m WHERE m.id = ANY(coalesce(_members, '{}')) AND m.active
  ON CONFLICT DO NOTHING;
  PERFORM public.committee_audit('committee.meeting_saved', _r::text, 'created');
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_attendance_mark(_meeting uuid, _member uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.committee_votes v JOIN public.committee_agenda_items a ON a.id = v.agenda_item_id
               WHERE a.meeting_id = _meeting AND v.member_id = _member) THEN RAISE EXCEPTION 'member_has_votes'; END IF;
    DELETE FROM public.committee_attendance WHERE meeting_id = _meeting AND member_id = _member;
  ELSE
    IF _status NOT IN ('invited','present','absent','apologised') THEN RAISE EXCEPTION 'invalid_status'; END IF;
    IF _status <> 'present' AND EXISTS (SELECT 1 FROM public.committee_votes v JOIN public.committee_agenda_items a ON a.id = v.agenda_item_id
               WHERE a.meeting_id = _meeting AND v.member_id = _member AND a.outcome IS NULL) THEN RAISE EXCEPTION 'member_has_votes'; END IF;
    INSERT INTO public.committee_attendance(meeting_id, member_id, status) VALUES (_meeting, _member, _status)
    ON CONFLICT (meeting_id, member_id) DO UPDATE SET status = EXCLUDED.status;
  END IF;
END $$;

-- Stage moves: draft (Agenda) <-> review -> held (Decide) -> finalized; held may return to review.
CREATE FUNCTION public.committee_meeting_advance(_id uuid, _to text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cur text;
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _cur FROM public.committee_meetings WHERE id = _id FOR UPDATE;
  IF _cur IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF NOT ((_cur = 'draft' AND _to = 'review') OR (_cur = 'review' AND _to IN ('draft','held'))
          OR (_cur = 'held' AND _to IN ('review','finalized'))) THEN
    RAISE EXCEPTION 'invalid_status_change';
  END IF;
  IF _to = 'review' AND _cur = 'draft' AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id) THEN
    RAISE EXCEPTION 'agenda_empty';
  END IF;
  IF _to = 'finalized' AND EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id AND outcome IS NULL) THEN
    RAISE EXCEPTION 'undecided_agenda_items';
  END IF;
  UPDATE public.committee_meetings SET status = _to, updated_at = now(),
    finalized_at = CASE WHEN _to = 'finalized' THEN now() END,
    finalized_by = CASE WHEN _to = 'finalized' THEN auth.uid() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_' || _to, _id::text, _cur || ' -> ' || _to);
END $$;

-- 11. Agenda
CREATE FUNCTION public.committee_agenda_reorder(_meeting uuid, _ids uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF coalesce(cardinality(_ids), 0) <> (SELECT count(*) FROM public.committee_agenda_items WHERE meeting_id = _meeting)
     OR EXISTS (SELECT 1 FROM unnest(_ids) x WHERE NOT EXISTS (SELECT 1 FROM public.committee_agenda_items a WHERE a.id = x AND a.meeting_id = _meeting))
     OR (SELECT count(DISTINCT x) FROM unnest(_ids) x) <> cardinality(_ids) THEN
    RAISE EXCEPTION 'invalid_order';
  END IF;
  UPDATE public.committee_agenda_items a SET sort = o.n - 1
  FROM unnest(_ids) WITH ORDINALITY AS o(id, n) WHERE a.id = o.id AND a.sort IS DISTINCT FROM o.n - 1;
END $$;

CREATE FUNCTION public.committee_item_propose(_id uuid, _proposal text, _quadrant text, _ring text, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _cur jsonb;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _a.meeting_id AND status = 'finalized') THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
  IF _a.outcome IS NOT NULL OR _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF length(coalesce(_note, '')) > 2000 THEN RAISE EXCEPTION 'note_too_long'; END IF;
  IF _proposal = 'add' THEN
    IF _a.item_id IS NOT NULL THEN RAISE EXCEPTION 'already_on_radar'; END IF;
    IF NOT public.committee_valid_quadrant(_quadrant) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
    IF public.ring_rank(_ring) IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _proposal IN ('move','remove') THEN
    SELECT data INTO _cur FROM public.radar_items WHERE id = _a.item_id;
    IF _cur IS NULL THEN RAISE EXCEPTION 'not_on_radar'; END IF;
    IF _proposal = 'move' AND (public.ring_rank(_ring) IS NULL OR _ring = _cur->>'ring') THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _proposal IS NOT NULL AND _proposal <> 'keep' THEN
    RAISE EXCEPTION 'invalid_proposal';
  END IF;
  UPDATE public.committee_agenda_items SET proposal = _proposal,
    proposal_quadrant = CASE WHEN _proposal = 'add' THEN _quadrant END,
    proposal_ring = CASE WHEN _proposal IN ('add','move') THEN _ring END,
    proposal_note = btrim(coalesce(_note, ''))
  WHERE id = _id;
  PERFORM public.committee_audit('committee.proposal_saved', _id::text, coalesce(_proposal, 'cleared'));
END $$;

CREATE FUNCTION public.committee_item_links_set(_id uuid, _links jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _e jsonb; _out jsonb := '[]'::jsonb;
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _id) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
             WHERE a.id = _id AND m.status = 'finalized') THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
  IF jsonb_typeof(coalesce(_links, 'null'::jsonb)) <> 'array' OR jsonb_array_length(_links) > 10 THEN RAISE EXCEPTION 'invalid_links'; END IF;
  FOR _e IN SELECT * FROM jsonb_array_elements(_links) LOOP
    IF jsonb_typeof(_e) <> 'object' OR length(btrim(coalesce(_e->>'title', ''))) NOT BETWEEN 1 AND 120
       OR length(coalesce(_e->>'url', '')) > 500
       OR coalesce(_e->>'url', '') !~ '^https://[^[:space:]"<>@/]+(/[^[:space:]"<>]*)?$' THEN
      RAISE EXCEPTION 'invalid_links';
    END IF;
    _out := _out || jsonb_build_array(jsonb_build_object('title', btrim(_e->>'title'), 'url', _e->>'url'));
  END LOOP;
  UPDATE public.committee_agenda_items SET attachments = _out WHERE id = _id;
  PERFORM public.committee_audit('committee.links_saved', _id::text, jsonb_array_length(_out)::text);
END $$;

CREATE FUNCTION public.committee_comment_add(_item uuid, _body text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid; _email text; _label text;
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _item) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF length(btrim(coalesce(_body, ''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'comment_length'; END IF;
  SELECT email INTO _email FROM auth.users WHERE id = auth.uid();
  SELECT full_name INTO _label FROM public.committee_members WHERE lower(email) = lower(_email) LIMIT 1;
  INSERT INTO public.committee_comments(agenda_item_id, author_id, author_label, body)
  VALUES (_item, auth.uid(), left(coalesce(_label, split_part(coalesce(_email, ''), '@', 1), ''), 120), btrim(_body))
  RETURNING id INTO _r;
  PERFORM public.committee_audit('committee.comment_added', _item::text, NULL);
  RETURN _r;
END $$;

-- 12. Votes and decisions (recorded during the session)
CREATE FUNCTION public.committee_vote_set(_item uuid, _member uuid, _vote text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _status text;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status <> 'held' THEN RAISE EXCEPTION 'meeting_not_in_session'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF _vote IS NULL THEN
    DELETE FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _member;
    RETURN;
  END IF;
  IF _vote NOT IN ('for','against','abstain') THEN RAISE EXCEPTION 'invalid_vote'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _member AND active AND role IN ('chair','member')) THEN
    RAISE EXCEPTION 'not_a_voting_member';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_attendance WHERE meeting_id = _a.meeting_id AND member_id = _member AND status = 'present') THEN
    RAISE EXCEPTION 'member_not_present';
  END IF;
  INSERT INTO public.committee_votes(agenda_item_id, member_id, vote, recorded_by) VALUES (_item, _member, _vote, auth.uid())
  ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET vote = EXCLUDED.vote, recorded_by = auth.uid(), recorded_at = now();
END $$;

CREATE FUNCTION public.committee_item_decide(_id uuid, _outcome text, _rationale text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _status text; _quorum int; _cur jsonb; _from text; _decision text; _tally text;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status <> 'held' THEN RAISE EXCEPTION 'meeting_not_in_session'; END IF;
  IF _outcome IS NULL THEN
    UPDATE public.committee_agenda_items SET outcome = NULL, decision = NULL, target_quadrant = NULL, from_ring = NULL,
      to_ring = NULL, decided_by = NULL, decided_at = NULL WHERE id = _id;
    PERFORM public.committee_audit('committee.decision_saved', _id::text, 'cleared');
    RETURN;
  END IF;
  IF _outcome NOT IN ('approved','rejected','deferred','changes_requested') THEN RAISE EXCEPTION 'invalid_decision'; END IF;
  IF length(btrim(coalesce(_rationale, ''))) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF length(_rationale) > 2000 THEN RAISE EXCEPTION 'rationale_too_long'; END IF;
  SELECT quorum INTO _quorum FROM public.committee_settings WHERE id = 1;
  IF coalesce(_quorum, 0) > 0 AND public.committee_present_voters(_a.meeting_id) < _quorum THEN RAISE EXCEPTION 'quorum_not_met'; END IF;
  IF _outcome = 'approved' THEN
    IF _a.proposal IS NULL THEN RAISE EXCEPTION 'proposal_required'; END IF;
    IF _a.proposal = 'add' THEN
      IF _a.item_id IS NOT NULL THEN RAISE EXCEPTION 'already_on_radar'; END IF;
      IF NOT public.committee_valid_quadrant(_a.proposal_quadrant) OR public.ring_rank(_a.proposal_ring) IS NULL THEN RAISE EXCEPTION 'invalid_proposal'; END IF;
    ELSIF _a.proposal IN ('move','remove') THEN
      SELECT data INTO _cur FROM public.radar_items WHERE id = _a.item_id;
      IF _cur IS NULL THEN RAISE EXCEPTION 'not_on_radar'; END IF;
      _from := _cur->>'ring';
      IF _a.proposal = 'move' AND _a.proposal_ring = _from THEN RAISE EXCEPTION 'ring_changed_since_decision'; END IF;
    END IF;
    _decision := CASE _a.proposal WHEN 'keep' THEN 'no_change' ELSE _a.proposal END;
  ELSIF _outcome = 'rejected' THEN
    _decision := 'no_change';
  ELSE
    _decision := 'defer';
  END IF;
  SELECT format('For %s · Against %s · Abstain %s', count(*) FILTER (WHERE vote = 'for'),
    count(*) FILTER (WHERE vote = 'against'), count(*) FILTER (WHERE vote = 'abstain'))
  INTO _tally FROM public.committee_votes WHERE agenda_item_id = _id;
  UPDATE public.committee_agenda_items SET outcome = _outcome, decision = _decision,
    target_quadrant = CASE WHEN _decision = 'add' THEN _a.proposal_quadrant END,
    from_ring = CASE WHEN _decision IN ('move','remove') THEN _from END,
    to_ring = CASE WHEN _decision IN ('add','move') THEN _a.proposal_ring END,
    rationale = btrim(_rationale), vote_note = left(_tally, 500),
    decided_by = auth.uid(), decided_at = now()
  WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_saved', _id::text, _outcome || ' (' || _decision || ')');
END $$;

-- 13. Follow-ups
CREATE FUNCTION public.committee_action_upsert(_id uuid, _meeting uuid, _item uuid, _description text, _owner_member uuid, _owner_name text, _due date, _status text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_description), '') = '' THEN RAISE EXCEPTION 'description_required'; END IF;
  IF coalesce(_status, 'open') NOT IN ('open','in_progress','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _item AND meeting_id = _meeting) THEN
    RAISE EXCEPTION 'invalid_agenda_item';
  END IF;
  IF _owner_member IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _owner_member) THEN
    RAISE EXCEPTION 'invalid_owner';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_actions(meeting_id, agenda_item_id, description, owner_member_id, owner_name, due_date, status)
    VALUES (_meeting, _item, left(btrim(_description), 500), _owner_member, left(btrim(coalesce(_owner_name, '')), 120), _due, coalesce(_status, 'open'))
    RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_actions SET agenda_item_id = _item, description = left(btrim(_description), 500), owner_member_id = _owner_member,
      owner_name = left(btrim(coalesce(_owner_name, '')), 120), due_date = _due, status = coalesce(_status, 'open')
    WHERE id = _id AND meeting_id = _meeting RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.action_saved', _r::text, coalesce(_status, 'open'));
  RETURN _r;
END $$;

CREATE OR REPLACE FUNCTION public.committee_action_set_status(_id uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _old text;
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL OR _status NOT IN ('open','in_progress','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT status INTO _old FROM public.committee_actions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _old = _status THEN RETURN; END IF;
  PERFORM set_config('app.committee_action_status', 'on', true);
  UPDATE public.committee_actions SET status = _status WHERE id = _id;
  PERFORM set_config('app.committee_action_status', 'off', true);
  PERFORM public.committee_audit('committee.action_status', _id::text, _old || ' -> ' || _status);
END $$;

-- 14. Legacy compatibility: the published app's decision save keeps outcome/proposal in step.
CREATE OR REPLACE FUNCTION public.committee_decision_save(_id uuid, _decision text, _quadrant text, _to_ring text, _rationale text, _vote_note text) RETURNS void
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
    decided_at = CASE WHEN _decision IS NULL THEN NULL ELSE now() END,
    outcome = CASE WHEN _decision IS NULL THEN NULL WHEN _decision = 'defer' THEN 'deferred' ELSE 'approved' END,
    proposal = CASE WHEN _decision IS NULL THEN proposal WHEN _decision = 'no_change' THEN 'keep' WHEN _decision = 'defer' THEN proposal ELSE _decision END,
    proposal_quadrant = CASE WHEN _decision = 'add' THEN left(_quadrant, 80) WHEN _decision IN ('move','remove','no_change') THEN NULL ELSE proposal_quadrant END,
    proposal_ring = CASE WHEN _decision IN ('add','move') THEN _to_ring WHEN _decision IN ('remove','no_change') THEN NULL ELSE proposal_ring END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_saved', _id::text, coalesce(_decision, 'cleared'));
END $$;
COMMENT ON FUNCTION public.committee_decision_save(uuid, text, text, text, text, text) IS
  'DEPRECATED: replaced by committee_item_propose + committee_item_decide; kept for the previously published app.';
COMMENT ON FUNCTION public.committee_meeting_set_status(uuid, text) IS
  'DEPRECATED: replaced by committee_meeting_advance; kept for the previously published app.';
COMMENT ON FUNCTION public.committee_member_save(uuid, text, text, text, boolean) IS
  'DEPRECATED: replaced by committee_member_upsert; kept for the previously published app.';
COMMENT ON FUNCTION public.committee_settings_save(text) IS
  'DEPRECATED: replaced by committee_settings_update; kept for the previously published app.';
COMMENT ON FUNCTION public.committee_attendance_set(uuid, uuid, text) IS
  'DEPRECATED: replaced by committee_attendance_mark; kept for the previously published app.';
COMMENT ON FUNCTION public.committee_action_save(uuid, uuid, text, uuid, text, date, text) IS
  'DEPRECATED: replaced by committee_action_upsert; kept for the previously published app.';

-- 15. New agenda items start with a proposal taken from their source (request or AI draft).
CREATE OR REPLACE FUNCTION public.committee_agenda_add(_meeting uuid, _kind text, _ref text, _entry integer, _title text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid; _title_t text; _item text; _snap jsonb; _row record; _e jsonb;
  _prop text; _pq text; _pr text; _cur text;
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
    IF _item IS NULL THEN _prop := 'add'; _pq := _row.payload->>'quadrant'; _pr := _row.payload->>'ring';
    ELSIF _row.kind = 'remove' THEN _prop := 'remove';
    ELSIF _row.payload->>'ring' IS NOT NULL THEN _prop := 'move'; _pr := _row.payload->>'ring'; END IF;
  ELSIF _kind = 'ai' THEN
    SELECT id, kind, period, content INTO _row FROM public.ai_suggestions WHERE id::text = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _e := CASE WHEN _row.kind = 'monthly_candidates' THEN _row.content->'candidates' ELSE _row.content->'reviews' END -> coalesce(_entry, -1);
    IF _e IS NULL THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := _e->>'name';
    IF _row.kind = 'monthly_ring_review' AND EXISTS (SELECT 1 FROM public.radar_items WHERE id = _e->>'ref') THEN _item := _e->>'ref'; END IF;
    _snap := jsonb_build_object('suggestionKind', _row.kind, 'period', _row.period, 'entry', _entry,
      'quadrant', _e->>'quadrant', 'ring', coalesce(_e->>'ring', _e->>'current'), 'suggestedRing', _e->>'suggested', 'reason', left(_e->>'reason', 500));
    IF _item IS NULL THEN _prop := 'add'; _pq := _e->>'quadrant'; _pr := _e->>'ring';
    ELSE _prop := 'move'; _pr := _e->>'suggested'; END IF;
  ELSIF _kind = 'new' THEN
    _title_t := btrim(coalesce(_title, '')); _snap := '{}'::jsonb;
  ELSE RAISE EXCEPTION 'invalid_source'; END IF;
  IF coalesce(btrim(_title_t), '') = '' THEN RAISE EXCEPTION 'title_required'; END IF;
  -- Keep only a valid prefill; anything incomplete is left for the Review stage.
  IF _prop = 'add' AND (NOT public.committee_valid_quadrant(_pq) OR public.ring_rank(_pr) IS NULL) THEN _prop := NULL; END IF;
  IF _prop IN ('move','remove') THEN
    SELECT data->>'ring' INTO _cur FROM public.radar_items WHERE id = _item;
    IF _cur IS NULL OR (_prop = 'move' AND (public.ring_rank(_pr) IS NULL OR _pr = _cur)) THEN _prop := NULL; END IF;
  END IF;
  INSERT INTO public.committee_agenda_items(meeting_id, sort, source_kind, source_ref, item_id, title, source_snapshot,
    proposal, proposal_quadrant, proposal_ring)
  VALUES (_meeting, coalesce((SELECT max(sort) + 1 FROM public.committee_agenda_items WHERE meeting_id = _meeting), 0),
    _kind, CASE WHEN _kind = 'new' THEN NULL ELSE _ref END, _item, left(btrim(_title_t), 160), _snap,
    _prop, CASE WHEN _prop = 'add' THEN left(_pq, 80) END, CASE WHEN _prop IN ('add','move') THEN _pr END) RETURNING id INTO _r;
  RETURN _r;
END $$;

-- 16. Reminders understand the Review stage (no new notice types).
CREATE OR REPLACE FUNCTION public.committee_reminder_run(_now timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cad text; _last timestamptz; _next timestamptz; _days numeric; _thr int; _sent int := 0;
  _ids uuid[]; _m record; _key text;
BEGIN
  IF NOT public.feature_enabled('governance_committee') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
  SELECT array_agg(DISTINCT x) INTO _ids FROM (
    SELECT unnest(public.active_admin_ids()) AS x
    UNION SELECT user_id FROM public.committee_managers WHERE public.is_not_suspended(user_id)) s;
  IF _ids IS NULL THEN RETURN jsonb_build_object('sent', 0); END IF;
  SELECT cadence INTO _cad FROM public.committee_settings WHERE id = 1;
  SELECT max(meets_at) INTO _last FROM public.committee_meetings WHERE status IN ('held','finalized');
  IF _last IS NOT NULL THEN
    _next := _last + CASE WHEN coalesce(_cad,'quarterly') = 'semiannual' THEN interval '6 months' ELSE interval '3 months' END;
    _days := extract(epoch FROM (_next - _now)) / 86400;
    _thr := CASE WHEN _days > 0 AND _days <= 3 THEN 3 WHEN _days > 0 AND _days <= 14 THEN 14 END;
    IF _thr IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE meets_at > _last AND status IN ('draft','review')) THEN
      _key := 'committee:suggested:' || to_char(_next AT TIME ZONE 'UTC', 'YYYY-MM-DD') || ':' || _thr;
      IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
        PERFORM public.notify_users(_ids, _key, 'committee', NULL,
          'Governance committee: next meeting suggested for ' || to_char(_next AT TIME ZONE 'UTC', 'DD Mon YYYY')
          || ' (' || _thr || ' days) and none is scheduled yet.', '');
        _sent := _sent + 1;
      END IF;
    END IF;
  END IF;
  FOR _m IN SELECT id, title, meets_at FROM public.committee_meetings m
    WHERE status IN ('draft','review') AND meets_at > _now AND meets_at <= _now + interval '3 days'
      AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items a WHERE a.meeting_id = m.id) LOOP
    _key := 'committee:empty_agenda:' || _m.id || ':3';
    IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
      PERFORM public.notify_users(_ids, _key, 'committee', NULL,
        'Governance committee: "' || left(_m.title, 120) || '" on ' || to_char(_m.meets_at AT TIME ZONE 'UTC', 'DD Mon YYYY')
        || ' has no agenda items yet.', '');
      _sent := _sent + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('sent', _sent);
END $$;
REVOKE ALL ON FUNCTION public.committee_reminder_run(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_reminder_run(timestamptz) TO service_role;

-- 17. Grants for the new client functions
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.committee_member_upsert(uuid, text, text, text, boolean, text)', 'public.committee_settings_update(text, integer)',
    'public.committee_meeting_create(text, timestamptz, text, text, uuid[])', 'public.committee_attendance_mark(uuid, uuid, text)',
    'public.committee_meeting_advance(uuid, text)', 'public.committee_agenda_reorder(uuid, uuid[])',
    'public.committee_item_propose(uuid, text, text, text, text)', 'public.committee_item_links_set(uuid, jsonb)',
    'public.committee_comment_add(uuid, text)', 'public.committee_vote_set(uuid, uuid, text)',
    'public.committee_item_decide(uuid, text, text)',
    'public.committee_action_upsert(uuid, uuid, uuid, text, uuid, text, date, text)',
    'public.committee_action_set_status(uuid, text)', 'public.committee_decision_save(uuid, text, text, text, text, text)',
    'public.committee_agenda_add(uuid, text, text, integer, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;