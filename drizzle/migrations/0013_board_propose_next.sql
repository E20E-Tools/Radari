
-- Lets editors propose to the next open board meeting without reading board tables.
CREATE OR REPLACE FUNCTION public.board_propose_next(_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE mid uuid; y int; q int; rid uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_active_admin(auth.uid()) OR public.has_role(auth.uid(),'editor') OR public.is_board_member(auth.uid())) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF coalesce(_data->>'kind','') NOT IN ('add','move','remove','other') THEN RAISE EXCEPTION 'invalid_kind'; END IF;
  SELECT id, year, quarter INTO mid, y, q FROM public.board_meetings
   WHERE status IN ('draft','agenda_ready') AND locked_at IS NULL
   ORDER BY year, quarter, sequence LIMIT 1;
  IF mid IS NULL THEN RAISE EXCEPTION 'no_open_meeting'; END IF;
  IF EXISTS (SELECT 1 FROM public.board_agenda_items WHERE meeting_id=mid AND status <> 'withdrawn' AND kind=_data->>'kind'
             AND coalesce(item_id, lower(proposed_name), '') = coalesce(nullif(_data->>'item_id',''), lower(nullif(_data->>'proposed_name','')), '')) THEN
    RAISE EXCEPTION 'already_proposed';
  END IF;
  rid := public.board_propose_item(mid, _data);
  RETURN jsonb_build_object('id', rid, 'year', y, 'quarter', q);
END $$;
REVOKE ALL ON FUNCTION public.board_propose_next(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_propose_next(jsonb) TO authenticated, service_role;
