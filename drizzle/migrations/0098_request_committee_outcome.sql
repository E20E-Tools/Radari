-- Requests follow the governance committee (additive).
-- * A request placed on a committee agenda is marked "with committee" (committee_outcome = 'pending').
-- * When the meeting's minutes are finalized, each request on its agenda takes the committee's outcome:
--   approved -> Approved, rejected -> Rejected, changes_requested -> Needs info, deferred -> stays open, shown Deferred.
--   The outcome is appended to the request conversation (timeline) and to append-only request_decisions,
--   and the requester gets one in-app notice (notify_users; no email is sent by this change).
-- * Removing the agenda item before finalization clears the "with committee" mark.
-- Requests already decided or withdrawn are never changed. Radar changes still need the admin "Apply" step.

ALTER TABLE public.technology_requests ADD COLUMN committee_outcome text;
ALTER TABLE public.technology_requests ADD CONSTRAINT technology_requests_committee_outcome_check
  CHECK (committee_outcome IS NULL OR committee_outcome IN ('pending','approved','rejected','deferred','changes_requested'));
COMMENT ON COLUMN public.technology_requests.committee_outcome IS
  'Committee progress: pending while on an open agenda, else the finalized committee outcome. Written only by committee triggers.';

ALTER TABLE public.request_decisions DROP CONSTRAINT request_decisions_action_check;
ALTER TABLE public.request_decisions ADD CONSTRAINT request_decisions_action_check CHECK (action = ANY (ARRAY['comment','assign','set_financial','advance','approve','needs_info','reject','publish','reopen','attach','reply','withdraw','edit','committee_outcome']));

CREATE FUNCTION public.request_committee_agenda_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.source_kind = 'request' AND NEW.source_ref IS NOT NULL THEN
      UPDATE public.technology_requests SET committee_outcome = 'pending', updated_at = now()
      WHERE id::text = NEW.source_ref AND status IN ('pending','needs_info')
        AND committee_outcome IS DISTINCT FROM 'pending';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.source_kind = 'request' AND OLD.source_ref IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
       WHERE a.source_kind = 'request' AND a.source_ref = OLD.source_ref AND a.id <> OLD.id AND m.status <> 'finalized') THEN
    UPDATE public.technology_requests SET committee_outcome = NULL, updated_at = now()
    WHERE id::text = OLD.source_ref AND committee_outcome = 'pending';
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.request_committee_agenda_sync() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER committee_agenda_request_sync AFTER INSERT OR DELETE ON public.committee_agenda_items
  FOR EACH ROW EXECUTE FUNCTION public.request_committee_agenda_sync();

CREATE FUNCTION public.request_committee_finalize() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a record; _req public.technology_requests; _act text; _label text; _msg text; _actor uuid;
BEGIN
  IF NEW.status <> 'finalized' OR OLD.status = 'finalized' THEN RETURN NEW; END IF;
  _actor := coalesce(NEW.finalized_by, auth.uid());
  FOR _a IN SELECT id, source_ref, outcome, rationale FROM public.committee_agenda_items
            WHERE meeting_id = NEW.id AND source_kind = 'request' AND outcome IS NOT NULL ORDER BY sort LOOP
    SELECT * INTO _req FROM public.technology_requests WHERE id::text = _a.source_ref FOR UPDATE;
    CONTINUE WHEN NOT FOUND OR _req.status NOT IN ('pending','needs_info');
    _act := CASE _a.outcome WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected'
                            WHEN 'changes_requested' THEN 'needs_info' ELSE 'committee_deferred' END;
    _label := CASE _a.outcome WHEN 'approved' THEN 'Approved' WHEN 'rejected' THEN 'Rejected'
                              WHEN 'changes_requested' THEN 'Needs info' ELSE 'Deferred' END;
    _msg := 'Committee decision: ' || _label || coalesce(nullif(' — ' || btrim(coalesce(_a.rationale, '')), ' — '), '');
    UPDATE public.technology_requests SET
      committee_outcome = _a.outcome,
      status = CASE _a.outcome WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected'
                               WHEN 'changes_requested' THEN 'needs_info' ELSE status END,
      stage = CASE WHEN _a.outcome IN ('approved','rejected') THEN 'decided' ELSE stage END,
      decided_at = CASE WHEN _a.outcome IN ('approved','rejected') THEN now() ELSE decided_at END,
      stage_due_at = CASE WHEN _a.outcome IN ('approved','rejected') THEN NULL ELSE stage_due_at END,
      updated_at = now(),
      conversation = conversation || jsonb_build_array(jsonb_build_object('author','admin','userId',_actor,
        'action',_act,'source','committee','message',left(_msg, 5000),'date',now()))
    WHERE id = _req.id;
    IF _actor IS NOT NULL THEN
      INSERT INTO public.request_decisions(request_id, round, stage, action, actor_id, reason, details)
      VALUES (_req.id, _req.round, _req.stage, 'committee_outcome', _actor, left(_msg, 5000),
        jsonb_build_object('outcome', _a.outcome, 'meeting_id', NEW.id, 'agenda_item_id', _a.id));
    END IF;
    PERFORM public.notify_users(ARRAY[_req.user_id], 'request-committee:' || _a.id::text, 'request_stage', NULL,
      'Committee decision on your request “' || left(coalesce(_req.payload->>'name', 'request'), 120) || '”: ' || _label, '');
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.request_committee_finalize() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER committee_meeting_request_outcome AFTER UPDATE OF status ON public.committee_meetings
  FOR EACH ROW EXECUTE FUNCTION public.request_committee_finalize();