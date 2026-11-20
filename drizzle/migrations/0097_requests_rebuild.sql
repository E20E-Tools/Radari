-- Requests rebuild: edit/remove request types, owner withdraw and owner edit while open.
ALTER TABLE public.technology_requests DROP CONSTRAINT technology_requests_kind_check;
ALTER TABLE public.technology_requests ADD CONSTRAINT technology_requests_kind_check CHECK (kind = ANY (ARRAY['add','move','edit','remove']));
ALTER TABLE public.technology_requests DROP CONSTRAINT technology_requests_status_check;
ALTER TABLE public.technology_requests ADD CONSTRAINT technology_requests_status_check CHECK (status = ANY (ARRAY['pending','needs_info','approved','rejected','withdrawn']));
ALTER TABLE public.request_decisions DROP CONSTRAINT request_decisions_action_check;
ALTER TABLE public.request_decisions ADD CONSTRAINT request_decisions_action_check CHECK (action = ANY (ARRAY['comment','assign','set_financial','advance','approve','needs_info','reject','publish','reopen','attach','reply','withdraw','edit']));

-- Shared payload validation; returns the normalized payload.
CREATE OR REPLACE FUNCTION public.request_payload_check(_kind text, _item_id text, _payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $$
DECLARE current_item jsonb; cats jsonb; k text; v jsonb; n int := 0;
BEGIN
 IF _kind IS NULL OR _kind NOT IN ('add','move','edit','remove') THEN RAISE EXCEPTION 'Invalid request type'; END IF;
 IF jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR octet_length(_payload::text)>25000 THEN RAISE EXCEPTION 'Invalid request data'; END IF;
 IF coalesce(length(trim(_payload->>'requesterName')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'department')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'reason')),0) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Required fields are missing or too long'; END IF;
 IF _kind IN ('add','move') THEN
  IF coalesce(length(trim(_payload->>'name')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'description')),0) NOT BETWEEN 1 AND 5000 OR coalesce(length(trim(_payload->>'opportunities')),0) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Required fields are missing or too long'; END IF;
  IF coalesce(_payload->>'ring','') NOT IN ('adopt','trial','assess','hold') THEN RAISE EXCEPTION 'Invalid ring'; END IF;
 END IF;
 IF _kind='add' THEN
  SELECT value INTO cats FROM public.radar_config WHERE key='categories';
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(cats,'[]'::jsonb)) c WHERE c->>'id'=_payload->>'quadrant') THEN RAISE EXCEPTION 'Quadrant no longer exists'; END IF;
  RETURN _payload;
 END IF;
 SELECT data INTO current_item FROM public.radar_items WHERE id=_item_id;
 IF current_item IS NULL THEN RAISE EXCEPTION 'Technology not found'; END IF;
 IF _kind='move' AND current_item->>'ring'=_payload->>'ring' THEN RAISE EXCEPTION 'Choose a different ring'; END IF;
 IF _kind='edit' THEN
  IF jsonb_typeof(_payload->'changes') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Describe at least one change'; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(_payload->'changes') LOOP
   IF k NOT IN ('description','rationale','whenToUse','teamsUsing') OR jsonb_typeof(v)<>'string' OR length(trim(v#>>'{}')) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Invalid change'; END IF;
   n := n + 1;
  END LOOP;
  IF n=0 THEN RAISE EXCEPTION 'Describe at least one change'; END IF;
 END IF;
 RETURN _payload || jsonb_build_object('fromRing',current_item->>'ring','name',current_item->>'name','quadrant',current_item->>'quadrant',
   'ring',CASE WHEN _kind='move' THEN _payload->>'ring' ELSE current_item->>'ring' END);
END $$;
REVOKE ALL ON FUNCTION public.request_payload_check(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_payload_check(text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.submit_technology_request(_kind text, _item_id text, _payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $$
DECLARE rid uuid;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.request_owner_eligible(auth.uid()) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
 _payload := public.request_payload_check(_kind, _item_id, _payload);
 IF _kind='add' THEN _item_id := NULL; END IF;
 INSERT INTO public.technology_requests(user_id,kind,item_id,payload) VALUES(auth.uid(),_kind,_item_id,_payload) RETURNING id INTO rid;
 RETURN rid;
END $$;

-- Owner withdraws an open request (append-only audit kept).
CREATE OR REPLACE FUNCTION public.request_withdraw(_id uuid, _reason text, _expected_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $$
DECLARE req public.technology_requests; why text := trim(coalesce(_reason,''));
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF length(why) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'A reason is required'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.revision IS DISTINCT FROM _expected_revision THEN RAISE EXCEPTION 'This request was changed; reload and try again'; END IF;
 IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Only open requests can be withdrawn'; END IF;
 UPDATE public.technology_requests SET status='withdrawn', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(),
  conversation=conversation||jsonb_build_array(jsonb_build_object('author','requester','userId',auth.uid(),'action','withdrawn','message',why,'date',now())) WHERE id=req.id;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason) VALUES(req.id,req.round,req.stage,'withdraw',auth.uid(),why);
 RETURN jsonb_build_object('id',req.id,'status','withdrawn');
END $$;
REVOKE ALL ON FUNCTION public.request_withdraw(uuid,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_withdraw(uuid,text,integer) TO authenticated, service_role;

-- Owner edits an open request; a needs-info request returns to review.
CREATE OR REPLACE FUNCTION public.request_update(_id uuid, _payload jsonb, _expected_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $$
DECLARE req public.technology_requests; np jsonb;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.request_owner_eligible(auth.uid()) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.revision IS DISTINCT FROM _expected_revision THEN RAISE EXCEPTION 'This request was changed; reload and try again'; END IF;
 IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Only open requests can be edited'; END IF;
 np := public.request_payload_check(req.kind, req.item_id, _payload);
 UPDATE public.technology_requests SET payload=np, status='pending', updated_at=now(),
  conversation=conversation||jsonb_build_array(jsonb_build_object('author','requester','userId',auth.uid(),'action','edited','message','Request details updated','date',now())) WHERE id=req.id;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason) VALUES(req.id,req.round,req.stage,'edit',auth.uid(),'Request details updated');
 RETURN jsonb_build_object('id',req.id,'status','pending');
END $$;
REVOKE ALL ON FUNCTION public.request_update(uuid,jsonb,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_update(uuid,jsonb,integer) TO authenticated, service_role;

-- Apply: adds the "edit" kind (allowed descriptive fields only); other kinds unchanged.
CREATE OR REPLACE FUNCTION public.technology_request_apply(_id uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests; current_item jsonb; new_id text; cats jsonb; event jsonb;
BEGIN
 IF nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL
    AND coalesce((current_setting('request.jwt.claims', true)::jsonb)->>'role','') IN ('authenticated','anon')
    AND NOT (auth.uid() IS NOT NULL AND public.is_active_admin(auth.uid())) THEN
  RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.status IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Request must be approved before publishing'; END IF;
 IF req.published_at IS NOT NULL THEN RAISE EXCEPTION 'Request is already published'; END IF;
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
 IF req.kind='edit' THEN
  SELECT data INTO current_item FROM public.radar_items WHERE id=req.item_id FOR UPDATE;
  IF current_item IS NULL THEN RAISE EXCEPTION 'Technology no longer exists'; END IF;
  UPDATE public.radar_items SET data=current_item || (SELECT coalesce(jsonb_object_agg(k, v),'{}'::jsonb) FROM jsonb_each(req.payload->'changes') AS e(k,v) WHERE k IN ('description','rationale','whenToUse','teamsUsing') AND jsonb_typeof(v)='string'), updated_at=now() WHERE id=req.item_id;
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