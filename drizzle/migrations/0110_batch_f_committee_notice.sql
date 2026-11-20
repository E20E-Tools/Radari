-- Improvement batch F follow-up (owner-approved, additive): the committee-outcome notice to the requester
-- gains its Arabic title and a link to the request. Same trigger, same decisions and request updates; only
-- the notice call changes (notify_request_owner from 0109). No rows are changed.
CREATE OR REPLACE FUNCTION public.request_committee_finalize() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a record; _req public.technology_requests; _act text; _label text; _label_ar text; _msg text; _actor uuid; _nm text;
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
    _label_ar := CASE _a.outcome WHEN 'approved' THEN 'تمت الموافقة' WHEN 'rejected' THEN 'مرفوض'
                                 WHEN 'changes_requested' THEN 'طُلبت تعديلات' ELSE 'مؤجل' END;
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
    _nm := left(coalesce(_req.payload->>'name', 'request'), 120);
    PERFORM public.notify_request_owner(_req, 'request-committee:' || _a.id::text,
      'Committee decision on your request “' || _nm || '”: ' || _label,
      'قرار اللجنة بشأن طلبك “' || _nm || '”: ' || _label_ar);
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.request_committee_finalize() FROM PUBLIC, anon, authenticated;