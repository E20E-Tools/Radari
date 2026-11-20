ALTER TABLE public.board_decisions ADD COLUMN applied_item_id text;
ALTER TABLE public.decision_citations ADD COLUMN board_decision_id uuid REFERENCES public.board_decisions(id);
CREATE UNIQUE INDEX decision_citations_one_board_decision ON public.decision_citations(board_decision_id) WHERE board_decision_id IS NOT NULL;
CREATE OR REPLACE FUNCTION public.is_board_member(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
SELECT _uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.board_members WHERE user_id=_uid AND active AND term_start <= current_date AND (term_end IS NULL OR term_end >= current_date)) $$;
CREATE OR REPLACE FUNCTION public.is_board_secretary(_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
SELECT _uid IS NOT NULL AND public.is_active_admin(_uid) AND (EXISTS (SELECT 1 FROM public.board_members WHERE user_id=_uid AND active AND board_role='secretary' AND term_start <= current_date AND (term_end IS NULL OR term_end >= current_date)) OR (NOT EXISTS (SELECT 1 FROM public.board_members WHERE active AND board_role='secretary' AND user_id IS NOT NULL AND term_start <= current_date AND (term_end IS NULL OR term_end >= current_date)) AND NOT EXISTS (SELECT 1 FROM public.board_members WHERE user_id=_uid AND board_role='secretary'))) $$;
DO $$ DECLARE s text; BEGIN
s := pg_get_functiondef('public.board_minutes_approve(uuid)'::regprocedure);
s := replace(s, 'user_id=uid AND active AND board_role=''chair''', 'user_id=uid AND active AND board_role=''chair'' AND term_start <= current_date AND (term_end IS NULL OR term_end >= current_date)'); EXECUTE s;
s := pg_get_functiondef('public.board_direction_upsert(uuid,uuid,jsonb)'::regprocedure);
s := replace(s, 'IF _id IS NULL THEN m := public._board_open_meeting(_meeting); END IF;', 'm := public._board_open_meeting(_meeting);');
s := replace(s, 'RETURNING id INTO rid;', 'WHERE t.meeting_id = _meeting RETURNING id INTO rid; IF rid IS NULL THEN RAISE EXCEPTION ''direction_meeting_mismatch''; END IF;'); EXECUTE s;
s := pg_get_functiondef('public.board_quarterly_tick(date)'::regprocedure);
s := replace(s, '-- 1. In the last month', 'PERFORM pg_advisory_xact_lock(73190428001); -- 1. In the last month');
s := replace(s, 'WHERE active AND user_id IS NOT NULL', 'WHERE active AND term_start <= _today AND (term_end IS NULL OR term_end >= _today) AND user_id IS NOT NULL'); EXECUTE s;
END $$;
CREATE OR REPLACE FUNCTION public.board_block_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path TO public, pg_temp AS $$
BEGIN
IF TG_TABLE_NAME='board_decisions' AND TG_OP='UPDATE' AND OLD.applied_at IS NULL AND NEW.applied_at IS NOT NULL AND NEW.applied_item_id IS NOT NULL AND NEW.change_event_id IS NOT NULL AND NEW.citation_id IS NULL AND (to_jsonb(NEW)-array['applied_at','applied_by','change_event_id','applied_item_id'])=(to_jsonb(OLD)-array['applied_at','applied_by','change_event_id','applied_item_id']) THEN RETURN NEW; END IF;
IF TG_TABLE_NAME='board_decisions' AND TG_OP='UPDATE' AND OLD.applied_at IS NOT NULL AND OLD.citation_id IS NULL AND NEW.citation_id IS NOT NULL AND (to_jsonb(NEW)-'citation_id')=(to_jsonb(OLD)-'citation_id') THEN RETURN NEW; END IF;
RAISE EXCEPTION 'append_only'; END $$;
CREATE OR REPLACE FUNCTION public.board_mark_applied(_decision uuid, _change_event text, _citation text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN RAISE EXCEPTION 'use_atomic_board_apply' USING ERRCODE='42501'; END $$;
CREATE OR REPLACE FUNCTION public.board_apply_decision(_decision uuid, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE d public.board_decisions; g public.board_agenda_items; m public.board_meetings; cur public.radar_items; iid text; op text; payload jsonb; result jsonb; event_id bigint;
BEGIN
IF auth.uid() IS NULL OR NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
SELECT * INTO d FROM public.board_decisions WHERE id=_decision FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'decision_not_found'; END IF;
IF EXISTS (SELECT 1 FROM public.board_decisions WHERE supersedes_id=d.id) THEN RAISE EXCEPTION 'decision_superseded'; END IF;
IF d.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
IF d.decision NOT IN ('approved','approved_with_conditions') THEN RAISE EXCEPTION 'not_approved'; END IF;
SELECT * INTO m FROM public.board_meetings WHERE id=d.meeting_id FOR UPDATE;
IF m.status NOT IN ('minutes_approved','closed') OR m.locked_at IS NULL THEN RAISE EXCEPTION 'minutes_not_approved'; END IF;
SELECT * INTO g FROM public.board_agenda_items WHERE id=d.agenda_item_id;
IF g.meeting_id IS DISTINCT FROM d.meeting_id OR g.kind NOT IN ('add','move','remove') THEN RAISE EXCEPTION 'invalid_operation'; END IF;
IF length(trim(coalesce(_reason,''))) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
iid := coalesce(g.item_id, left(trim(both '-' from regexp_replace(lower(coalesce(g.proposed_name,g.title_en)), '[^a-z0-9]+','-','g')),80));
IF coalesce(iid,'')='' THEN RAISE EXCEPTION 'invalid_item'; END IF;
PERFORM pg_advisory_xact_lock(hashtextextended('board-item:' || iid,0));
IF g.kind='add' THEN
op := 'create'; payload := jsonb_build_object('id',iid,'name',coalesce(g.proposed_name,g.title_en),'nameAr',g.title_ar,'quadrant',g.quadrant,'ring',g.to_ring,'tags','[]'::jsonb,'description',g.rationale_en,'descriptionAr',g.rationale_ar,'rationale',g.benefits_en,'rationaleAr',g.benefits_ar);
ELSE
SELECT * INTO cur FROM public.radar_items WHERE id=iid FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
IF g.kind='move' AND cur.data->>'ring' IS DISTINCT FROM g.from_ring THEN RAISE EXCEPTION 'stale_revision'; END IF;
op := CASE WHEN g.kind='remove' THEN 'delete' ELSE 'update' END;
payload := CASE WHEN op='delete' THEN jsonb_build_object('id',iid) ELSE cur.data || jsonb_build_object('id',iid,'ring',g.to_ring) END;
END IF;
result := public.radar_mutate_item(op,payload,cur.revision,_reason,'manage');
SELECT id INTO event_id FROM public.radar_change_events e WHERE e.item_id=iid AND e.actor=auth.uid() AND e.xmin::text=pg_current_xact_id()::text ORDER BY id DESC LIMIT 1;
IF event_id IS NULL THEN RAISE EXCEPTION 'change_event_missing'; END IF;
UPDATE public.board_decisions SET applied_at=now(),applied_by=auth.uid(),applied_item_id=iid,change_event_id=event_id::text WHERE id=d.id;
PERFORM public._board_log(d.meeting_id,'mark_applied',d.id::text,jsonb_build_object('change_event',event_id,'item',iid));
RETURN result || jsonb_build_object('change_event_id',event_id); END $$;
REVOKE ALL ON FUNCTION public.board_apply_decision(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_apply_decision(uuid,text) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.board_attach_citation(_decision uuid, _citation text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE d public.board_decisions;
BEGIN
IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
SELECT * INTO d FROM public.board_decisions WHERE id=_decision FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'decision_not_found'; END IF;
IF d.applied_at IS NULL THEN RAISE EXCEPTION 'not_applied'; END IF;
IF d.citation_id IS NOT NULL THEN RAISE EXCEPTION 'already_cited'; END IF;
IF NOT EXISTS (SELECT 1 FROM public.decision_citations c JOIN public.radar_publications p ON p.id=c.publication_id JOIN public.radar_publication_items pi ON pi.publication_id=p.id AND pi.item_id=c.item_id JOIN public.radar_change_events e ON e.id::text=d.change_event_id WHERE c.id=_citation AND c.board_decision_id=d.id AND c.kind='board' AND c.item_id=d.applied_item_id AND p.status='published' AND p.published_at >= d.applied_at AND pi.ring=e.after->>'ring' AND pi.quadrant=e.after->>'quadrant') THEN RAISE EXCEPTION 'citation_mismatch'; END IF;
UPDATE public.board_decisions SET citation_id=_citation WHERE id=d.id;
PERFORM public._board_log(d.meeting_id,'attach_citation',d.id::text,jsonb_build_object('citation',_citation)); END $$;
CREATE OR REPLACE FUNCTION public.board_create_citation(_decision uuid, _publication uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE d public.board_decisions; g public.board_agenda_items; m public.board_meetings; cid text;
BEGIN
IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
SELECT * INTO d FROM public.board_decisions WHERE id=_decision FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'decision_not_found'; END IF;
IF d.applied_at IS NULL THEN RAISE EXCEPTION 'not_applied'; END IF;
IF d.citation_id IS NOT NULL THEN RAISE EXCEPTION 'already_cited'; END IF;
SELECT * INTO g FROM public.board_agenda_items WHERE id=d.agenda_item_id;
SELECT * INTO m FROM public.board_meetings WHERE id=d.meeting_id;
cid := public.decision_cite(_publication,d.applied_item_id,'board',coalesce(g.proposed_name,g.title_en),format('Approved by the Board of Directors, Q%s %s. %s',m.quarter,m.year,coalesce(nullif(d.rationale_en,''),g.rationale_en)),format('معتمد من مجلس الإدارة، الربع %s %s. %s',m.quarter,m.year,coalesce(nullif(d.rationale_ar,''),g.rationale_ar)),'');
UPDATE public.decision_citations SET board_decision_id=d.id WHERE id=cid;
PERFORM public.board_attach_citation(d.id,cid); RETURN cid; END $$;
REVOKE ALL ON FUNCTION public.board_create_citation(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_create_citation(uuid,uuid) TO authenticated, service_role;