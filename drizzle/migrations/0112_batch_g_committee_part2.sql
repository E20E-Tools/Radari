-- Improvement batch G, part 2 (owner-approved): conflicts of interest with automatic requester recusal,
-- members linked to accounts with self e-voting and votes by circulation, a fuller decision register with a
-- public-safe "latest committee decision", and decision follow-up (unapplied approvals, overdue actions,
-- in-app reminders).
-- Additive: new columns, tables and functions; replaced bodies of committee_* functions (signatures kept).
-- No existing rows change: the existing meeting and its agenda items are untouched; sample members stay
-- unlinked (user_id NULL, enforced). In-app committee notices to members stay behind a separate hold
-- (committee_settings.notices_released, default false) until the owner releases the live-notification hold.

-- 1. Members linked to user accounts (sample members can never be linked).
ALTER TABLE public.committee_members ADD COLUMN user_id uuid;
COMMENT ON COLUMN public.committee_members.user_id IS
  'Linked user account (admin-set): the member votes and declares conflicts from this account. Never set on sample members.';
CREATE UNIQUE INDEX committee_members_user_uq ON public.committee_members (user_id) WHERE user_id IS NOT NULL;
ALTER TABLE public.committee_members ADD CONSTRAINT committee_members_sample_unlinked
  CHECK (NOT (is_sample AND user_id IS NOT NULL));

-- 2. Who recorded each vote: the member themself, or the secretary/manager on their behalf.
ALTER TABLE public.committee_votes ADD COLUMN cast_by text NOT NULL DEFAULT 'proxy' CHECK (cast_by IN ('proxy','self'));
COMMENT ON COLUMN public.committee_votes.cast_by IS
  'self = cast by the linked member from their own account; proxy = recorded by the secretary or a committee manager.';

-- 3. Separate hold for in-app committee notices to members (circulation and overdue follow-up reminders).
ALTER TABLE public.committee_settings ADD COLUMN notices_released boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.committee_settings.notices_released IS
  'Independent hold: committee notices to linked members are queued only when true. Released by an owner-approved change, never from the app.';

-- 4. Conflict-of-interest declarations per agenda item and member.
CREATE TABLE public.committee_recusals (
  agenda_item_id uuid NOT NULL REFERENCES public.committee_agenda_items(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.committee_members(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'declared' CHECK (kind IN ('declared','requester')),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500 AND (kind = 'requester' OR length(btrim(reason)) >= 3)),
  declared_by uuid,
  declared_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agenda_item_id, member_id)
);
COMMENT ON TABLE public.committee_recusals IS
  'Declared conflicts of interest (kind declared) and, once an item is decided, the automatic requester recusals frozen with it (kind requester).';
REVOKE ALL ON public.committee_recusals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.committee_recusals TO authenticated;
GRANT ALL ON public.committee_recusals TO service_role;
ALTER TABLE public.committee_recusals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Committee reads recusals" ON public.committee_recusals FOR SELECT TO authenticated
  USING (public.committee_access());
CREATE TRIGGER committee_recusals_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_recusals
  FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_recusals_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_recusals
  FOR EACH ROW EXECUTE FUNCTION public.committee_item_child_guard();

-- 5. Votes by circulation (outside a held meeting).
CREATE TABLE public.committee_circulations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agenda_item_id uuid NOT NULL REFERENCES public.committee_agenda_items(id) ON DELETE CASCADE,
  opened_by uuid,
  opened_at timestamptz NOT NULL DEFAULT now(),
  deadline timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','decided','cancelled')),
  closed_by uuid,
  closed_at timestamptz,
  CHECK (deadline > opened_at)
);
CREATE UNIQUE INDEX committee_circulations_open_uq ON public.committee_circulations (agenda_item_id) WHERE status = 'open';
REVOKE ALL ON public.committee_circulations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.committee_circulations TO authenticated;
GRANT ALL ON public.committee_circulations TO service_role;
ALTER TABLE public.committee_circulations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Committee reads circulations" ON public.committee_circulations FOR SELECT TO authenticated
  USING (public.committee_access());
CREATE TRIGGER committee_circulations_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_circulations
  FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_circulations_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_circulations
  FOR EACH ROW EXECUTE FUNCTION public.committee_item_child_guard();

-- 6. Helpers (internal).
-- The caller's own active, non-sample committee member row (NULL when the account is not linked).
CREATE FUNCTION public.committee_my_member() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM public.committee_members
  WHERE auth.uid() IS NOT NULL AND user_id = auth.uid() AND active AND NOT is_sample
$$;

-- Requester of the agenda item's source request is linked to this member.
CREATE FUNCTION public.committee_member_is_requester(_item uuid, _member uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.committee_agenda_items a
    JOIN public.technology_requests t ON t.id::text = a.source_ref
    JOIN public.committee_members m ON m.id = _member AND m.user_id IS NOT NULL AND m.user_id = t.user_id
    WHERE a.id = _item AND a.source_kind = 'request')
$$;

-- Part 1 placeholder replaced: declared conflicts, frozen recusals and the automatic requester recusal.
CREATE OR REPLACE FUNCTION public.committee_member_recused(_item uuid, _member uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.committee_recusals r WHERE r.agenda_item_id = _item AND r.member_id = _member)
    OR public.committee_member_is_requester(_item, _member)
$$;

-- In-app committee notice to linked members only: never sample members, inactive or suspended accounts,
-- or accounts on reserved *.invalid addresses; nothing is queued while the committee notice hold is on.
CREATE FUNCTION public.committee_notify(_uids uuid[], _key text, _en text, _ar text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _ids uuid[];
BEGIN
  IF NOT coalesce((SELECT notices_released FROM public.committee_settings WHERE id = 1), false) THEN RETURN 0; END IF;
  IF NOT public.feature_enabled('governance_committee') THEN RETURN 0; END IF;
  SELECT array_agg(DISTINCT m.user_id) INTO _ids
  FROM public.committee_members m JOIN auth.users u ON u.id = m.user_id
  WHERE m.user_id = ANY(_uids) AND m.active AND NOT m.is_sample AND public.is_not_suspended(m.user_id)
    AND btrim(coalesce(u.email, '')) <> '' AND lower(split_part(btrim(u.email), '@', 2)) !~ '(^|\.)invalid$';
  IF _ids IS NULL THEN RETURN 0; END IF;
  PERFORM public.notify_users(_ids, _key, 'committee', NULL, _en, _ar);
  UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('title_ar', left(_ar, 300)) WHERE event_key = _key;
  UPDATE public.notifications SET title_ar = left(_ar, 300) WHERE dedupe_key = _key AND user_id = ANY(_ids);
  RETURN cardinality(_ids);
END $$;

-- Circulation tally: votes cast by active, non-recused voting members against the quorum; "all voted" means
-- every linked, active, non-recused voting member has voted (unlinked members cannot vote by circulation).
CREATE FUNCTION public.committee_circulation_state(_item uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _c public.committee_circulations; _eligible int; _cast int; _linked int; _lv int; _req int;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _c FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open';
  IF NOT FOUND THEN RETURN NULL; END IF;
  _eligible := public.committee_voting_count(_item);
  SELECT count(*)::int INTO _cast FROM public.committee_votes v JOIN public.committee_members m ON m.id = v.member_id
  WHERE v.agenda_item_id = _item AND m.active AND m.role IN ('chair','member') AND NOT public.committee_member_recused(_item, m.id);
  SELECT count(*)::int, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.committee_votes v
      WHERE v.agenda_item_id = _item AND v.member_id = m.id))::int
    INTO _linked, _lv
  FROM public.committee_members m
  WHERE m.active AND m.role IN ('chair','member') AND m.user_id IS NOT NULL AND NOT m.is_sample
    AND NOT public.committee_member_recused(_item, m.id);
  _req := public.committee_quorum_required(_eligible);
  RETURN jsonb_build_object('id', _c.id, 'openedAt', _c.opened_at, 'deadline', _c.deadline,
    'eligible', _eligible, 'cast', _cast, 'required', _req, 'met', _eligible > 0 AND _cast >= _req,
    'linked', _linked, 'linkedVoted', _lv, 'allVoted', _linked > 0 AND _lv >= _linked,
    'deadlinePassed', now() >= _c.deadline);
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['public.committee_my_member()', 'public.committee_member_is_requester(uuid, uuid)',
    'public.committee_notify(uuid[], text, text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- 7. Conflicts of interest: the member themself (linked account), the committee secretary (linked) or a manager.
CREATE FUNCTION public.committee_recusal_can_manage(_member uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(auth.uid() IS NOT NULL AND public.feature_allowed('governance_committee', auth.uid())
    AND public.is_not_suspended(auth.uid())
    AND (public.committee_access()
      OR coalesce(public.committee_my_member() = _member, false)
      OR EXISTS (SELECT 1 FROM public.committee_members s WHERE s.id = public.committee_my_member() AND s.role = 'secretary')), false)
$$;
REVOKE ALL ON FUNCTION public.committee_recusal_can_manage(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_recusal_can_manage(uuid) TO service_role;

CREATE FUNCTION public.committee_recusal_declare(_item uuid, _member uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _r text := btrim(coalesce(_reason, ''));
BEGIN
  IF NOT public.committee_recusal_can_manage(_member) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _member AND active) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF length(_r) < 3 OR length(_r) > 500 THEN RAISE EXCEPTION 'recusal_reason_length'; END IF;
  -- The requester is already recused automatically; a declaration on top would hide that record.
  IF public.committee_member_is_requester(_item, _member) THEN RAISE EXCEPTION 'requester_recusal'; END IF;
  INSERT INTO public.committee_recusals(agenda_item_id, member_id, kind, reason, declared_by)
  VALUES (_item, _member, 'declared', _r, auth.uid())
  ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET kind = 'declared', reason = EXCLUDED.reason,
    declared_by = EXCLUDED.declared_by, declared_at = now();
  -- A recused member's vote no longer counts; remove it so the tally and the record agree.
  DELETE FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _member;
  PERFORM public.committee_audit('committee.recusal_declared', _item::text, 'member ' || _member::text || ': ' || left(_r, 300));
END $$;

CREATE FUNCTION public.committee_recusal_withdraw(_item uuid, _member uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items;
BEGIN
  IF NOT public.committee_recusal_can_manage(_member) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF public.committee_member_is_requester(_item, _member) THEN RAISE EXCEPTION 'requester_recusal'; END IF;
  DELETE FROM public.committee_recusals WHERE agenda_item_id = _item AND member_id = _member AND kind = 'declared';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  PERFORM public.committee_audit('committee.recusal_withdrawn', _item::text, 'member ' || _member::text);
END $$;

-- Recusals for listed items: declared and frozen rows, plus the live requester recusal for undecided items.
CREATE FUNCTION public.committee_item_recusals(_items uuid[])
RETURNS TABLE(agenda_item_id uuid, member_id uuid, kind text, reason text, declared_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT r.agenda_item_id, r.member_id, r.kind, r.reason, r.declared_at
    FROM public.committee_recusals r WHERE r.agenda_item_id = ANY(_items)
    UNION ALL
    SELECT a.id, m.id, 'requester'::text, ''::text, NULL::timestamptz
    FROM public.committee_agenda_items a
    JOIN public.technology_requests t ON a.source_kind = 'request' AND t.id::text = a.source_ref
    JOIN public.committee_members m ON m.user_id IS NOT NULL AND m.user_id = t.user_id
    WHERE a.id = ANY(_items) AND a.outcome IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.committee_recusals r2 WHERE r2.agenda_item_id = a.id AND r2.member_id = m.id);
END $$;

-- 8. Linking a member to a user account (administrators only; audited).
CREATE FUNCTION public.committee_member_link(_member uuid, _user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _m public.committee_members;
BEGIN
  PERFORM public.committee_require();
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _m FROM public.committee_members WHERE id = _member FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _user IS NOT NULL THEN
    IF _m.is_sample THEN RAISE EXCEPTION 'sample_cannot_link'; END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) OR NOT public.is_not_suspended(_user) THEN RAISE EXCEPTION 'invalid_user'; END IF;
    IF EXISTS (SELECT 1 FROM public.committee_members WHERE user_id = _user AND id <> _member) THEN RAISE EXCEPTION 'user_already_linked'; END IF;
  END IF;
  UPDATE public.committee_members SET user_id = _user, updated_at = now(), updated_by = auth.uid() WHERE id = _member;
  PERFORM public.committee_audit('committee.member_linked', _member::text,
    CASE WHEN _user IS NULL THEN 'unlinked' ELSE 'linked to ' || _user::text END);
END $$;

-- 9. Votes. Proxy votes (secretary/manager) during a held session cannot overwrite a member's own vote.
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
  IF EXISTS (SELECT 1 FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _member AND cast_by = 'self') THEN
    RAISE EXCEPTION 'self_vote_locked';
  END IF;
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
  INSERT INTO public.committee_votes(agenda_item_id, member_id, vote, recorded_by, cast_by) VALUES (_item, _member, _vote, auth.uid(), 'proxy')
  ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET vote = EXCLUDED.vote, recorded_by = auth.uid(), recorded_at = now(), cast_by = 'proxy';
END $$;

-- A linked member votes for themself: during a held session when marked present, or on an open circulation
-- before its deadline. Only their own vote; never when recused.
CREATE FUNCTION public.committee_vote_cast_self(_item uuid, _vote text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _status text; _me uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.feature_allowed('governance_committee', auth.uid()) OR NOT public.is_not_suspended(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  _me := public.committee_my_member();
  IF _me IS NULL THEN RAISE EXCEPTION 'not_linked_member'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _me AND role IN ('chair','member')) THEN
    RAISE EXCEPTION 'not_a_voting_member';
  END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status = 'held' THEN
    IF NOT EXISTS (SELECT 1 FROM public.committee_attendance WHERE meeting_id = _a.meeting_id AND member_id = _me AND status = 'present') THEN
      RAISE EXCEPTION 'member_not_present';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open' AND deadline > now()) THEN
    RAISE EXCEPTION 'voting_closed';
  END IF;
  IF public.committee_member_recused(_item, _me) THEN RAISE EXCEPTION 'member_recused'; END IF;
  IF _vote IS NULL THEN
    DELETE FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _me;
  ELSE
    IF _vote NOT IN ('for','against','abstain') THEN RAISE EXCEPTION 'invalid_vote'; END IF;
    INSERT INTO public.committee_votes(agenda_item_id, member_id, vote, recorded_by, cast_by) VALUES (_item, _me, _vote, auth.uid(), 'self')
    ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET vote = EXCLUDED.vote, recorded_by = auth.uid(), recorded_at = now(), cast_by = 'self';
  END IF;
  PERFORM public.committee_audit('committee.vote_self', _item::text, CASE WHEN _vote IS NULL THEN 'cleared' ELSE 'cast' END);
END $$;

-- 10. Circulation: open (1-14 days), cancel. Recording the outcome uses committee_item_record_decision.
CREATE FUNCTION public.committee_circulation_open(_item uuid, _days integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _status text; _id uuid; _deadline timestamptz; _uids uuid[]; _n int;
BEGIN
  PERFORM public.committee_require();
  IF _days IS NULL OR _days < 1 OR _days > 14 THEN RAISE EXCEPTION 'invalid_deadline'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF _a.proposal IS NULL THEN RAISE EXCEPTION 'proposal_required'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status NOT IN ('draft','review') THEN RAISE EXCEPTION 'circulation_meeting_stage'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open') THEN RAISE EXCEPTION 'circulation_open'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_votes WHERE agenda_item_id = _item) THEN RAISE EXCEPTION 'item_has_votes'; END IF;
  PERFORM public.committee_assert_ready();
  -- Item-level readiness: voting members left after recusals must reach quorum, and only linked members can
  -- vote by circulation, so at least one must be linked.
  _n := public.committee_voting_count(_item);
  IF _n = 0 OR _n < public.committee_quorum_required(_n) THEN RAISE EXCEPTION 'item_below_quorum'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members m WHERE m.active AND m.role IN ('chair','member')
      AND m.user_id IS NOT NULL AND NOT m.is_sample AND NOT public.committee_member_recused(_item, m.id)) THEN
    RAISE EXCEPTION 'no_linked_voters';
  END IF;
  _deadline := now() + make_interval(days => _days);
  INSERT INTO public.committee_circulations(agenda_item_id, opened_by, deadline) VALUES (_item, auth.uid(), _deadline) RETURNING id INTO _id;
  PERFORM public.committee_audit('committee.circulation_opened', _item::text, 'deadline ' || to_char(_deadline AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI'));
  SELECT array_agg(m.user_id) INTO _uids FROM public.committee_members m
  WHERE m.active AND m.role IN ('chair','member') AND m.user_id IS NOT NULL AND NOT m.is_sample
    AND NOT public.committee_member_recused(_item, m.id);
  PERFORM public.committee_notify(coalesce(_uids, '{}'), 'committee:circulation:' || _id || ':open',
    'Committee vote by circulation: "' || left(_a.title, 120) || '" — vote by ' || to_char(_deadline AT TIME ZONE 'Asia/Riyadh', 'DD Mon YYYY HH24:MI') || ' (Riyadh).',
    'تصويت اللجنة بالتمرير: «' || left(_a.title, 120) || '» — صوّت قبل ' || to_char(_deadline AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') || ' (توقيت الرياض).');
  RETURN _id;
END $$;

CREATE FUNCTION public.committee_circulation_cancel(_item uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _c public.committee_circulations; _n int;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _c FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  UPDATE public.committee_circulations SET status = 'cancelled', closed_by = auth.uid(), closed_at = now() WHERE id = _c.id;
  -- Votes cast on a cancelled circulation do not carry over to a later session.
  DELETE FROM public.committee_votes WHERE agenda_item_id = _item;
  GET DIAGNOSTICS _n = ROW_COUNT;
  PERFORM public.committee_audit('committee.circulation_cancelled', _item::text, _n || ' vote(s) discarded');
END $$;

-- 11. Decisions: held session (attendance quorum) or an open circulation (votes-cast quorum) after its
-- deadline or once every linked voting member has voted. Requester recusals are frozen with the decision.
CREATE OR REPLACE FUNCTION public.committee_item_record_decision(_id uuid, _outcome text, _rationale text, _override_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _status text; _q jsonb; _vr jsonb; _res text; _needs boolean;
  _cur jsonb; _from text; _decision text; _tally text; _ov text := btrim(coalesce(_override_reason, ''));
  _circ uuid;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status <> 'held' THEN
    SELECT id INTO _circ FROM public.committee_circulations WHERE agenda_item_id = _id AND status = 'open' FOR UPDATE;
    IF _circ IS NULL THEN RAISE EXCEPTION 'meeting_not_in_session'; END IF;
    IF _outcome IS NULL THEN RAISE EXCEPTION 'invalid_decision'; END IF;
  END IF;
  IF _outcome IS NULL THEN
    UPDATE public.committee_agenda_items SET outcome = NULL, decision = NULL, target_quadrant = NULL, from_ring = NULL,
      to_ring = NULL, decided_by = NULL, decided_at = NULL, vote_result = NULL, override_reason = NULL WHERE id = _id;
    DELETE FROM public.committee_recusals WHERE agenda_item_id = _id AND kind = 'requester';
    -- A cleared decision is no longer a circulation result (it can then only be decided in session).
    UPDATE public.committee_circulations SET status = 'cancelled', closed_by = auth.uid(), closed_at = now()
    WHERE agenda_item_id = _id AND status = 'decided';
    PERFORM public.committee_audit('committee.decision_saved', _id::text, 'cleared');
    RETURN jsonb_build_object('cleared', true);
  END IF;
  IF _outcome NOT IN ('approved','rejected','deferred','changes_requested') THEN RAISE EXCEPTION 'invalid_decision'; END IF;
  IF length(btrim(coalesce(_rationale, ''))) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF length(_rationale) > 2000 THEN RAISE EXCEPTION 'rationale_too_long'; END IF;
  IF _circ IS NULL THEN
    _q := public.committee_quorum_state(_a.meeting_id, _id);
    IF NOT (_q->>'met')::boolean THEN RAISE EXCEPTION 'quorum_not_met'; END IF;
  ELSE
    _q := public.committee_circulation_state(_id);
    IF NOT ((_q->>'deadlinePassed')::boolean OR (_q->>'allVoted')::boolean) THEN RAISE EXCEPTION 'circulation_still_open'; END IF;
    IF NOT (_q->>'met')::boolean THEN RAISE EXCEPTION 'quorum_not_met'; END IF;
  END IF;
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
  -- Freeze the automatic requester recusals so the record does not change if accounts are relinked later.
  INSERT INTO public.committee_recusals(agenda_item_id, member_id, kind, reason, declared_by)
  SELECT _id, m.id, 'requester', '', auth.uid() FROM public.committee_members m
  WHERE public.committee_member_is_requester(_id, m.id)
  ON CONFLICT (agenda_item_id, member_id) DO NOTHING;
  _tally := format('For %s · Against %s · Abstain %s', _vr->>'for', _vr->>'against', _vr->>'abstain')
    || CASE WHEN _circ IS NOT NULL THEN ' · by circulation' ELSE '' END;
  UPDATE public.committee_agenda_items SET outcome = _outcome, decision = _decision,
    target_quadrant = CASE WHEN _decision = 'add' THEN _a.proposal_quadrant END,
    from_ring = CASE WHEN _decision IN ('move','remove') THEN _from END,
    to_ring = CASE WHEN _decision IN ('add','move') THEN _a.proposal_ring END,
    rationale = btrim(_rationale), vote_note = left(_tally, 500), vote_result = _res,
    override_reason = CASE WHEN _needs THEN _ov END,
    decided_by = auth.uid(), decided_at = now()
  WHERE id = _id;
  IF _circ IS NOT NULL THEN
    UPDATE public.committee_circulations SET status = 'decided', closed_by = auth.uid(), closed_at = now() WHERE id = _circ;
    PERFORM public.committee_audit('committee.circulation_decided', _id::text, _outcome);
  END IF;
  PERFORM public.committee_audit('committee.decision_saved', _id::text,
    _outcome || ' (' || _decision || ') vote=' || _res || CASE WHEN _needs THEN ' override' ELSE '' END);
  IF _needs THEN PERFORM public.committee_audit('committee.decision_override', _id::text, left(_ov, 500)); END IF;
  RETURN jsonb_build_object('result', _res, 'override', _needs, 'quorum', _q, 'votes', _vr);
END $$;

-- 12. Session stages: a session cannot open while one of its items is out for a circulation vote.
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
  IF _to = 'held' THEN
    PERFORM public.committee_assert_ready();
    IF EXISTS (SELECT 1 FROM public.committee_circulations c JOIN public.committee_agenda_items a ON a.id = c.agenda_item_id
               WHERE a.meeting_id = _id AND c.status = 'open') THEN RAISE EXCEPTION 'circulation_open'; END IF;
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
  IF _status = 'held' THEN
    PERFORM public.committee_assert_ready();
    IF EXISTS (SELECT 1 FROM public.committee_circulations c JOIN public.committee_agenda_items a ON a.id = c.agenda_item_id
               WHERE a.meeting_id = _id AND c.status = 'open') THEN RAISE EXCEPTION 'circulation_open'; END IF;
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

-- 13. Apply: decisions taken by circulation can be applied while their meeting is still at the Agenda stage.
CREATE OR REPLACE FUNCTION public.committee_apply_decision(_id uuid, _expected_revision integer)
RETURNS bigint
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
  -- Decisions taken by circulation can be applied while their meeting is still at the Agenda stage.
  IF _m.status = 'draft' AND NOT EXISTS (SELECT 1 FROM public.committee_circulations
     WHERE agenda_item_id = _id AND status = 'decided') THEN RAISE EXCEPTION 'meeting_not_held'; END IF;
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

-- 14. Sample removal also keeps samples recorded in a finalized meeting's conflicts of interest.
CREATE OR REPLACE FUNCTION public.committee_sample_members_remove() RETURNS jsonb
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
       OR EXISTS (SELECT 1 FROM public.committee_recusals r JOIN public.committee_agenda_items a ON a.id = r.agenda_item_id
                    JOIN public.committee_meetings mt ON mt.id = a.meeting_id
                  WHERE r.member_id = _m.id AND (mt.status = 'finalized' OR a.outcome IS NOT NULL))
       OR EXISTS (SELECT 1 FROM public.committee_actions ac WHERE ac.owner_member_id = _m.id) THEN
      IF _m.active THEN
        UPDATE public.committee_members SET active = false, updated_at = now(), updated_by = auth.uid() WHERE id = _m.id;
        _off := _off + 1;
      END IF;
    ELSE
      DELETE FROM public.committee_votes WHERE member_id = _m.id;
      DELETE FROM public.committee_attendance WHERE member_id = _m.id;
      DELETE FROM public.committee_recusals WHERE member_id = _m.id;
      DELETE FROM public.committee_members WHERE id = _m.id;
      _del := _del + 1;
    END IF;
  END LOOP;
  PERFORM public.committee_audit('committee.sample_members_removed', 'committee_members',
    format('deleted=%s deactivated=%s', _del, _off));
  RETURN jsonb_build_object('deleted', _del, 'deactivated', _off);
END $$;

-- 15. My committee votes: for the signed-in linked member only (open items, own vote, conflicts, own follow-ups).
CREATE FUNCTION public.committee_my_ballot() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _m public.committee_members;
BEGIN
  IF auth.uid() IS NULL OR NOT public.feature_allowed('governance_committee', auth.uid()) OR NOT public.is_not_suspended(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _m FROM public.committee_members WHERE id = public.committee_my_member();
  IF NOT FOUND THEN RETURN jsonb_build_object('member', NULL, 'items', '[]'::jsonb, 'actions', '[]'::jsonb); END IF;
  RETURN jsonb_build_object(
    'member', jsonb_build_object('id', _m.id, 'fullName', _m.full_name, 'role', _m.role),
    'items', coalesce((SELECT jsonb_agg(x ORDER BY x->>'meetsAt', (x->>'sort')::int) FROM (
      SELECT jsonb_build_object('id', a.id, 'title', a.title, 'sort', a.sort, 'meetingId', mt.id, 'meetingTitle', mt.title,
        'meetsAt', mt.meets_at, 'meetingStatus', mt.status, 'proposal', a.proposal, 'proposalRing', a.proposal_ring,
        'proposalQuadrant', a.proposal_quadrant, 'proposalNote', left(a.proposal_note, 2000), 'currentRing', ri.data->>'ring',
        'mode', CASE WHEN mt.status = 'held' THEN 'session' WHEN c.id IS NOT NULL THEN 'circulation' ELSE 'upcoming' END,
        'deadline', c.deadline,
        'present', EXISTS (SELECT 1 FROM public.committee_attendance at WHERE at.meeting_id = mt.id AND at.member_id = _m.id AND at.status = 'present'),
        'myVote', v.vote, 'castBy', v.cast_by,
        'requester', public.committee_member_is_requester(a.id, _m.id),
        'declared', (SELECT r.reason FROM public.committee_recusals r WHERE r.agenda_item_id = a.id AND r.member_id = _m.id AND r.kind = 'declared')) AS x
      FROM public.committee_agenda_items a
      JOIN public.committee_meetings mt ON mt.id = a.meeting_id
      LEFT JOIN public.committee_circulations c ON c.agenda_item_id = a.id AND c.status = 'open' AND c.deadline > now()
      LEFT JOIN public.committee_votes v ON v.agenda_item_id = a.id AND v.member_id = _m.id
      LEFT JOIN public.radar_items ri ON ri.id = a.item_id
      WHERE a.outcome IS NULL AND (mt.status IN ('review','held') OR (mt.status = 'draft' AND c.id IS NOT NULL))) s),
      '[]'::jsonb),
    'actions', coalesce((SELECT jsonb_agg(jsonb_build_object('id', ac.id, 'description', ac.description, 'dueDate', ac.due_date,
        'status', ac.status, 'meetingTitle', mt.title) ORDER BY ac.due_date NULLS LAST)
      FROM public.committee_actions ac JOIN public.committee_meetings mt ON mt.id = ac.meeting_id
      WHERE ac.owner_member_id = _m.id AND ac.status <> 'done'), '[]'::jsonb));
END $$;

-- 16. Public-safe latest committee decision for a technology (any signed-in, active account):
-- outcome, decision date and ring change only — no votes, comments, rationale or names.
CREATE FUNCTION public.committee_public_decision(_item text)
RETURNS TABLE(outcome text, decision text, from_ring text, to_ring text, decided_on date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_not_suspended(auth.uid())
     OR NOT public.feature_allowed('governance_committee', auth.uid()) THEN RETURN; END IF;
  RETURN QUERY
    SELECT a.outcome, a.decision, a.from_ring, a.to_ring,
      (coalesce(a.decided_at, m.meets_at) AT TIME ZONE 'Asia/Riyadh')::date
    FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
    WHERE m.status = 'finalized' AND a.item_id = _item AND a.outcome IS NOT NULL
    ORDER BY coalesce(a.decided_at, m.meets_at) DESC LIMIT 1;
END $$;
COMMENT ON FUNCTION public.committee_latest_decision(text) IS
  'DEPRECATED: replaced by committee_public_decision (public-safe fields for any signed-in account).';

-- 17. Reminders: existing cadence/empty-agenda notices unchanged; adds (behind the committee notice hold)
-- circulation deadline reminders 1 day before and overdue follow-up reminders to linked owners.
CREATE OR REPLACE FUNCTION public.committee_reminder_run(_now timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cad text; _last timestamptz; _next timestamptz; _days numeric; _thr int; _sent int := 0;
  _ids uuid[]; _m record; _key text; _uids uuid[]; _today date := (_now AT TIME ZONE 'Asia/Riyadh')::date;
BEGIN
  IF NOT public.feature_enabled('governance_committee') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
  SELECT array_agg(DISTINCT x) INTO _ids FROM (
    SELECT unnest(public.active_admin_ids()) AS x
    UNION SELECT user_id FROM public.committee_managers WHERE public.is_not_suspended(user_id)) s;
  IF _ids IS NOT NULL THEN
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
  END IF;
  -- Linked members who have not voted yet, 1 day before a circulation closes (committee_notify applies the hold).
  FOR _m IN SELECT c.id, c.agenda_item_id, c.deadline, a.title FROM public.committee_circulations c
      JOIN public.committee_agenda_items a ON a.id = c.agenda_item_id
    WHERE c.status = 'open' AND c.deadline > _now AND c.deadline <= _now + interval '1 day' LOOP
    SELECT array_agg(mb.user_id) INTO _uids FROM public.committee_members mb
    WHERE mb.active AND mb.role IN ('chair','member') AND mb.user_id IS NOT NULL AND NOT mb.is_sample
      AND NOT public.committee_member_recused(_m.agenda_item_id, mb.id)
      AND NOT EXISTS (SELECT 1 FROM public.committee_votes v WHERE v.agenda_item_id = _m.agenda_item_id AND v.member_id = mb.id);
    IF _uids IS NOT NULL THEN
      _sent := _sent + public.committee_notify(_uids, 'committee:circulation:' || _m.id || ':due',
        'Committee vote by circulation closes soon: "' || left(_m.title, 120) || '" — vote by '
          || to_char(_m.deadline AT TIME ZONE 'Asia/Riyadh', 'DD Mon YYYY HH24:MI') || ' (Riyadh).',
        'يقترب موعد إغلاق تصويت اللجنة بالتمرير: «' || left(_m.title, 120) || '» — صوّت قبل '
          || to_char(_m.deadline AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') || ' (توقيت الرياض).');
    END IF;
  END LOOP;
  -- Overdue follow-ups, once per action and due date, to the linked owner only.
  FOR _m IN SELECT ac.id, ac.description, ac.due_date, mb.user_id FROM public.committee_actions ac
      JOIN public.committee_members mb ON mb.id = ac.owner_member_id
    WHERE ac.status <> 'done' AND ac.due_date < _today AND mb.user_id IS NOT NULL AND mb.active AND NOT mb.is_sample LOOP
    _sent := _sent + public.committee_notify(ARRAY[_m.user_id], 'committee:action:' || _m.id || ':overdue:' || _m.due_date,
      'Committee follow-up overdue: "' || left(_m.description, 120) || '" was due ' || to_char(_m.due_date, 'DD Mon YYYY') || '.',
      'متابعة متأخرة للجنة: «' || left(_m.description, 120) || '» كان موعدها ' || to_char(_m.due_date, 'YYYY-MM-DD') || '.');
  END LOOP;
  RETURN jsonb_build_object('sent', _sent);
END $$;
REVOKE ALL ON FUNCTION public.committee_reminder_run(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_reminder_run(timestamptz) TO service_role;

-- 18. Rules payload also says whether committee notices to members are released.
CREATE OR REPLACE FUNCTION public.committee_rules_get() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _s record; _n int;
BEGIN
  IF NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT cadence, quorum_mode, quorum, majority_rule, notices_released INTO _s FROM public.committee_settings WHERE id = 1;
  _n := public.committee_voting_count(NULL);
  RETURN jsonb_build_object('cadence', coalesce(_s.cadence, 'quarterly'), 'quorumMode', coalesce(_s.quorum_mode, 'auto'),
    'quorum', coalesce(_s.quorum, 0), 'majorityRule', coalesce(_s.majority_rule, 'simple'),
    'voting', _n, 'required', public.committee_quorum_required(_n),
    'ready', _n > 0 AND _n >= public.committee_quorum_required(_n),
    'samples', (SELECT count(*) FROM public.committee_members WHERE is_sample),
    'noticesReleased', coalesce(_s.notices_released, false));
END $$;

-- 19. Client grants for new functions.
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['public.committee_recusal_declare(uuid, uuid, text)', 'public.committee_recusal_withdraw(uuid, uuid)',
    'public.committee_item_recusals(uuid[])', 'public.committee_member_link(uuid, uuid)',
    'public.committee_vote_cast_self(uuid, text)', 'public.committee_circulation_open(uuid, integer)',
    'public.committee_circulation_cancel(uuid)', 'public.committee_circulation_state(uuid)',
    'public.committee_my_ballot()', 'public.committee_public_decision(text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;