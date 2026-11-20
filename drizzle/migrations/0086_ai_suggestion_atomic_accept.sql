-- Phase 4: accept an AI suggestion item atomically. The request is created, linked to the
-- suggestion item and the item is marked accepted in one transaction; retries return the
-- existing request; dismissal cannot contradict an acceptance. Accepting never edits radar_items.

CREATE TABLE IF NOT EXISTS public.ai_suggestion_requests (
  suggestion_id uuid NOT NULL REFERENCES public.ai_suggestions(id) ON DELETE CASCADE,
  item_key text NOT NULL CHECK (char_length(item_key) BETWEEN 1 AND 300),
  request_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (suggestion_id, item_key)
);
REVOKE ALL ON public.ai_suggestion_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ai_suggestion_requests TO service_role;
ALTER TABLE public.ai_suggestion_requests ENABLE ROW LEVEL SECURITY;
-- No client policies: written and read only through the definer function below.

CREATE OR REPLACE FUNCTION public.ai_suggestion_accept_item(
  _id uuid, _item_key text, _kind text, _item_id text, _payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  k text := btrim(coalesce(_item_key, ''));
  sug public.ai_suggestions;
  existing uuid;
  cur jsonb;
  payload jsonb;
  rid uuid;
BEGIN
  PERFORM public.feature_require_operation('ai_analyst');
  PERFORM public.feature_require_operation('requests');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF char_length(k) = 0 OR char_length(k) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('add','move') THEN RAISE EXCEPTION 'invalid_kind'; END IF;
  IF jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR octet_length(_payload::text) > 20000 THEN
    RAISE EXCEPTION 'invalid_payload';
  END IF;

  -- Serialize concurrent decisions on this suggestion.
  SELECT * INTO sug FROM public.ai_suggestions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;

  SELECT request_id INTO existing FROM public.ai_suggestion_requests
   WHERE suggestion_id = _id AND item_key = k;
  IF existing IS NOT NULL THEN RETURN existing; END IF; -- idempotent retry

  IF sug.status <> 'draft' THEN RAISE EXCEPTION 'not_draft'; END IF;
  IF sug.item_status->>k = 'dismissed' THEN RAISE EXCEPTION 'already_dismissed'; END IF;

  payload := _payload || jsonb_build_object('requesterName','AI Suggest','department','AI Suggest');
  IF _kind = 'move' THEN
    -- Derive the real technology identity and section; never trust a placeholder.
    SELECT data INTO cur FROM public.radar_items WHERE id = _item_id FOR SHARE;
    IF cur IS NULL THEN RAISE EXCEPTION 'technology_not_found'; END IF;
    IF cur->>'ring' = payload->>'ring' THEN RAISE EXCEPTION 'technology_already_in_ring'; END IF;
    payload := payload || jsonb_build_object('name', cur->>'name', 'quadrant', cur->>'quadrant');
  END IF;

  rid := public.submit_technology_request(_kind, CASE WHEN _kind = 'move' THEN _item_id ELSE '' END, payload);

  INSERT INTO public.ai_suggestion_requests(suggestion_id, item_key, request_id, created_by)
  VALUES (_id, k, rid, auth.uid());
  UPDATE public.ai_suggestions
     SET item_status = jsonb_set(item_status, ARRAY[k], to_jsonb('accepted'::text)),
         reviewed_by = auth.uid(), reviewed_at = now()
   WHERE id = _id;
  INSERT INTO public.admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.accepted', _id::text, left(k || ' request ' || rid::text, 300),
          'database', 'success', true);
  RETURN rid;
END $function$;
REVOKE ALL ON FUNCTION public.ai_suggestion_accept_item(uuid,text,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_suggestion_accept_item(uuid,text,text,text,jsonb) TO authenticated;

-- Dismissal must not contradict an accepted (request-linked) item.
CREATE OR REPLACE FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE prior text;
BEGIN
  PERFORM public.feature_require_operation('ai_analyst');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  SELECT item_status->>btrim(_item_key) INTO prior FROM ai_suggestions WHERE id = _id AND status = 'draft' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  IF prior IS NOT NULL AND prior <> _status THEN RAISE EXCEPTION 'already_%', prior; END IF;
  IF _status = 'dismissed' AND EXISTS (SELECT 1 FROM ai_suggestion_requests
       WHERE suggestion_id = _id AND item_key = btrim(_item_key)) THEN
    RAISE EXCEPTION 'already_accepted';
  END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $function$;
