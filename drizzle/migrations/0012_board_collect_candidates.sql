
ALTER TABLE public.technology_requests ADD COLUMN IF NOT EXISTS board_required boolean;

CREATE OR REPLACE FUNCTION public.request_set_board_required(_request uuid, _required boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_active_admin(auth.uid()) OR public.has_role(auth.uid(),'editor')) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  UPDATE public.technology_requests SET board_required=_required, updated_at=now() WHERE id=_request;
  IF NOT FOUND THEN RAISE EXCEPTION 'request_not_found'; END IF;
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'technology_request.board_required', _request::text, 'required=' || _required);
END $$;
REVOKE ALL ON FUNCTION public.request_set_board_required(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_set_board_required(uuid, boolean) TO authenticated, service_role;

-- Proposes (never auto-adds to the agenda) candidates for a meeting. Returns the number of new proposals.
CREATE OR REPLACE FUNCTION public.board_collect_candidates(_meeting uuid) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE m public.board_meetings; since timestamptz; prev uuid; n int := 0; c record; added int;
BEGIN
  IF NOT (public.is_board_secretary(auth.uid()) OR auth.role() = 'service_role') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  m := public._board_open_meeting(_meeting);
  IF m.status NOT IN ('draft','agenda_ready') THEN RAISE EXCEPTION 'agenda_closed'; END IF;
  SELECT id, coalesce(meeting_date, created_at) INTO prev, since FROM public.board_meetings
    WHERE id <> _meeting AND status <> 'cancelled' AND (year, quarter, sequence) < (m.year, m.quarter, m.sequence)
    ORDER BY year DESC, quarter DESC, sequence DESC LIMIT 1;
  since := coalesce(since, now() - interval '90 days');

  FOR c IN
    -- 1. approved committee requests since the previous meeting, or flagged for the board
    SELECT r.kind AS kind, r.item_id, nullif(r.payload->>'name','') AS proposed_name, r.payload->>'quadrant' AS quadrant,
           nullif(r.payload->>'fromRing','') AS from_ring, nullif(r.payload->>'ring','') AS to_ring,
           coalesce(nullif(r.payload->>'name',''), r.item_id, 'Request') AS title, coalesce(r.payload->>'reason','') AS why,
           'request' AS source, r.id::text AS source_id
      FROM public.technology_requests r
     WHERE r.kind IN ('add','move','remove') AND ((r.stage='decided' AND r.status='approved' AND coalesce(r.decided_at, r.updated_at) >= since) OR (r.board_required AND r.stage <> 'decided'))
    UNION ALL
    -- 2. accepted monthly-review ring recommendations since the previous meeting
    SELECT 'move', rv->>'ref', NULL, i.data->>'quadrant', rv->>'current', rv->>'suggested', coalesce(rv->>'name', rv->>'ref'), coalesce(rv->>'reason',''),
           'ai_review', s.id::text
      FROM public.ai_suggestions s CROSS JOIN LATERAL jsonb_array_elements(coalesce(s.content->'reviews','[]'::jsonb)) rv
      LEFT JOIN public.radar_items i ON i.id = rv->>'ref'
     WHERE s.kind='monthly_ring_review' AND s.created_at >= since AND rv->>'action'='move'
       AND (s.item_status->>(rv->>'ref') = 'accepted' OR s.item_status->>(rv->>'name') = 'accepted')
       AND rv->>'suggested' IN ('adopt','trial','assess','hold')
    UNION ALL
    -- 3. assess/trial items with no ring change for more than two quarters
    SELECT 'move', i.id, NULL, i.data->>'quadrant', i.data->>'ring', NULL, i.data->>'name',
           'No ring change for more than two quarters.', 'review_cycle', i.id
      FROM public.radar_items i
     WHERE i.data->>'ring' IN ('assess','trial')
       AND coalesce((SELECT max(e.created_at) FROM public.radar_change_events e WHERE e.item_id=i.id AND (e.operation='insert' OR e.before->>'ring' IS DISTINCT FROM e.after->>'ring')), i.updated_at) < now() - interval '6 months'
    UNION ALL
    -- 4. hold items ready for removal
    SELECT 'remove', i.id, NULL, i.data->>'quadrant', 'hold', NULL, i.data->>'name',
           CASE WHEN s.plan_kind IS NOT NULL AND s.plan_kind <> 'none' AND s.sunset_date IS NOT NULL AND s.sunset_date <= current_date THEN 'Deprecation plan completed.'
                WHEN jsonb_array_length(coalesce(i.data->'teamsUsing','[]'::jsonb)) = 0 THEN 'No teams are using it.'
                ELSE 'Next review date is more than 180 days old.' END,
           'review_cycle', i.id
      FROM public.radar_items i LEFT JOIN public.technology_stewardship s ON s.item_id=i.id
     WHERE i.data->>'ring'='hold' AND (
           (s.plan_kind IS NOT NULL AND s.plan_kind <> 'none' AND s.sunset_date IS NOT NULL AND s.sunset_date <= current_date)
        OR jsonb_array_length(coalesce(i.data->'teamsUsing','[]'::jsonb)) = 0
        OR (i.data->>'nextReviewDate' ~ '^\d{4}-\d{2}-\d{2}' AND left(i.data->>'nextReviewDate',10)::date < current_date - 180))
    UNION ALL
    -- 5. deferred items and open actions from the previous meeting
    SELECT 'follow_up', g.item_id, g.proposed_name, g.quadrant, g.from_ring, g.to_ring, coalesce(nullif(g.title_en,''), g.proposed_name, g.item_id),
           'Deferred at the previous meeting.', 'carried_over', g.id::text
      FROM public.board_agenda_items g WHERE prev IS NOT NULL AND g.meeting_id=prev AND g.status='carried_over'
    UNION ALL
    SELECT 'follow_up', NULL, NULL, NULL, NULL, NULL, a.title_en, 'Open action from the previous meeting.', 'carried_over', 'action:' || a.id::text
      FROM public.board_actions a WHERE prev IS NOT NULL AND a.meeting_id=prev AND a.status IN ('open','in_progress','overdue')
  LOOP
    IF c.kind NOT IN ('add','move','remove','follow_up') THEN CONTINUE; END IF;
    INSERT INTO public.board_agenda_items(meeting_id, position, kind, item_id, proposed_name, quadrant, from_ring, to_ring, title_en, rationale_en, source, source_id, status, created_by)
    SELECT _meeting, (SELECT coalesce(max(position),0)+1 FROM public.board_agenda_items WHERE meeting_id=_meeting), c.kind, c.item_id, c.proposed_name, c.quadrant,
           CASE WHEN c.from_ring IN ('adopt','trial','assess','hold') THEN c.from_ring END, CASE WHEN c.to_ring IN ('adopt','trial','assess','hold') THEN c.to_ring END,
           left(coalesce(c.title,''),300), left(c.why,2000), c.source, c.source_id, 'proposed', auth.uid()
     WHERE NOT EXISTS (SELECT 1 FROM public.board_agenda_items x WHERE x.meeting_id=_meeting AND x.status <> 'withdrawn' AND x.kind=c.kind
                       AND coalesce(x.item_id, lower(x.proposed_name), x.source_id, '') = coalesce(c.item_id, lower(c.proposed_name), c.source_id, ''))
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS added = ROW_COUNT; n := n + added;
  END LOOP;
  PERFORM public._board_log(_meeting, 'collect_candidates', _meeting::text, jsonb_build_object('proposed', n));
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.board_collect_candidates(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_collect_candidates(uuid) TO authenticated, service_role;
