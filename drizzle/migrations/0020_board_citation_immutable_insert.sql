CREATE OR REPLACE FUNCTION public.board_create_citation(_decision uuid, _publication uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE d public.board_decisions; g public.board_agenda_items; m public.board_meetings; cid text := 'board-' || gen_random_uuid()::text;
BEGIN
IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
SELECT * INTO d FROM public.board_decisions WHERE id=_decision FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'decision_not_found'; END IF;
IF d.applied_at IS NULL THEN RAISE EXCEPTION 'not_applied'; END IF;
IF d.citation_id IS NOT NULL THEN RAISE EXCEPTION 'already_cited'; END IF;
SELECT * INTO g FROM public.board_agenda_items WHERE id=d.agenda_item_id;
SELECT * INTO m FROM public.board_meetings WHERE id=d.meeting_id;
INSERT INTO public.decision_citations(id,publication_id,item_id,kind,title,ring,previous_ring,rationale_en,rationale_ar,created_by,board_decision_id)
SELECT cid,p.id,pi.item_id,'board',coalesce(g.proposed_name,g.title_en),pi.ring,g.from_ring,
format('Approved by the Board of Directors, Q%s %s. %s',m.quarter,m.year,coalesce(nullif(d.rationale_en,''),g.rationale_en)),
format('معتمد من مجلس الإدارة، الربع %s %s. %s',m.quarter,m.year,coalesce(nullif(d.rationale_ar,''),g.rationale_ar)),auth.uid(),d.id
FROM public.radar_publications p JOIN public.radar_publication_items pi ON pi.publication_id=p.id
WHERE p.id=_publication AND p.status='published' AND p.published_at >= d.applied_at AND pi.item_id=d.applied_item_id;
IF NOT FOUND THEN RAISE EXCEPTION 'citation_mismatch'; END IF;
PERFORM public.board_attach_citation(d.id,cid); RETURN cid; END $$;