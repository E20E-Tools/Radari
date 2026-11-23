-- Owner-approved fixes (23 Nov 2026) to the movement history every report reads:
-- 1. A move no longer fails once an item has 50 history entries (the stored limit): the server
--    keeps the newest 50 and drops the oldest. Client-sent history is ignored as before, so it is
--    also no longer validated here (the row guard still validates what is stored).
-- 2. New history entries carry the Riyadh calendar day, not the UTC day, so a move made between
--    midnight and 03:00 Riyadh time is no longer dated the previous day (or previous month).

-- Newest _n entries of a history array, oldest first (keeps array order).
CREATE OR REPLACE FUNCTION public.history_keep_latest(_h jsonb, _n integer DEFAULT 50)
 RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE WHEN jsonb_typeof(_h) <> 'array' THEN '[]'::jsonb
              WHEN jsonb_array_length(_h) <= _n THEN _h
              ELSE (SELECT jsonb_agg(e ORDER BY i) FROM jsonb_array_elements(_h) WITH ORDINALITY x(e, i)
                    WHERE i > jsonb_array_length(_h) - _n) END
$$;
REVOKE ALL ON FUNCTION public.history_keep_latest(jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.history_keep_latest(jsonb, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.technology_mutate_base(_op text, _item jsonb, _expected_revision integer, _reason text, _source text DEFAULT 'manage'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _id text := _item->>'id'; _cur public.radar_items; _cats jsonb; _reason_t text := left(trim(COALESCE(_reason, '')), 300);
  _moved boolean; _new jsonb; _rev int; _status text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF _op NOT IN ('create','update','move','delete') THEN RAISE EXCEPTION 'invalid_operation'; END IF;
  IF _source NOT IN ('manage','detail','layout','import','modal') THEN RAISE EXCEPTION 'invalid_source'; END IF;
  IF COALESCE(_id, '') = '' OR length(_id) > 120 THEN RAISE EXCEPTION 'invalid_item'; END IF;
  SELECT * INTO _cur FROM public.radar_items WHERE id = _id FOR UPDATE;

  IF _op = 'create' THEN
    IF FOUND THEN RAISE EXCEPTION 'already_exists'; END IF;
  ELSE
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _expected_revision IS NULL OR _expected_revision <> _cur.revision THEN RAISE EXCEPTION 'stale_revision' USING DETAIL = _cur.revision::text; END IF;
  END IF;

  PERFORM set_config('radar.source', _source, true);
  PERFORM set_config('radar.reason', _reason_t, true);

  IF _op = 'delete' THEN
    IF length(_reason_t) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
    DELETE FROM public.radar_items WHERE id = _id;   -- the delete event keeps the full tombstone
    RETURN jsonb_build_object('id', _id, 'operation', 'delete');
  END IF;

  -- History is derived below and never taken from the client, so its length is not the client's
  -- to break: validate the other fields here; the row guard checks the stored result.
  PERFORM public.radar_validate_item_fields(_item - 'history');

  SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
  IF COALESCE(_item->>'name', '') = '' OR length(_item->>'name') > 120 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF public.ring_rank(_item->>'ring') IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(_cats, '[]')) c WHERE c->>'id' = _item->>'quadrant') THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;

  IF _op = 'create' THEN
    _new := _item || jsonb_build_object('status', 'new', 'history', jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)));
    INSERT INTO public.radar_items(id, data, sort) VALUES (_id, _new, COALESCE((SELECT max(sort) + 1 FROM public.radar_items), 0)) RETURNING revision INTO _rev;
    RETURN jsonb_build_object('id', _id, 'operation', 'create', 'revision', _rev, 'item', _new);
  END IF;

  _moved := (_cur.data->>'ring') IS DISTINCT FROM (_item->>'ring') OR (_cur.data->>'quadrant') IS DISTINCT FROM (_item->>'quadrant');
  IF _moved AND length(_reason_t) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF _op = 'update' AND _moved THEN _op := 'move'; END IF;
  -- Status and history are derived here, never trusted from the client.
  _status := CASE
    WHEN (_cur.data->>'ring') IS DISTINCT FROM (_item->>'ring') THEN
      CASE WHEN public.ring_rank(_item->>'ring') < public.ring_rank(_cur.data->>'ring') THEN 'moved-in' ELSE 'moved-out' END
    ELSE COALESCE(_cur.data->>'status', 'no-change') END;
  _new := _item || jsonb_build_object('status', _status, 'history', public.history_keep_latest(
    COALESCE(_cur.data->'history', '[]'::jsonb) || CASE WHEN _moved THEN jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)) ELSE '[]'::jsonb END));
  UPDATE public.radar_items SET data = _new, updated_at = now() WHERE id = _id RETURNING revision INTO _rev;
  RETURN jsonb_build_object('id', _id, 'operation', _op, 'revision', _rev, 'item', _new);
END $$;

