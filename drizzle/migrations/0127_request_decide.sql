-- Request decisions V2: "approve with changes" and "return to requester with the missing information".
-- Both wrap request_act so every rule (admin only, revision check, statuses, request_decisions,
-- admin_activity, notifications) stays in one place. Nothing else changes.

CREATE OR REPLACE FUNCTION public.request_decide(
  _id uuid,
  _action text,
  _reason text,
  _expected_revision integer,
  _changes jsonb DEFAULT NULL,
  _missing text[] DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  req public.technology_requests;
  np jsonb;
  allowed text[];
  k text;
  v jsonb;
  diff jsonb := '{}'::jsonb;
  clean text[] := '{}';
  m text;
  why text := trim(coalesce(_reason, ''));
  res jsonb;
  rev integer;
BEGIN
  PERFORM public.feature_require_operation('requests');
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'Only admins can decide requests'; END IF;
  IF _action IS NULL OR _action NOT IN ('approve_changes', 'needs_info') THEN
    RAISE EXCEPTION 'Invalid action';
  END IF;
  IF length(why) > 5000 THEN RAISE EXCEPTION 'Reason is too long'; END IF;
  SELECT * INTO req FROM public.technology_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF req.revision IS DISTINCT FROM _expected_revision THEN
    RAISE EXCEPTION 'This request was changed by another reviewer; reload and try again';
  END IF;

  IF _action = 'approve_changes' THEN
    IF req.status NOT IN ('pending', 'needs_info') OR req.stage = 'decided' THEN
      RAISE EXCEPTION 'Request is already decided';
    END IF;
    allowed := CASE req.kind
      WHEN 'add' THEN ARRAY['name', 'ring', 'quadrant', 'description']
      WHEN 'move' THEN ARRAY['ring']
      WHEN 'edit' THEN ARRAY['description', 'rationale', 'whenToUse', 'teamsUsing']
      ELSE ARRAY[]::text[] END;
    IF jsonb_typeof(_changes) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Describe at least one change';
    END IF;
    np := req.payload;
    FOR k, v IN SELECT * FROM jsonb_each(_changes) LOOP
      IF NOT (k = ANY (allowed)) OR jsonb_typeof(v) <> 'string'
         OR length(trim(v #>> '{}')) NOT BETWEEN 1 AND 5000 THEN
        RAISE EXCEPTION 'This change is not allowed for this request type';
      END IF;
      v := to_jsonb(trim(v #>> '{}'));
      IF req.kind = 'edit' THEN
        IF (np -> 'changes' ->> k) IS DISTINCT FROM (v #>> '{}') THEN
          diff := diff || jsonb_build_object(k, jsonb_build_object('from', np -> 'changes' -> k, 'to', v));
          np := jsonb_set(np, ARRAY['changes', k], v, true);
        END IF;
      ELSIF (np ->> k) IS DISTINCT FROM (v #>> '{}') THEN
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', np -> k, 'to', v));
        np := np || jsonb_build_object(k, v);
      END IF;
    END LOOP;
    IF diff = '{}'::jsonb THEN RAISE EXCEPTION 'Describe at least one change'; END IF;
    np := public.request_payload_check(req.kind, req.item_id, np);

    UPDATE public.technology_requests
       SET payload = np, updated_at = now(),
           conversation = conversation || jsonb_build_array(jsonb_build_object(
             'author', 'admin', 'userId', uid, 'action', 'changed_by_reviewer',
             'message', 'Reviewer adjusted the request before approval',
             'changes', diff, 'date', now()))
     WHERE id = req.id
     RETURNING revision INTO rev;
    INSERT INTO public.request_decisions(request_id, round, stage, action, actor_id, reason, details)
      VALUES (req.id, req.round, req.stage, 'edit', uid, 'Reviewer adjusted the request',
              jsonb_build_object('changes', diff));
    res := public.request_act(req.id, 'approve',
      coalesce(nullif(why, ''), 'Approved with changes'), rev, NULL, NULL);

  ELSE -- needs_info
    FOREACH m IN ARRAY coalesce(_missing, '{}') LOOP
      m := trim(m);
      IF length(m) BETWEEN 1 AND 150 AND NOT (m = ANY (clean)) THEN clean := clean || m; END IF;
    END LOOP;
    IF array_length(clean, 1) > 15 THEN RAISE EXCEPTION 'Too many missing items'; END IF;
    IF why = '' AND coalesce(array_length(clean, 1), 0) = 0 THEN
      RAISE EXCEPTION 'Say what information is missing';
    END IF;
    res := public.request_act(req.id, 'needs_info',
      coalesce(nullif(why, ''), 'Please add the missing information'), req.revision, NULL, NULL);
    IF coalesce(array_length(clean, 1), 0) > 0 THEN
      UPDATE public.technology_requests
         SET conversation = jsonb_set(conversation,
               ARRAY[(jsonb_array_length(conversation) - 1)::text, 'missing'], to_jsonb(clean), true)
       WHERE id = req.id;
    END IF;
  END IF;

  SELECT * INTO req FROM public.technology_requests WHERE id = _id;
  RETURN jsonb_build_object('id', req.id, 'status', req.status, 'stage', req.stage,
    'revision', req.revision, 'item_id', req.item_id);
END
$$;

REVOKE ALL ON FUNCTION public.request_decide(uuid, text, text, integer, jsonb, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_decide(uuid, text, text, integer, jsonb, text[]) TO authenticated, service_role;
