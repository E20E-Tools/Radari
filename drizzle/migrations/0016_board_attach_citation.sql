CREATE OR REPLACE FUNCTION public.board_attach_citation(_decision uuid, _citation text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE x public.board_decisions; g public.board_agenda_items;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  SELECT * INTO x FROM public.board_decisions WHERE id=_decision;
  IF NOT FOUND THEN RAISE EXCEPTION 'decision_not_found'; END IF;
  IF x.applied_at IS NULL THEN RAISE EXCEPTION 'not_applied'; END IF;
  IF x.citation_id IS NOT NULL THEN RAISE EXCEPTION 'already_cited'; END IF;
  SELECT * INTO g FROM public.board_agenda_items WHERE id=x.agenda_item_id;
  IF NOT EXISTS (SELECT 1 FROM public.decision_citations c WHERE c.id=_citation AND c.item_id=coalesce(g.item_id, g.proposed_name)) THEN RAISE EXCEPTION 'citation_mismatch'; END IF;
  UPDATE public.board_decisions SET citation_id=_citation WHERE id=_decision;
  PERFORM public._board_log(x.meeting_id, 'attach_citation', _decision::text, jsonb_build_object('citation', _citation));
END $$;
REVOKE ALL ON FUNCTION public.board_attach_citation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_attach_citation(uuid, text) TO authenticated, service_role;