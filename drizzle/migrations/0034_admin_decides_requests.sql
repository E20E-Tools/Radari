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
 is_admin := public.has_role(uid,'admin'); is_member := public.can_edit_items(uid); is_owner := req.user_id = uid;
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

COMMENT ON TABLE public.request_assignments IS 'DEPRECATED: committee review retired Oct 2026; admins decide requests directly';
COMMENT ON COLUMN public.governance_policy.quorum IS 'DEPRECATED: committee review retired Oct 2026';