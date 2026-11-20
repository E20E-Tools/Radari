-- FIX-07: Git sync governance mode, removal requests, hourly sync rate window.
ALTER TABLE public.governance_policy ADD COLUMN IF NOT EXISTS git_sync_mode text NOT NULL DEFAULT 'proposal';
UPDATE public.governance_policy SET git_sync_mode = 'direct';
ALTER TABLE public.governance_policy DROP CONSTRAINT IF EXISTS governance_policy_git_sync_mode_check;
ALTER TABLE public.governance_policy ADD CONSTRAINT governance_policy_git_sync_mode_check CHECK (git_sync_mode IN ('direct','proposal'));
ALTER TABLE public.technology_requests DROP CONSTRAINT IF EXISTS technology_requests_kind_check;
ALTER TABLE public.technology_requests ADD CONSTRAINT technology_requests_kind_check CHECK (kind IN ('add','move','remove'));

CREATE OR REPLACE FUNCTION public.api_rate_hit_window(_client text, _endpoint text, _limit integer, _window_seconds integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _win timestamptz; _count integer;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _endpoint IS NULL OR length(_endpoint) > 40
     OR _limit < 1 OR _window_seconds < 60 OR _window_seconds > 86400 THEN
    RETURN jsonb_build_object('allowed', false, 'limit', 0, 'remaining', 0, 'reset', extract(epoch FROM now())::bigint + 60);
  END IF;
  _win := to_timestamp(floor(extract(epoch FROM now()) / _window_seconds) * _window_seconds);
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _endpoint, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > _limit THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _endpoint AND window_start = _win;
  END IF;
  RETURN jsonb_build_object('allowed', _count <= _limit, 'limit', _limit, 'remaining', greatest(_limit - _count, 0),
    'reset', extract(epoch FROM _win)::bigint + _window_seconds);
END $$;
REVOKE ALL ON FUNCTION public.api_rate_hit_window(text,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_rate_hit_window(text,text,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.technology_request_apply(_id uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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
 event:=jsonb_build_object('date',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD'),'ring',req.payload->>'ring','note',req.payload->>'reason','noteAr',req.payload->>'reason');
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
 INSERT INTO public.radar_items(id,data,sort) VALUES(new_id,coalesce(req.payload->'item','{}'::jsonb) || jsonb_build_object('id',new_id,'name',req.payload->>'name','nameAr',coalesce(req.payload->'item'->>'nameAr',req.payload->>'name'),'quadrant',req.payload->>'quadrant','ring',req.payload->>'ring','status','new','tags',coalesce(req.payload->'item'->'tags','[]'::jsonb),'description',coalesce(req.payload->'item'->>'description',req.payload->>'description'),'descriptionAr',coalesce(req.payload->'item'->>'descriptionAr',req.payload->>'description'),'rationale',coalesce(req.payload->'item'->>'rationale',req.payload->>'reason'),'rationaleAr',coalesce(req.payload->'item'->>'rationaleAr',req.payload->>'reason'),'whenToUse',coalesce(req.payload->'item'->>'whenToUse',req.payload->>'opportunities'),'teamsUsing',coalesce(req.payload->'item'->>'teamsUsing',req.payload->>'department'),'history',jsonb_build_array(event)),coalesce((SELECT max(sort)+1 FROM public.radar_items),0));
 RETURN new_id;
END $function$;

CREATE OR REPLACE FUNCTION public.radar_sync_git(_items jsonb, _reason text, _ref text, _remove_missing boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  mode text; actor uuid; it jsonb; cur public.radar_items; direct jsonb := '[]'::jsonb;
  ids uuid[] := '{}'; rid uuid; res jsonb := '{}'::jsonb; conflicts jsonb := '[]'::jsonb; why text;
BEGIN
  SELECT git_sync_mode INTO mode FROM public.governance_policy WHERE id;
  IF coalesce(mode,'proposal') = 'direct' THEN
    RETURN public.radar_sync_batch(_items, _reason, _ref) || jsonb_build_object('mode','direct','requests','[]'::jsonb);
  END IF;
  IF coalesce(length(trim(_reason)), 0) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'invalid_items'; END IF;
  SELECT r.user_id INTO actor FROM public.user_roles r
   WHERE r.role::text = 'admin' AND public.can_edit_items(r.user_id) ORDER BY r.user_id LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'no_active_admin'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  PERFORM pg_advisory_xact_lock(hashtext('radar_import'));
  why := left('Git CI/CD: ' || _reason || CASE WHEN coalesce(_ref,'') <> '' THEN ' (' || _ref || ')' ELSE '' END, 400);

  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    SELECT * INTO cur FROM public.radar_items WHERE id = it->>'id';
    IF FOUND AND it ? 'revision' AND cur.revision IS DISTINCT FROM (it->>'revision')::int THEN
      conflicts := conflicts || jsonb_build_object('id', it->>'id', 'expected', (it->>'revision')::int, 'current', cur.revision);
      CONTINUE;
    END IF;
    IF NOT FOUND THEN
      INSERT INTO public.technology_requests(user_id, kind, item_id, payload, stage, status)
      VALUES (actor, 'add', NULL, jsonb_build_object('requester','Git CI/CD','source','git','ref',_ref,'reason',why,
        'name',it->>'name','quadrant',it->>'quadrant','ring',it->>'ring','proposedId',it->>'id','description',coalesce(it->>'description',''),
        'item', it - 'revision' - 'id' - 'pos'), 'committee', 'pending') RETURNING id INTO rid;
      ids := ids || rid;
    ELSIF cur.data->>'ring' IS DISTINCT FROM it->>'ring' THEN
      INSERT INTO public.technology_requests(user_id, kind, item_id, payload, stage, status)
      VALUES (actor, 'move', cur.id, jsonb_build_object('requester','Git CI/CD','source','git','ref',_ref,'reason',why,
        'name',cur.data->>'name','quadrant',cur.data->>'quadrant','fromRing',cur.data->>'ring','ring',it->>'ring'), 'committee', 'pending') RETURNING id INTO rid;
      ids := ids || rid;
      direct := direct || jsonb_build_array((it - 'revision') || jsonb_build_object('ring', cur.data->>'ring', 'quadrant', cur.data->>'quadrant'));
    ELSE
      direct := direct || jsonb_build_array((it - 'revision') || jsonb_build_object('quadrant', cur.data->>'quadrant'));
    END IF;
  END LOOP;
  IF jsonb_array_length(conflicts) > 0 THEN
    RAISE EXCEPTION 'revision_conflict' USING DETAIL = jsonb_build_object('conflicts', conflicts)::text;
  END IF;

  IF _remove_missing THEN
    FOR cur IN SELECT * FROM public.radar_items ri
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_items) x WHERE x->>'id' = ri.id) LOOP
      INSERT INTO public.technology_requests(user_id, kind, item_id, payload, stage, status)
      VALUES (actor, 'remove', cur.id, jsonb_build_object('requester','Git CI/CD','source','git','ref',_ref,'reason',why,
        'name',cur.data->>'name','quadrant',cur.data->>'quadrant','fromRing',cur.data->>'ring','ring',cur.data->>'ring'), 'committee', 'pending') RETURNING id INTO rid;
      ids := ids || rid;
    END LOOP;
  END IF;

  IF jsonb_array_length(direct) > 0 THEN
    res := public.radar_import_batch('update', direct, left(why, 400));
  END IF;
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (actor, (SELECT email FROM auth.users WHERE id = actor), 'radar.git_sync', left(coalesce(_ref, ''), 200),
          left('source=Git CI/CD Pipeline; mode=proposal; requests=' || coalesce(array_length(ids,1),0) || '; text_updates=' || coalesce(res->>'updates','0') || '; reason=' || _reason, 500),
          'server', 'success');
  RETURN jsonb_build_object('mode','proposal','adds',0,'updates',coalesce((res->>'updates')::int,0),'skipped',0,
    'total',jsonb_array_length(_items),'snapshot_id',res->'snapshot_id','requests',to_jsonb(ids));
END $$;
REVOKE ALL ON FUNCTION public.radar_sync_git(jsonb,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.radar_sync_git(jsonb,text,text,boolean) TO service_role;