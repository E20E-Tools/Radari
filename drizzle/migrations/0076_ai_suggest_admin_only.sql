-- Forward-only change prepared for separate production approval.
-- Applied by scripts/db-test.ts ONLY on its disposable, socket-only local database.
CREATE OR REPLACE FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM public.feature_require_operation('ai_monthly_review');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $$;

REVOKE ALL ON FUNCTION public.ai_suggestion_review_item(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_suggestion_review_item(uuid, text, text) TO authenticated, service_role;
