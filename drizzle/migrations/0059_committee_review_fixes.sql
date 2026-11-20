-- Committee fixes: real AI ring-review kind, feature-gated agenda sources, finalized-only MoM email.
CREATE OR REPLACE FUNCTION public.committee_agenda_sources() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  RETURN jsonb_build_object(
    'requestsEnabled', public.feature_allowed('requests', auth.uid()),
    'aiEnabled', public.feature_allowed('ai_monthly_review', auth.uid()),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.data->>'name', 'ring', i.data->>'ring',
       'quadrant', i.data->>'quadrant', 'revision', i.revision) ORDER BY lower(i.data->>'name')) FROM public.radar_items i), '[]'),
    'requests', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'title', coalesce(r.payload->>'name', r.kind), 'kind', r.kind,
       'status', r.status, 'itemId', r.item_id, 'ring', r.payload->>'ring', 'quadrant', r.payload->>'quadrant') ORDER BY r.created_at DESC)
       FROM public.technology_requests r WHERE public.feature_allowed('requests', auth.uid()) AND (r.status IN ('pending','needs_info') OR (r.status = 'approved' AND r.published_at IS NULL))), '[]'),
    'ai', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'period', s.period,
       'entries', CASE WHEN s.kind = 'monthly_candidates' THEN coalesce(s.content->'candidates', '[]') ELSE
         coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(coalesce(s.content->'reviews', '[]')) e WHERE e->>'action' = 'move'), '[]') END))
       FROM (SELECT DISTINCT ON (kind) * FROM public.ai_suggestions WHERE public.feature_allowed('ai_monthly_review', auth.uid()) AND lang = 'en' AND kind IN ('monthly_candidates','monthly_ring_review')
             ORDER BY kind, created_at DESC) s), '[]'));
END $$;

CREATE OR REPLACE FUNCTION public.committee_agenda_add(_meeting uuid, _kind text, _ref text, _entry integer, _title text) RETURNS uuid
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
    IF _row.kind = 'monthly_ring_review' AND EXISTS (SELECT 1 FROM public.radar_items WHERE id = _e->>'ref') THEN _item := _e->>'ref'; END IF;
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

CREATE OR REPLACE FUNCTION public.committee_mom_send_begin(_meeting uuid) RETURNS TABLE(member_id uuid, full_name text, email text, active boolean, attendance text)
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
    JOIN public.committee_members m ON m.id = a.member_id WHERE a.meeting_id = _meeting;
END $$;
