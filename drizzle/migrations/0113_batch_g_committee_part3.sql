-- Batch G part 3 (owner-approved additive change): meeting preferences (pre-read pack lead time, minutes per
-- agenda item), the committee email hold, an editable bilingual minutes draft per meeting, the pre-read pack
-- for managers and linked members, pack notices behind the existing committee notice hold, and pack emails
-- behind the committee email hold. Existing meetings, agenda items, members and votes are not changed.

-- 1. Meeting preferences and the email hold (one settings row; defaults: 3 days, 10 minutes, email held).
ALTER TABLE public.committee_settings
  ADD COLUMN pack_days smallint NOT NULL DEFAULT 3,
  ADD COLUMN minutes_per_item smallint NOT NULL DEFAULT 10,
  ADD COLUMN email_released boolean NOT NULL DEFAULT false;
ALTER TABLE public.committee_settings
  ADD CONSTRAINT committee_settings_pack_days_check CHECK (pack_days BETWEEN 0 AND 30),
  ADD CONSTRAINT committee_settings_minutes_per_item_check CHECK (minutes_per_item BETWEEN 1 AND 120);
COMMENT ON COLUMN public.committee_settings.pack_days IS
  'Days before a meeting (in Review) that linked members get the pre-read pack notice; 0 = no notice.';
COMMENT ON COLUMN public.committee_settings.minutes_per_item IS
  'Default discussion time per agenda item in live meeting mode and calendar invites.';
COMMENT ON COLUMN public.committee_settings.email_released IS
  'Committee email (minutes and pre-read packs) is sent only after the owner releases the live-notification hold; never set from the app.';

-- 2. Editable bilingual minutes draft (one per meeting), locked with the meeting once finalized.
CREATE TABLE public.committee_minutes (
  meeting_id uuid PRIMARY KEY REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  body_en text NOT NULL DEFAULT '' CHECK (length(body_en) <= 20000),
  body_ar text NOT NULL DEFAULT '' CHECK (length(body_ar) <= 20000),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.committee_minutes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.committee_minutes TO authenticated;
GRANT ALL ON public.committee_minutes TO service_role;
ALTER TABLE public.committee_minutes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Committee reads minutes drafts" ON public.committee_minutes FOR SELECT TO authenticated
  USING (public.committee_access());
CREATE TRIGGER committee_minutes_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_minutes
  FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_minutes_finalized BEFORE INSERT OR DELETE OR UPDATE ON public.committee_minutes
  FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();

-- 3. Pre-read pack emails claimed once per meeting date (only after the email hold is released).
CREATE TABLE public.committee_pack_emails (
  meeting_id uuid NOT NULL REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  meets_on date NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  recipients integer NOT NULL DEFAULT 0,
  PRIMARY KEY (meeting_id, meets_on)
);
REVOKE ALL ON public.committee_pack_emails FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.committee_pack_emails TO authenticated;
GRANT ALL ON public.committee_pack_emails TO service_role;
ALTER TABLE public.committee_pack_emails ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Committee reads pack email claims" ON public.committee_pack_emails FOR SELECT TO authenticated
  USING (public.committee_access());

-- 4. Saves the meeting preferences (managers; audited).
CREATE FUNCTION public.committee_meeting_prefs_save(_pack_days integer, _minutes_per_item integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _pack_days IS NULL OR _pack_days < 0 OR _pack_days > 30 THEN RAISE EXCEPTION 'invalid_pack_days'; END IF;
  IF _minutes_per_item IS NULL OR _minutes_per_item < 1 OR _minutes_per_item > 120 THEN RAISE EXCEPTION 'invalid_minutes_per_item'; END IF;
  INSERT INTO public.committee_settings(id, pack_days, minutes_per_item, updated_by)
  VALUES (1, _pack_days, _minutes_per_item, auth.uid())
  ON CONFLICT (id) DO UPDATE SET pack_days = EXCLUDED.pack_days, minutes_per_item = EXCLUDED.minutes_per_item,
    updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.meeting_prefs_saved', 'committee_settings',
    'pack_days=' || _pack_days || ' minutes_per_item=' || _minutes_per_item);
END $$;

-- 5. Saves the bilingual minutes draft while the session is open (managers; audited; locked once finalized).
CREATE FUNCTION public.committee_minutes_save(_meeting uuid, _en text, _ar text) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _status text; _at timestamptz := now();
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _meeting FOR UPDATE;
  IF _status IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _status = 'finalized' THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
  IF _status <> 'held' THEN RAISE EXCEPTION 'minutes_session_only'; END IF;
  IF length(coalesce(_en, '')) > 20000 OR length(coalesce(_ar, '')) > 20000 THEN RAISE EXCEPTION 'minutes_too_long'; END IF;
  INSERT INTO public.committee_minutes(meeting_id, body_en, body_ar, updated_by, updated_at)
  VALUES (_meeting, coalesce(_en, ''), coalesce(_ar, ''), auth.uid(), _at)
  ON CONFLICT (meeting_id) DO UPDATE SET body_en = EXCLUDED.body_en, body_ar = EXCLUDED.body_ar,
    updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
  PERFORM public.committee_audit('committee.minutes_saved', _meeting::text,
    'en=' || length(coalesce(_en, '')) || ' ar=' || length(coalesce(_ar, '')));
  RETURN _at;
END $$;

-- 6. Pre-read pack: managers (any stage) and linked, active, unsuspended members (meetings past the Agenda
-- stage). Agenda, proposals, current ring, latest approved assessment, links and earlier finalized decisions
-- on the same technology. No votes, attendance, comments or member details.
CREATE FUNCTION public.committee_meeting_pack(_meeting uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _m public.committee_meetings; _mgr boolean := public.committee_access(); _mpi int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT _mgr AND NOT (public.feature_allowed('governance_committee', auth.uid()) AND public.is_not_suspended(auth.uid())
                       AND public.committee_my_member() IS NOT NULL) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _m FROM public.committee_meetings WHERE id = _meeting;
  IF NOT FOUND OR (NOT _mgr AND _m.status = 'draft') THEN
    IF _mgr THEN RAISE EXCEPTION 'not_found'; END IF;
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT minutes_per_item INTO _mpi FROM public.committee_settings WHERE id = 1;
  RETURN jsonb_build_object(
    'meeting', jsonb_build_object('id', _m.id, 'title', _m.title, 'meetsAt', _m.meets_at, 'location', _m.location,
      'periodLabel', _m.period_label, 'status', _m.status),
    'manager', _mgr,
    'minutesPerItem', coalesce(_mpi, 10),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'sort', a.sort, 'title', a.title, 'sourceKind', a.source_kind,
        'requestId', CASE WHEN a.source_kind = 'request' THEN a.source_ref END,
        'itemId', a.item_id, 'proposal', a.proposal, 'proposalQuadrant', a.proposal_quadrant,
        'proposalRing', a.proposal_ring, 'proposalNote', left(a.proposal_note, 2000),
        'links', coalesce(a.attachments, '[]'::jsonb),
        'currentRing', ri.data->>'ring', 'currentQuadrant', ri.data->>'quadrant',
        'assessment', (SELECT jsonb_build_object('score', t.weighted_score, 'summary', left(coalesce(t.rationale, ''), 1500),
            'updatedAt', t.updated_at)
          FROM public.tech_assessments t WHERE a.item_id IS NOT NULL AND t.item_id = a.item_id AND t.status = 'approved'
          ORDER BY t.updated_at DESC LIMIT 1),
        'previous', coalesce((SELECT jsonb_agg(p.x ORDER BY p.at DESC) FROM (
            SELECT coalesce(pa.decided_at, pm.meets_at) AS at, jsonb_build_object('meetingTitle', pm.title,
              'decidedOn', (coalesce(pa.decided_at, pm.meets_at) AT TIME ZONE 'Asia/Riyadh')::date,
              'outcome', pa.outcome, 'decision', pa.decision, 'fromRing', pa.from_ring, 'toRing', pa.to_ring,
              'rationale', left(pa.rationale, 600)) AS x
            FROM public.committee_agenda_items pa JOIN public.committee_meetings pm ON pm.id = pa.meeting_id
            WHERE a.item_id IS NOT NULL AND pa.item_id = a.item_id AND pa.id <> a.id AND pm.status = 'finalized'
              AND pa.outcome IS NOT NULL
            ORDER BY coalesce(pa.decided_at, pm.meets_at) DESC LIMIT 5) p), '[]'::jsonb)
      ) ORDER BY a.sort, a.created_at)
      FROM public.committee_agenda_items a LEFT JOIN public.radar_items ri ON ri.id = a.item_id
      WHERE a.meeting_id = _m.id), '[]'::jsonb));
END $$;

-- 7. Rules payload adds the meeting preferences and whether committee email is released.
CREATE OR REPLACE FUNCTION public.committee_rules_get() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _s record; _n int;
BEGIN
  IF NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT cadence, quorum_mode, quorum, majority_rule, notices_released, pack_days, minutes_per_item, email_released
    INTO _s FROM public.committee_settings WHERE id = 1;
  _n := public.committee_voting_count(NULL);
  RETURN jsonb_build_object('cadence', coalesce(_s.cadence, 'quarterly'), 'quorumMode', coalesce(_s.quorum_mode, 'auto'),
    'quorum', coalesce(_s.quorum, 0), 'majorityRule', coalesce(_s.majority_rule, 'simple'),
    'voting', _n, 'required', public.committee_quorum_required(_n),
    'ready', _n > 0 AND _n >= public.committee_quorum_required(_n),
    'samples', (SELECT count(*) FROM public.committee_members WHERE is_sample),
    'noticesReleased', coalesce(_s.notices_released, false),
    'packDays', coalesce(_s.pack_days, 3), 'minutesPerItem', coalesce(_s.minutes_per_item, 10),
    'emailReleased', coalesce(_s.email_released, false));
END $$;

-- 8. Minutes email stays held until the owner releases committee email; samples and *.invalid never receive it.
CREATE OR REPLACE FUNCTION public.committee_mom_send_begin(_meeting uuid)
RETURNS TABLE(member_id uuid, full_name text, email text, active boolean, attendance text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF (SELECT status FROM public.committee_meetings WHERE id = _meeting) <> 'finalized' THEN RAISE EXCEPTION 'meeting_not_finalized'; END IF;
  IF NOT coalesce((SELECT s.email_released FROM public.committee_settings s WHERE s.id = 1), false) THEN
    RAISE EXCEPTION 'email_held';
  END IF;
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

-- 9. Pack email claim for the reminder job: nothing while the email hold is on; otherwise each meeting in the
-- pack window once per meeting date, to active members with deliverable, non-sample addresses.
CREATE FUNCTION public.committee_pack_email_claim(_now timestamptz DEFAULT now())
RETURNS TABLE(meeting_id uuid, title text, meets_at timestamptz, location text, emails text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _pd int; _m record; _to text[];
BEGIN
  IF NOT public.feature_enabled('governance_committee') THEN RETURN; END IF;
  IF NOT coalesce((SELECT s.email_released FROM public.committee_settings s WHERE s.id = 1), false) THEN RETURN; END IF;
  SELECT s.pack_days INTO _pd FROM public.committee_settings s WHERE s.id = 1;
  IF coalesce(_pd, 3) <= 0 THEN RETURN; END IF;
  FOR _m IN SELECT mt.id, mt.title, mt.meets_at, mt.location FROM public.committee_meetings mt
    WHERE mt.status = 'review' AND mt.meets_at > _now AND mt.meets_at <= _now + make_interval(days => coalesce(_pd, 3)) LOOP
    SELECT array_agg(DISTINCT lower(btrim(mb.email))) INTO _to FROM public.committee_members mb
      WHERE mb.active AND public.committee_email_deliverable(mb.email, mb.is_sample);
    IF _to IS NULL THEN CONTINUE; END IF;
    INSERT INTO public.committee_pack_emails(meeting_id, meets_on, recipients)
    VALUES (_m.id, (_m.meets_at AT TIME ZONE 'Asia/Riyadh')::date, cardinality(_to))
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    meeting_id := _m.id; title := _m.title; meets_at := _m.meets_at; location := _m.location; emails := _to;
    RETURN NEXT;
  END LOOP;
END $$;

-- 10. Reminders: part 2 behaviour unchanged, plus the pre-read pack notice N days before a meeting in Review
-- to linked members (committee_notify applies the notice hold: nothing is queued while it is on).
CREATE OR REPLACE FUNCTION public.committee_reminder_run(_now timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cad text; _last timestamptz; _next timestamptz; _days numeric; _thr int; _sent int := 0;
  _ids uuid[]; _m record; _key text; _uids uuid[]; _today date := (_now AT TIME ZONE 'Asia/Riyadh')::date; _pd int;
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
  -- Pre-read pack, once per meeting date, N days before a meeting in Review, to linked active members.
  SELECT pack_days INTO _pd FROM public.committee_settings WHERE id = 1;
  IF coalesce(_pd, 3) > 0 THEN
    FOR _m IN SELECT id, title, meets_at FROM public.committee_meetings
      WHERE status = 'review' AND meets_at > _now AND meets_at <= _now + make_interval(days => coalesce(_pd, 3)) LOOP
      SELECT array_agg(mb.user_id) INTO _uids FROM public.committee_members mb
        WHERE mb.active AND mb.user_id IS NOT NULL AND NOT mb.is_sample;
      IF _uids IS NOT NULL THEN
        _sent := _sent + public.committee_notify(_uids,
          'committee:pack:' || _m.id || ':' || to_char(_m.meets_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'),
          'Pre-read pack ready: "' || left(_m.title, 120) || '" on '
            || to_char(_m.meets_at AT TIME ZONE 'Asia/Riyadh', 'DD Mon YYYY HH24:MI') || ' (Riyadh).',
          'حزمة القراءة المسبقة جاهزة: «' || left(_m.title, 120) || '» بتاريخ '
            || to_char(_m.meets_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') || ' (توقيت الرياض).');
      END IF;
    END LOOP;
  END IF;
  RETURN jsonb_build_object('sent', _sent);
END $$;

-- 11. Grants: member/manager-facing functions to authenticated (never anon); job functions service-only.
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['public.committee_meeting_prefs_save(integer, integer)',
    'public.committee_minutes_save(uuid, text, text)', 'public.committee_meeting_pack(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.committee_pack_email_claim(timestamptz)', 'public.committee_reminder_run(timestamptz)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
