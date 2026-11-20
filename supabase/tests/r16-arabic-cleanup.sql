-- R16 rehearsal only. Not installed on the shared backend; staged for review.
-- Arabic leftovers cleanup (English-only UI since Oct 2026):
--   1. sanitize_radar_item stops emitting nameAr/badgeAr/descriptionAr/rationaleAr
--      into the public mirror.
--   2. radar_mutate_item stops writing noteAr into item history.
--   3. technology_request_apply stops writing noteAr and stops duplicating
--      name/description/rationale into nameAr/descriptionAr/rationaleAr.
--   4. The public mirror is rebuilt once so existing rows drop the Ar keys.
-- Existing radar_items data is NOT rewritten: old history entries keep their
-- noteAr values (read paths already coalesce note/noteAr), and item-level Ar
-- fields stay stored but are no longer projected publicly. No data is deleted.

CREATE OR REPLACE FUNCTION public.sanitize_radar_item(_data jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', case when jsonb_typeof(_data->'id') = 'string' then _data->'id' end,
    'name', case when jsonb_typeof(_data->'name') = 'string' then _data->'name' end,
    'quadrant', case when jsonb_typeof(_data->'quadrant') = 'string' then _data->'quadrant' end,
    'ring', case when _data->>'ring' in ('adopt','trial','assess','hold') then _data->'ring' end,
    'status', case when _data->>'status' in ('new','moved-in','moved-out','no-change') then _data->'status' end,
    'badge', case when jsonb_typeof(_data->'badge') = 'string' then _data->'badge' end,
    'description', case when jsonb_typeof(_data->'description') = 'string' then _data->'description' end,
    'rationale', case when jsonb_typeof(_data->'rationale') = 'string' then _data->'rationale' end,
    'recommendedAlternative', case when jsonb_typeof(_data->'recommendedAlternative') = 'string' then _data->'recommendedAlternative' end,
    'whenToUse', case when jsonb_typeof(_data->'whenToUse') = 'string' then _data->'whenToUse' end,
    'whenNotToUse', case when jsonb_typeof(_data->'whenNotToUse') = 'string' then _data->'whenNotToUse' end,
    'license', case when jsonb_typeof(_data->'license') = 'string' then _data->'license' end,
    'documentationUrl', case when _data->>'documentationUrl' ~ '^https://' then _data->'documentationUrl' end,
    'pos', case when jsonb_typeof(_data->'pos'->'x') = 'number' and jsonb_typeof(_data->'pos'->'y') = 'number'
                then jsonb_build_object('x', _data->'pos'->'x', 'y', _data->'pos'->'y') end,
    'tags', coalesce((select jsonb_agg(t) from jsonb_array_elements(
              case when jsonb_typeof(_data->'tags') = 'array' then _data->'tags' else '[]'::jsonb end) t
              where jsonb_typeof(t) = 'string'), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('date', h->>'date', 'ring', h->>'ring'))
              from jsonb_array_elements(case when jsonb_typeof(_data->'history') = 'array' then _data->'history' else '[]'::jsonb end) h
              where jsonb_typeof(h) = 'object'), '[]'::jsonb)
  ))
$$;

CREATE OR REPLACE FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text DEFAULT 'manage'::text) RETURNS jsonb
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

  SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
  IF COALESCE(_item->>'name', '') = '' OR length(_item->>'name') > 120 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF public.ring_rank(_item->>'ring') IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(_cats, '[]')) c WHERE c->>'id' = _item->>'quadrant') THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;

  IF _op = 'create' THEN
    _new := _item || jsonb_build_object('status', 'new', 'history', jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t)));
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
    COALESCE(_cur.data->'history', '[]'::jsonb) || CASE WHEN _moved THEN jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t)) ELSE '[]'::jsonb END);
  UPDATE public.radar_items SET data = _new, updated_at = now() WHERE id = _id RETURNING revision INTO _rev;
  RETURN jsonb_build_object('id', _id, 'operation', _op, 'revision', _rev, 'item', _new);
END $$;

CREATE OR REPLACE FUNCTION public.technology_request_apply(_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE req public.technology_requests; current_item jsonb; new_id text; cats jsonb; event jsonb;
BEGIN
 SELECT * INTO req FROM public.technology_requests WHERE id=_id;
 PERFORM set_config('radar.source','request',true);
 PERFORM set_config('radar.request_id',req.id::text,true);
 PERFORM set_config('radar.reason',left(coalesce(req.payload->>'reason',''),300),true);
 IF req.kind='remove' THEN
  SELECT data INTO current_item FROM public.radar_items WHERE id=req.item_id FOR UPDATE;
  IF current_item IS NULL THEN RAISE EXCEPTION 'Technology no longer exists'; END IF;
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items)
  VALUES (auth.uid(), 'request_remove', 1, jsonb_build_array(current_item));
  DELETE FROM public.radar_items WHERE id=req.item_id;
  RETURN req.item_id;
 END IF;
 SELECT value INTO cats FROM public.radar_config WHERE key='categories';
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(cats,'[]'::jsonb)) c WHERE c->>'id'=req.payload->>'quadrant') THEN RAISE EXCEPTION 'Quadrant no longer exists'; END IF;
 event:=jsonb_build_object('date',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD'),'ring',req.payload->>'ring','note',req.payload->>'reason');
 IF req.kind='move' THEN
  SELECT data INTO current_item FROM public.radar_items WHERE id=req.item_id FOR UPDATE;
  IF current_item IS NULL THEN RAISE EXCEPTION 'Technology no longer exists'; END IF;
  IF current_item->>'ring' IS DISTINCT FROM req.payload->>'fromRing' THEN RAISE EXCEPTION 'Technology ring changed since submission; submit a fresh request'; END IF;
  UPDATE public.radar_items SET data=(current_item-'pos') || jsonb_build_object('ring',req.payload->>'ring',
    'status',CASE WHEN public.ring_rank(req.payload->>'ring') < public.ring_rank(current_item->>'ring') THEN 'moved-in' ELSE 'moved-out' END,
    'history',coalesce(current_item->'history','[]'::jsonb)||jsonb_build_array(event)),updated_at=now() WHERE id=req.item_id;
  RETURN req.item_id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.radar_items WHERE lower(trim(data->>'name'))=lower(trim(req.payload->>'name'))) THEN RAISE EXCEPTION 'Technology already exists'; END IF;
 new_id:=coalesce(nullif(req.payload->>'proposedId',''),'request-'||req.id::text);
 IF EXISTS(SELECT 1 FROM public.radar_items WHERE id=new_id) THEN new_id:='request-'||req.id::text; END IF;
 INSERT INTO public.radar_items(id,data,sort) VALUES(new_id,coalesce(req.payload->'item','{}'::jsonb) || jsonb_build_object('id',new_id,'name',req.payload->>'name','quadrant',req.payload->>'quadrant','ring',req.payload->>'ring','status','new','tags',coalesce(req.payload->'item'->'tags','[]'::jsonb),'description',coalesce(req.payload->'item'->>'description',req.payload->>'description'),'rationale',coalesce(req.payload->'item'->>'rationale',req.payload->>'reason'),'whenToUse',coalesce(req.payload->'item'->>'whenToUse',req.payload->>'opportunities'),'teamsUsing',coalesce(req.payload->'item'->>'teamsUsing',req.payload->>'department'),'history',jsonb_build_array(event)),coalesce((SELECT max(sort)+1 FROM public.radar_items),0));
 RETURN new_id;
END $$;

-- One-time mirror rebuild so existing public rows drop the Ar keys.
SELECT public.radar_refresh_public();
