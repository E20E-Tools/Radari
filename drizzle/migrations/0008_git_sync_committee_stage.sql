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

  UPDATE public.technology_requests t SET stage='committee',
    stage_due_at = now() + make_interval(days => coalesce(((SELECT sla_days FROM public.governance_policy WHERE id)->>'committee')::int, 7))
   WHERE t.id = ANY(ids);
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