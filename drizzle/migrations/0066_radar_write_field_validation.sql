-- Shared field validation for radar writes, mirroring src/lib/item-field-rules.ts.
-- Rejects invalid records; never truncates. Existing rows are untouched (clean pre-flight).

CREATE OR REPLACE FUNCTION public.radar_validate_item_fields(_data jsonb)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _f text;
  _m int;
  _limits jsonb := '{"id":120,"name":120,"nameAr":120,"badge":60,"badgeAr":60,"description":5000,"descriptionAr":5000,"rationale":5000,"rationaleAr":5000,"recommendedAlternative":2000,"whenToUse":2000,"whenNotToUse":2000,"techChampion":120,"teamsUsing":500,"license":120,"securityStatus":120,"nextReviewDate":10,"documentationUrl":2048,"adrUrl":2048}';
  _link text;
  _tags jsonb;
  _t jsonb;
BEGIN
  IF jsonb_typeof(_data) <> 'object' THEN RAISE EXCEPTION 'invalid_item'; END IF;
  FOR _f, _m IN SELECT key, value::int FROM jsonb_each_text(_limits) LOOP
    IF length(COALESCE(_data ->> _f, '')) > _m THEN
      RAISE EXCEPTION 'field_too_long: %', _f;
    END IF;
  END LOOP;
  IF COALESCE(_data ->> 'nextReviewDate', '') <> '' AND _data ->> 'nextReviewDate' !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'invalid_field: nextReviewDate';
  END IF;
  FOR _f IN SELECT unnest(ARRAY['documentationUrl', 'adrUrl']) LOOP
    _link := COALESCE(_data ->> _f, '');
    IF _link <> '' AND (_link !~ '^https://' OR _link ~ '^https://[^/]*@') THEN
      RAISE EXCEPTION 'invalid_link: %', _f;
    END IF;
  END LOOP;
  _tags := CASE WHEN jsonb_typeof(_data -> 'tags') = 'array' THEN _data -> 'tags' ELSE '[]'::jsonb END;
  IF jsonb_array_length(_tags) > 30 THEN RAISE EXCEPTION 'too_many_tags'; END IF;
  FOR _t IN SELECT * FROM jsonb_array_elements(_tags) LOOP
    IF jsonb_typeof(_t) <> 'string' OR length(_t #>> '{}') > 60 THEN
      RAISE EXCEPTION 'invalid_tag';
    END IF;
  END LOOP;
  IF jsonb_typeof(_data -> 'history') = 'array' AND jsonb_array_length(_data -> 'history') > 50 THEN
    RAISE EXCEPTION 'history_too_long';
  END IF;
END
$function$;

-- Internal helper: callable only by definer functions (which run as their owner)
-- and the service role, never directly by clients.
REVOKE ALL ON FUNCTION public.radar_validate_item_fields(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.radar_validate_item_fields(jsonb) TO service_role;

-- radar_mutate_item: enforce the shared field rules on every create/update/move.
CREATE OR REPLACE FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text DEFAULT 'manage'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  PERFORM public.radar_validate_item_fields(_item);

  SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
  IF COALESCE(_item->>'name', '') = '' OR length(_item->>'name') > 120 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF public.ring_rank(_item->>'ring') IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(_cats, '[]')) c WHERE c->>'id' = _item->>'quadrant') THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;

  IF _op = 'create' THEN
    _new := _item || jsonb_build_object('status', 'new', 'history', jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)));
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
  _new := _item || jsonb_build_object('status', _status, 'history',
    COALESCE(_cur.data->'history', '[]'::jsonb) || CASE WHEN _moved THEN jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)) ELSE '[]'::jsonb END);
  UPDATE public.radar_items SET data = _new, updated_at = now() WHERE id = _id RETURNING revision INTO _rev;
  RETURN jsonb_build_object('id', _id, 'operation', _op, 'revision', _rev, 'item', _new);
END $function$;

-- radar_replace_all: same shared field rules per item (fixes the missing 120-char name
-- limit) plus a 4 MB total payload cap.
CREATE OR REPLACE FUNCTION public.radar_replace_all(_operation text, _items jsonb, _categories jsonb, _settings jsonb, _idempotency_key text, _simulate_failure boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _prev jsonb;
  _snap uuid;
  _cats jsonb;
  _cat_ids text[];
  _ids text[];
  _old_ids text[];
  _result jsonb;
  _it jsonb;
BEGIN
  IF _uid IS NULL OR NOT public.has_role(_uid, 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF _operation NOT IN ('replace_all','restore_defaults','restore_backup','restore_snapshot','import_replace') THEN RAISE EXCEPTION 'invalid_operation'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) NOT BETWEEN 8 AND 100 THEN RAISE EXCEPTION 'invalid_idempotency_key'; END IF;

  SELECT result INTO _prev FROM public.radar_replace_ops WHERE idempotency_key = _idempotency_key;
  IF _prev IS NOT NULL THEN RETURN _prev || '{"replayed":true}'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('radar_replace_all'));
  LOCK TABLE public.radar_items IN SHARE ROW EXCLUSIVE MODE;
  SELECT result INTO _prev FROM public.radar_replace_ops WHERE idempotency_key = _idempotency_key;
  IF _prev IS NOT NULL THEN RETURN _prev || '{"replayed":true}'; END IF;

  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) > 2000 THEN RAISE EXCEPTION 'invalid_items'; END IF;
  IF octet_length(_items::text) > 4194304 THEN RAISE EXCEPTION 'payload_too_large'; END IF;
  _cats := COALESCE(_categories, (SELECT value FROM public.radar_config WHERE key = 'categories'));
  IF _cats IS NULL OR jsonb_typeof(_cats) <> 'array' OR jsonb_array_length(_cats) = 0 OR jsonb_array_length(_cats) > 12 THEN RAISE EXCEPTION 'invalid_categories'; END IF;
  SELECT array_agg(c->>'id') INTO _cat_ids FROM jsonb_array_elements(_cats) c;
  IF EXISTS (SELECT 1 FROM unnest(_cat_ids) x WHERE x IS NULL OR x = '') OR cardinality(_cat_ids) <> (SELECT count(DISTINCT x) FROM unnest(_cat_ids) x) THEN RAISE EXCEPTION 'invalid_categories'; END IF;
  IF _settings IS NOT NULL AND jsonb_typeof(_settings) <> 'object' THEN RAISE EXCEPTION 'invalid_settings'; END IF;
  FOR _it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    IF jsonb_typeof(_it) <> 'object' OR COALESCE(_it->>'id','') = '' OR length(_it->>'id') > 120 OR COALESCE(_it->>'name','') = ''
       OR NOT (_it->>'ring' = ANY (ARRAY['adopt','trial','assess','hold']))
       OR NOT (_it->>'quadrant' = ANY (_cat_ids)) THEN
      RAISE EXCEPTION 'invalid_item: %', left(COALESCE(_it->>'id', '?'), 120);
    END IF;
    PERFORM public.radar_validate_item_fields(_it);
  END LOOP;
  SELECT array_agg(e->>'id') INTO _ids FROM jsonb_array_elements(_items) e;
  IF COALESCE(cardinality(_ids),0) <> (SELECT count(DISTINCT x) FROM unnest(_ids) x) THEN RAISE EXCEPTION 'duplicate_item_ids'; END IF;

  SELECT array_agg(id) INTO _old_ids FROM public.radar_items;
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items, categories, settings)
  SELECT _uid, _operation, count(*), COALESCE(jsonb_agg(data ORDER BY sort, updated_at), '[]'::jsonb),
    (SELECT value FROM public.radar_config WHERE key = 'categories'), (SELECT value FROM public.radar_config WHERE key = 'settings')
  FROM public.radar_items RETURNING id INTO _snap;

  PERFORM set_config('radar.source', CASE WHEN _operation LIKE 'restore%' THEN _operation ELSE 'import' END, true);
  PERFORM set_config('radar.reason', _operation, true);
  DELETE FROM public.radar_items WHERE id IS NOT NULL;
  INSERT INTO public.radar_items(id, data, sort, updated_at)
  SELECT e->>'id', e, (o - 1)::int, now() FROM jsonb_array_elements(_items) WITH ORDINALITY AS t(e, o);
  IF _categories IS NOT NULL THEN
    INSERT INTO public.radar_config(key, value, updated_at) VALUES ('categories', _categories, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  END IF;
  IF _settings IS NOT NULL THEN
    INSERT INTO public.radar_config(key, value, updated_at) VALUES ('settings', _settings, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  END IF;

  _result := jsonb_build_object('snapshot_id', _snap, 'operation', _operation,
    'items', COALESCE(cardinality(_ids),0),
    'added', (SELECT count(*) FROM unnest(COALESCE(_ids,'{}')) x WHERE NOT x = ANY (COALESCE(_old_ids,'{}'))),
    'deleted', (SELECT count(*) FROM unnest(COALESCE(_old_ids,'{}')) x WHERE NOT x = ANY (COALESCE(_ids,'{}'))));
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (_uid, (SELECT email FROM auth.users WHERE id = _uid), _operation, 'radar', _result::text);
  INSERT INTO public.radar_replace_ops(idempotency_key, created_by, result) VALUES (_idempotency_key, _uid, _result);

  IF _simulate_failure THEN RAISE EXCEPTION 'simulated_failure'; END IF;
  RETURN _result;
END $function$;