-- Phase 1: close the direct request-application RPC and require eligible accounts on owner paths.

CREATE OR REPLACE FUNCTION public.request_owner_eligible(_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _uid IS NOT NULL AND public.r11_may_inspect(_uid)
     AND public.is_not_suspended(_uid)
     AND EXISTS (SELECT 1 FROM public.user_roles r
                 WHERE r.user_id = _uid AND public.session_policy_ok(_uid, r.role))
$function$;
REVOKE ALL ON FUNCTION public.request_owner_eligible(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_owner_eligible(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.technology_request_apply(_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests; current_item jsonb; new_id text; cats jsonb; event jsonb;
BEGIN
 -- Internal helper: only reachable through request_act (EXECUTE revoked from client roles).
 -- Defence in depth: refuse end-user sessions that are not active admins and any
 -- request that is not approved or was already applied.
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
REVOKE EXECUTE ON FUNCTION public.technology_request_apply(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.request_act(_id uuid, _action text, _reason text, _expected_revision integer DEFAULT NULL::integer, _assignee uuid DEFAULT NULL::uuid, _financial boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 uid uuid := auth.uid(); req public.technology_requests; p public.governance_policy;
 is_admin boolean; is_member boolean; is_owner boolean; why text := trim(coalesce(_reason,''));
 applied text;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _action IS NULL OR _action NOT IN ('comment','assign','set_financial','advance','approve','needs_info','reject','publish','reopen','attach') THEN RAISE EXCEPTION 'Invalid action'; END IF;
 IF length(why) > 5000 THEN RAISE EXCEPTION 'Reason is too long'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 SELECT * INTO p FROM public.governance_policy WHERE id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Governance policy is not configured'; END IF;
 is_admin := public.is_active_admin(uid); is_member := public.can_edit_items(uid);
 is_owner := req.user_id = uid AND public.request_owner_eligible(uid);
 IF NOT (is_member OR is_owner) THEN RAISE EXCEPTION 'Not allowed'; END IF;
 IF _action NOT IN ('comment','attach') AND _expected_revision IS DISTINCT FROM req.revision THEN
  RAISE EXCEPTION 'This request was changed by another reviewer; reload and try again';
 END IF;
 IF _action IN ('comment','needs_info','reject','publish','reopen') AND length(why)=0 THEN RAISE EXCEPTION 'A human-readable reason is required'; END IF;
 IF _action IN ('approve','needs_info','reject','publish') AND is_owner AND NOT p.allow_self_approval THEN
  RAISE EXCEPTION 'Requesters cannot review their own request';
 END IF;

 IF _action IN ('comment','attach') THEN
  NULL;
 ELSIF _action IN ('assign','advance','set_financial') THEN
  -- Committee review retired (Oct 2026): no reviewer assignment or stage steps.
  RAISE EXCEPTION 'Committee review has been retired; an admin decides requests directly';
 ELSIF _action='approve' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can approve requests'; END IF;
  IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Request is already decided'; END IF;
  UPDATE public.technology_requests SET status='approved', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','approved','message',coalesce(nullif(why,''),'Approved by admin'),'date',now())) WHERE id=req.id;
 ELSIF _action='needs_info' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can decide requests'; END IF;
  IF req.status<>'pending' OR req.stage='decided' THEN RAISE EXCEPTION 'Request is not under review'; END IF;
  UPDATE public.technology_requests SET status='needs_info', updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','needs_info','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='reject' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can decide requests'; END IF;
  IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Request is already decided'; END IF;
  UPDATE public.technology_requests SET status='rejected', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','rejected','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='publish' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can publish'; END IF;
  IF req.published_at IS NOT NULL THEN RAISE EXCEPTION 'Request is already published'; END IF;
  IF req.status<>'approved' THEN RAISE EXCEPTION 'Request must be approved before publishing'; END IF;
  applied := public.technology_request_apply(req.id);
  UPDATE public.technology_requests SET item_id=applied, published_at=now(), published_by=uid, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','published','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='reopen' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF NOT p.allow_reopen THEN RAISE EXCEPTION 'Reopening is disabled by policy'; END IF;
  IF req.status<>'rejected' THEN RAISE EXCEPTION 'Only rejected requests can be reopened'; END IF;
  UPDATE public.technology_requests SET status='pending', stage='triage', round=round+1, decided_at=NULL, stage_due_at=now()+make_interval(days=>coalesce((p.sla_days->>'triage')::int,2)), updated_at=now() WHERE id=req.id;
 END IF;

 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason,details)
  VALUES(req.id, CASE WHEN _action='reopen' THEN req.round+1 ELSE req.round END, req.stage, _action, uid, why,
   jsonb_strip_nulls(jsonb_build_object('item_id',applied)));

 IF _action IN ('approve','reject','publish','reopen','needs_info') THEN
  INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(uid,'technology_request_'||_action,req.id::text,left(why,1000));
 END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id;
 RETURN jsonb_build_object('id',req.id,'status',req.status,'stage',req.stage,'revision',req.revision,'item_id',req.item_id);
END $function$;


CREATE OR REPLACE FUNCTION public.can_access_request(_uid uuid, _id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT _uid IS NOT NULL AND public.r11_may_inspect(_uid)
    AND (public.can_edit_items(_uid)
         OR (public.request_owner_eligible(_uid)
             AND EXISTS (SELECT 1 FROM public.technology_requests WHERE id=_id AND user_id=_uid)))
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.r11_may_inspect(_uid) AND (
         public.is_active_admin(_uid)
      OR (public.can_edit_items(_uid) AND (
            NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid)
         OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid AND quadrant = _quadrant))));
$function$;

CREATE OR REPLACE FUNCTION public.reply_technology_request(_id uuid, _message text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.request_owner_eligible(auth.uid()) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
 IF length(coalesce(trim(_message),'')) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Reply is required'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.status<>'needs_info' THEN RAISE EXCEPTION 'This request is not awaiting information'; END IF;
 UPDATE public.technology_requests SET status='pending',updated_at=now(),conversation=conversation||jsonb_build_array(jsonb_build_object('author','requester','userId',auth.uid(),'action','reply','message',trim(_message),'date',now())) WHERE id=req.id;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason) VALUES(req.id,req.round,req.stage,'reply',auth.uid(),trim(_message));
END $function$;

CREATE OR REPLACE FUNCTION public.submit_technology_request(_kind text, _item_id text, _payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE rid uuid; current_item jsonb; cats jsonb;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.request_owner_eligible(auth.uid()) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
 IF _kind NOT IN ('add','move') OR _kind IS NULL THEN RAISE EXCEPTION 'Invalid request type'; END IF;
 IF jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR octet_length(_payload::text)>25000 THEN RAISE EXCEPTION 'Invalid request data'; END IF;
 IF coalesce(length(trim(_payload->>'requesterName')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'department')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'name')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'reason')),0) NOT BETWEEN 1 AND 5000 OR coalesce(length(trim(_payload->>'description')),0) NOT BETWEEN 1 AND 5000 OR coalesce(length(trim(_payload->>'opportunities')),0) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Required fields are missing or too long'; END IF;
 IF coalesce(_payload->>'ring','') NOT IN ('adopt','trial','assess','hold') THEN RAISE EXCEPTION 'Invalid ring'; END IF;
 SELECT value INTO cats FROM public.radar_config WHERE key='categories';
 IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(cats,'[]'::jsonb)) c WHERE c->>'id'=_payload->>'quadrant') THEN RAISE EXCEPTION 'Quadrant no longer exists'; END IF;
 IF _kind='move' THEN
  SELECT data INTO current_item FROM public.radar_items WHERE id=_item_id;
  IF current_item IS NULL THEN RAISE EXCEPTION 'Technology not found'; END IF;
  IF current_item->>'ring'=_payload->>'ring' THEN RAISE EXCEPTION 'Choose a different ring'; END IF;
  _payload := _payload || jsonb_build_object('fromRing',current_item->>'ring','name',current_item->>'name','quadrant',current_item->>'quadrant');
 ELSE _item_id:=NULL; END IF;
 INSERT INTO public.technology_requests(user_id,kind,item_id,payload) VALUES(auth.uid(),_kind,_item_id,_payload) RETURNING id INTO rid;
 RETURN rid;
END; $function$;
