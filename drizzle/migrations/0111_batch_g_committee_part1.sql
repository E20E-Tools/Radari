-- Improvement batch G, part 1 (owner-approved): one clear committee quorum, a majority rule tied to the
-- recorded votes, committee set-up guards, sample members and self-approval off.
-- Additive: new columns/functions and replaced bodies of committee_* functions (signatures kept).
-- Approved row changes only: committee quorum -> "auto" (new column default), governance_policy
-- allow_self_approval -> false, and six sample committee members (is_sample, *.invalid emails).
-- The existing meeting and its agenda items are not touched. Unchanged rules: committee_access /
-- committee_require, definer writes, committee_audit, draft -> review -> held -> finalized, finalized
-- rows locked, radar changes only via committee_apply_decision -> radar_mutate_item.

-- 1. Committee quorum mode and majority rule (governance_policy.quorum is a different, retired setting).
ALTER TABLE public.committee_settings
  ADD COLUMN quorum_mode text NOT NULL DEFAULT 'auto' CHECK (quorum_mode IN ('auto','fixed')),
  ADD COLUMN majority_rule text NOT NULL DEFAULT 'simple' CHECK (majority_rule IN ('simple','two_thirds','unanimous'));
COMMENT ON COLUMN public.committee_settings.quorum IS
  'Fixed committee quorum (voting members present), used only when quorum_mode = fixed (1..50).';
COMMENT ON COLUMN public.committee_settings.quorum_mode IS
  'auto = majority of active voting members (chair + member) not recused on the item: floor(n/2)+1; fixed = quorum.';
COMMENT ON COLUMN public.committee_settings.majority_rule IS
  'simple | two_thirds | unanimous over for+against (abstentions excluded); simple-majority tie -> chair casting vote, else not passed.';
COMMENT ON COLUMN public.governance_policy.quorum IS
  'DEPRECATED: request approvals count from the retired request committee review (one admin decides requests). Not the committee quorum (committee_settings.quorum_mode / quorum).';

-- 2. Members: non-voting secretary role, optional email, sample flag.
ALTER TABLE public.committee_members ADD COLUMN is_sample boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.committee_members.is_sample IS
  'Sample member for owner testing: never an email or notification recipient; removable via committee_sample_members_remove.';
ALTER TABLE public.committee_members DROP CONSTRAINT committee_members_role_check;
ALTER TABLE public.committee_members ADD CONSTRAINT committee_members_role_check
  CHECK (role IN ('chair','member','observer','secretary'));
ALTER TABLE public.committee_members DROP CONSTRAINT committee_members_email_check;
ALTER TABLE public.committee_members ADD CONSTRAINT committee_members_email_check
  CHECK (email = '' OR (length(email) <= 254 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
CREATE UNIQUE INDEX committee_members_email_set_uq ON public.committee_members (lower(email)) WHERE email <> '';
DROP INDEX public.committee_members_email_uq;

-- 3. Agenda items keep the vote result and any override reason recorded with the decision.
ALTER TABLE public.committee_agenda_items
  ADD COLUMN vote_result text CHECK (vote_result IN ('passed','not_passed','no_votes')),
  ADD COLUMN override_reason text CHECK (override_reason IS NULL OR length(btrim(override_reason)) BETWEEN 10 AND 2000);
COMMENT ON COLUMN public.committee_agenda_items.override_reason IS
  'Required (>= 10 chars) when the recorded outcome departs from the vote result (approved when not passed, rejected when passed).';

-- 4. Helpers (internal).
-- Part 2 replaces this body with conflict-of-interest declarations and requester auto-recusal.
CREATE FUNCTION public.committee_member_recused(_item uuid, _member uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT false AND _item IS NOT NULL AND _member IS NOT NULL
$$;

CREATE FUNCTION public.committee_voting_count(_item uuid DEFAULT NULL) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*)::int FROM public.committee_members m
  WHERE m.active AND m.role IN ('chair','member')
    AND (_item IS NULL OR NOT public.committee_member_recused(_item, m.id))
$$;

CREATE FUNCTION public.committee_quorum_required(_eligible integer) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN s.quorum_mode = 'fixed' AND s.quorum > 0 THEN s.quorum::int
              ELSE floor(greatest(coalesce(_eligible, 0), 0) / 2.0)::int + 1 END
  FROM (SELECT 1) x LEFT JOIN public.committee_settings s ON s.id = 1
$$;

CREATE FUNCTION public.committee_quorum_state(_meeting uuid, _item uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _eligible int := public.committee_voting_count(_item); _present int; _required int;
BEGIN
  SELECT count(*)::int INTO _present FROM public.committee_attendance a JOIN public.committee_members m ON m.id = a.member_id
  WHERE a.meeting_id = _meeting AND a.status = 'present' AND m.active AND m.role IN ('chair','member')
    AND (_item IS NULL OR NOT public.committee_member_recused(_item, m.id));
  _required := public.committee_quorum_required(_eligible);
  RETURN jsonb_build_object('required', _required, 'eligible', _eligible, 'present', _present,
    'met', _eligible > 0 AND _present >= _required);
END $$;

-- Vote result under the majority rule; abstentions and recused members are excluded.
CREATE FUNCTION public.committee_vote_result(_item uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _rule text; _for int; _against int; _abstain int; _cf int; _ca int; _cast text; _res text; _tie boolean := false;
BEGIN
  SELECT coalesce((SELECT majority_rule FROM public.committee_settings WHERE id = 1), 'simple') INTO _rule;
  SELECT count(*) FILTER (WHERE v.vote = 'for'), count(*) FILTER (WHERE v.vote = 'against'),
         count(*) FILTER (WHERE v.vote = 'abstain'),
         count(*) FILTER (WHERE v.vote = 'for' AND m.role = 'chair'), count(*) FILTER (WHERE v.vote = 'against' AND m.role = 'chair')
    INTO _for, _against, _abstain, _cf, _ca
  FROM public.committee_votes v JOIN public.committee_members m ON m.id = v.member_id
  WHERE v.agenda_item_id = _item AND NOT public.committee_member_recused(_item, v.member_id);
  IF _for + _against = 0 THEN _res := 'no_votes';
  ELSIF _rule = 'unanimous' THEN _res := CASE WHEN _against = 0 THEN 'passed' ELSE 'not_passed' END;
  ELSIF _rule = 'two_thirds' THEN _res := CASE WHEN _for * 3 >= (_for + _against) * 2 THEN 'passed' ELSE 'not_passed' END;
  ELSIF _for > _against THEN _res := 'passed';
  ELSIF _for < _against THEN _res := 'not_passed';
  ELSE
    _tie := true;
    _cast := CASE WHEN _cf > 0 AND _ca = 0 THEN 'for' WHEN _ca > 0 AND _cf = 0 THEN 'against' END;
    _res := CASE WHEN _cast = 'for' THEN 'passed' ELSE 'not_passed' END;
  END IF;
  RETURN jsonb_build_object('for', _for, 'against', _against, 'abstain', _abstain, 'rule', _rule,
    'result', _res, 'tie', _tie, 'chairCasting', _cast);
END $$;

-- Opening a session needs enough active voting members to reach quorum.
CREATE FUNCTION public.committee_assert_ready() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _n int := public.committee_voting_count(NULL);
BEGIN
  IF _n = 0 THEN RAISE EXCEPTION 'no_voting_members'; END IF;
  IF _n < public.committee_quorum_required(_n) THEN RAISE EXCEPTION 'voting_members_below_quorum'; END IF;
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['public.committee_member_recused(uuid, uuid)', 'public.committee_voting_count(uuid)',
    'public.committee_quorum_required(integer)', 'public.committee_quorum_state(uuid, uuid)',
    'public.committee_vote_result(uuid)', 'public.committee_assert_ready()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- 5. Rules: read (committee users) and save (audited).
CREATE FUNCTION public.committee_rules_get() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _s record; _n int;
BEGIN
  IF NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT cadence, quorum_mode, quorum, majority_rule INTO _s FROM public.committee_settings WHERE id = 1;
  _n := public.committee_voting_count(NULL);
  RETURN jsonb_build_object('cadence', coalesce(_s.cadence, 'quarterly'), 'quorumMode', coalesce(_s.quorum_mode, 'auto'),
    'quorum', coalesce(_s.quorum, 0), 'majorityRule', coalesce(_s.majority_rule, 'simple'),
    'voting', _n, 'required', public.committee_quorum_required(_n),
    'ready', _n > 0 AND _n >= public.committee_quorum_required(_n),
    'samples', (SELECT count(*) FROM public.committee_members WHERE is_sample));
END $$;

CREATE FUNCTION public.committee_rules_save(_cadence text, _quorum_mode text, _quorum integer, _majority_rule text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _cadence IS NULL OR _cadence NOT IN ('quarterly','semiannual') THEN RAISE EXCEPTION 'invalid_cadence'; END IF;
  IF _quorum_mode IS NULL OR _quorum_mode NOT IN ('auto','fixed') THEN RAISE EXCEPTION 'invalid_quorum'; END IF;
  IF _quorum_mode = 'fixed' AND (_quorum IS NULL OR _quorum < 1 OR _quorum > 50) THEN RAISE EXCEPTION 'invalid_quorum'; END IF;
  IF _majority_rule IS NULL OR _majority_rule NOT IN ('simple','two_thirds','unanimous') THEN RAISE EXCEPTION 'invalid_majority_rule'; END IF;
  INSERT INTO public.committee_settings(id, cadence, quorum_mode, quorum, majority_rule, updated_by)
  VALUES (1, _cadence, _quorum_mode, CASE WHEN _quorum_mode = 'fixed' THEN _quorum ELSE 0 END, _majority_rule, auth.uid())
  ON CONFLICT (id) DO UPDATE SET cadence = EXCLUDED.cadence, quorum_mode = EXCLUDED.quorum_mode,
    quorum = CASE WHEN EXCLUDED.quorum_mode = 'fixed' THEN EXCLUDED.quorum ELSE public.committee_settings.quorum END,
    majority_rule = EXCLUDED.majority_rule, updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.rules_saved', 'committee_settings',
    _cadence || ' quorum=' || CASE WHEN _quorum_mode = 'fixed' THEN _quorum::text ELSE 'auto' END || ' majority=' || _majority_rule);
END $$;

-- Legacy save keeps working: 0 = auto, otherwise a fixed quorum.
CREATE OR REPLACE FUNCTION public.committee_settings_update(_cadence text, _quorum integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF _quorum IS NULL OR _quorum < 0 OR _quorum > 50 THEN PERFORM public.committee_require(); RAISE EXCEPTION 'invalid_quorum'; END IF;
  PERFORM public.committee_rules_save(_cadence, CASE WHEN _quorum = 0 THEN 'auto' ELSE 'fixed' END, _quorum,
    coalesce((SELECT majority_rule FROM public.committee_settings WHERE id = 1), 'simple'));
END $$;

-- 6. Members: secretary role and optional email (sample flag is never set from the app).
CREATE OR REPLACE FUNCTION public.committee_member_upsert(_id uuid, _full_name text, _job_title text, _email text, _active boolean, _role text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid; _e text := btrim(coalesce(_email, ''));
BEGIN
  PERFORM public.committee_require();
  IF coalesce(_role, '') NOT IN ('chair','member','observer','secretary') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  IF _e <> '' AND (length(_e) > 254 OR _e !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF coalesce(btrim(_full_name), '') = '' OR length(btrim(_full_name)) > 120 THEN RAISE EXCEPTION 'name_required'; END IF;
  IF length(btrim(coalesce(_job_title, ''))) > 120 THEN RAISE EXCEPTION 'job_title_too_long'; END IF;
  IF _e <> '' AND EXISTS (SELECT 1 FROM public.committee_members WHERE lower(email) = lower(_e) AND id IS DISTINCT FROM _id) THEN RAISE EXCEPTION 'email_in_use'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_members(full_name, job_title, email, active, role, updated_by)
    VALUES (btrim(_full_name), btrim(coalesce(_job_title, '')), _e, coalesce(_active, true), _role, auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_members SET full_name = btrim(_full_name), job_title = btrim(coalesce(_job_title, '')),
      email = _e, active = coalesce(_active, true), role = _role, updated_at = now(), updated_by = auth.uid()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.member_saved', _r::text, _role);
  RETURN _r;
END $$;

-- Admin-only: deletes sample members never used in finalized minutes, decided items or follow-ups;
-- the rest are deactivated. Audited.
CREATE FUNCTION public.committee_sample_members_remove() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _m record; _del int := 0; _off int := 0;
BEGIN
  PERFORM public.committee_require();
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  FOR _m IN SELECT id, active FROM public.committee_members WHERE is_sample ORDER BY id FOR UPDATE LOOP
    IF EXISTS (SELECT 1 FROM public.committee_votes v JOIN public.committee_agenda_items a ON a.id = v.agenda_item_id
                 JOIN public.committee_meetings mt ON mt.id = a.meeting_id
               WHERE v.member_id = _m.id AND (mt.status = 'finalized' OR a.outcome IS NOT NULL))
       OR EXISTS (SELECT 1 FROM public.committee_attendance at JOIN public.committee_meetings mt ON mt.id = at.meeting_id
                  WHERE at.member_id = _m.id AND mt.status = 'finalized')
       OR EXISTS (SELECT 1 FROM public.committee_actions ac WHERE ac.owner_member_id = _m.id) THEN
      IF _m.active THEN
        UPDATE public.committee_members SET active = false, updated_at = now(), updated_by = auth.uid() WHERE id = _m.id;
        _off := _off + 1;
      END IF;
    ELSE
      DELETE FROM public.committee_votes WHERE member_id = _m.id;
      DELETE FROM public.committee_attendance WHERE member_id = _m.id;
      DELETE FROM public.committee_members WHERE id = _m.id;
      _del := _del + 1;
    END IF;
  END LOOP;
  PERFORM public.committee_audit('committee.sample_members_removed', 'committee_members',
    format('deleted=%s deactivated=%s', _del, _off));
  RETURN jsonb_build_object('deleted', _del, 'deactivated', _off);
END $$;

-- 7. Minutes email recipients: never sample members, blank or reserved *.invalid addresses.
CREATE FUNCTION public.committee_email_deliverable(_email text, _is_sample boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT NOT coalesce(_is_sample, true) AND btrim(coalesce(_email, '')) <> ''
    AND lower(split_part(btrim(_email), '@', 2)) !~ '(^|\.)invalid$'
$$;
REVOKE ALL ON FUNCTION public.committee_email_deliverable(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_email_deliverable(text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.committee_mom_send_begin(_meeting uuid)
RETURNS TABLE(member_id uuid, full_name text, email text, active boolean, attendance text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF (SELECT status FROM public.committee_meetings WHERE id = _meeting) <> 'finalized' THEN RAISE EXCEPTION 'meeting_not_finalized'; END IF;
  IF (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND target = _meeting::text
      AND created_at > now() - interval '1 hour') >= 3
     OR (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND user_id = auth.uid()
      AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;
  PERFORM public.committee_audit('committee.mom_send', _meeting::text, 'started');
  RETURN QUERY SELECT m.id, m.full_name, m.email, m.active, a.status FROM public.committee_attendance a
    JOIN public.committee_members m ON m.id = a.member_id
    WHERE a.meeting_id = _meeting AND public.committee_email_deliverable(m.email, m.is_sample);
END $$;

-- 8. Session stages: opening a session ("held") needs enough active voting members.
CREATE OR REPLACE FUNCTION public.committee_meeting_advance(_id uuid, _to text) RETURNS void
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
  IF _to = 'held' THEN PERFORM public.committee_assert_ready(); END IF;
  IF _to = 'finalized' AND EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id AND outcome IS NULL) THEN
    RAISE EXCEPTION 'undecided_agenda_items';
  END IF;
  UPDATE public.committee_meetings SET status = _to, updated_at = now(),
    finalized_at = CASE WHEN _to = 'finalized' THEN now() END,
    finalized_by = CASE WHEN _to = 'finalized' THEN auth.uid() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_' || _to, _id::text, _cur || ' -> ' || _to);
END $$;

CREATE OR REPLACE FUNCTION public.committee_meeting_set_status(_id uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cur text;
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _cur FROM public.committee_meetings WHERE id = _id FOR UPDATE;
  IF _cur IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF NOT ((_cur = 'draft' AND _status = 'held') OR (_cur = 'held' AND _status IN ('draft','finalized'))) THEN
    RAISE EXCEPTION 'invalid_status_change';
  END IF;
  IF _status = 'held' THEN PERFORM public.committee_assert_ready(); END IF;
  IF _status = 'finalized' AND EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id AND decision IS NULL) THEN
    RAISE EXCEPTION 'undecided_agenda_items';
  END IF;
  UPDATE public.committee_meetings SET status = _status, updated_at = now(),
    finalized_at = CASE WHEN _status = 'finalized' THEN now() END,
    finalized_by = CASE WHEN _status = 'finalized' THEN auth.uid() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_' || _status, _id::text, NULL);
END $$;

-- 9. Votes: recused members cannot vote (part 2 fills in recusals).
CREATE OR REPLACE FUNCTION public.committee_vote_set(_item uuid, _member uuid, _vote text) RETURNS void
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
  IF public.committee_member_recused(_item, _member) THEN RAISE EXCEPTION 'member_recused'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_attendance WHERE meeting_id = _a.meeting_id AND member_id = _member AND status = 'present') THEN
    RAISE EXCEPTION 'member_not_present';
  END IF;
  INSERT INTO public.committee_votes(agenda_item_id, member_id, vote, recorded_by) VALUES (_item, _member, _vote, auth.uid())
  ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET vote = EXCLUDED.vote, recorded_by = auth.uid(), recorded_at = now();
END $$;

-- 10. Decisions are tied to the vote result; departing from it needs an override reason (audited).
CREATE FUNCTION public.committee_item_record_decision(_id uuid, _outcome text, _rationale text, _override_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _status text; _q jsonb; _vr jsonb; _res text; _needs boolean;
  _cur jsonb; _from text; _decision text; _tally text; _ov text := btrim(coalesce(_override_reason, ''));
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status <> 'held' THEN RAISE EXCEPTION 'meeting_not_in_session'; END IF;
  IF _outcome IS NULL THEN
    UPDATE public.committee_agenda_items SET outcome = NULL, decision = NULL, target_quadrant = NULL, from_ring = NULL,
      to_ring = NULL, decided_by = NULL, decided_at = NULL, vote_result = NULL, override_reason = NULL WHERE id = _id;
    PERFORM public.committee_audit('committee.decision_saved', _id::text, 'cleared');
    RETURN jsonb_build_object('cleared', true);
  END IF;
  IF _outcome NOT IN ('approved','rejected','deferred','changes_requested') THEN RAISE EXCEPTION 'invalid_decision'; END IF;
  IF length(btrim(coalesce(_rationale, ''))) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF length(_rationale) > 2000 THEN RAISE EXCEPTION 'rationale_too_long'; END IF;
  _q := public.committee_quorum_state(_a.meeting_id, _id);
  IF NOT (_q->>'met')::boolean THEN RAISE EXCEPTION 'quorum_not_met'; END IF;
  _vr := public.committee_vote_result(_id);
  _res := _vr->>'result';
  _needs := (_outcome = 'approved' AND _res <> 'passed') OR (_outcome = 'rejected' AND _res = 'passed');
  IF _needs AND length(_ov) < 10 THEN RAISE EXCEPTION 'override_required'; END IF;
  IF length(_ov) > 2000 THEN RAISE EXCEPTION 'override_too_long'; END IF;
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
  _tally := format('For %s · Against %s · Abstain %s', _vr->>'for', _vr->>'against', _vr->>'abstain');
  UPDATE public.committee_agenda_items SET outcome = _outcome, decision = _decision,
    target_quadrant = CASE WHEN _decision = 'add' THEN _a.proposal_quadrant END,
    from_ring = CASE WHEN _decision IN ('move','remove') THEN _from END,
    to_ring = CASE WHEN _decision IN ('add','move') THEN _a.proposal_ring END,
    rationale = btrim(_rationale), vote_note = left(_tally, 500), vote_result = _res,
    override_reason = CASE WHEN _needs THEN _ov END,
    decided_by = auth.uid(), decided_at = now()
  WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_saved', _id::text,
    _outcome || ' (' || _decision || ') vote=' || _res || CASE WHEN _needs THEN ' override' ELSE '' END);
  IF _needs THEN PERFORM public.committee_audit('committee.decision_override', _id::text, left(_ov, 500)); END IF;
  RETURN jsonb_build_object('result', _res, 'override', _needs, 'quorum', _q, 'votes', _vr);
END $$;

CREATE OR REPLACE FUNCTION public.committee_item_decide(_id uuid, _outcome text, _rationale text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_item_record_decision(_id, _outcome, _rationale, NULL);
END $$;
COMMENT ON FUNCTION public.committee_item_decide(uuid, text, text) IS
  'Kept for compatibility: same rules as committee_item_record_decision without an override reason.';

-- The pre-rebuild decision form bypassed votes and quorum; it now points to the agenda-item decision.
CREATE OR REPLACE FUNCTION public.committee_decision_save(_id uuid, _decision text, _quadrant text, _to_ring text, _rationale text, _vote_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  RAISE EXCEPTION 'use_item_decision';
END $$;

-- 11. Client grants for new functions.
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['public.committee_rules_get()', 'public.committee_rules_save(text, text, integer, text)',
    'public.committee_sample_members_remove()', 'public.committee_item_record_decision(uuid, text, text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- 12. Approved row changes.
-- (a) committee quorum: the existing settings row takes quorum_mode = 'auto' from the column default above.
INSERT INTO public.committee_settings(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
-- (b) admins may no longer decide their own requests.
UPDATE public.governance_policy SET allow_self_approval = false WHERE id AND allow_self_approval;
INSERT INTO public.admin_activity(action, target, details, source, outcome) VALUES
  ('committee.rules_saved', 'committee_settings', 'batch G: committee quorum -> auto (majority of active voting members)', 'database', 'success'),
  ('governance.self_approval', 'governance_policy', 'batch G: allow_self_approval -> false', 'database', 'success');

-- (c) sample committee members (undeliverable *.invalid emails; never notified).
-- The committee feature-switch guard stays on: the insert runs as the service role inside this block
-- only, so it succeeds only while the governance committee feature is enabled.
DO $$
DECLARE _added int;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public.committee_members(full_name, job_title, email, role, active, is_sample) VALUES
    ('د. عبدالله القحطاني (تجريبي)', 'رئيس اللجنة / Chief Technology Officer', 'chair@committee-sample.invalid', 'chair', true, true),
    ('م. سارة العتيبي (تجريبي)', 'مديرة البنية التحتية / Head of Infrastructure', 'sara@committee-sample.invalid', 'member', true, true),
    ('م. خالد الشهري (تجريبي)', 'مهندس معماري للحلول / Solutions Architect', 'khalid@committee-sample.invalid', 'member', true, true),
    ('نورة الدوسري (تجريبي)', 'مديرة أمن المعلومات / Information Security Manager', 'noura@committee-sample.invalid', 'member', true, true),
    ('فيصل الغامدي (تجريبي)', 'مدير تطوير التطبيقات / Head of Application Development', 'faisal@committee-sample.invalid', 'member', true, true),
    ('ريم الحربي (تجريبي)', 'مقررة اللجنة / Committee Secretary', 'reem@committee-sample.invalid', 'secretary', true, true)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS _added = ROW_COUNT;
  PERFORM set_config('request.jwt.claims', '{}', true);
  INSERT INTO public.admin_activity(action, target, details, source, outcome) VALUES
    ('committee.sample_members_added', 'committee_members',
     format('batch G: %s sample members (is_sample, *.invalid emails)', _added), 'database', 'success');
END $$;
