-- Restore the missing approval-rules row and make reviewer checks fail closed.
INSERT INTO public.governance_policy(id) VALUES (true) ON CONFLICT (id) DO NOTHING;
CREATE OR REPLACE FUNCTION public.request_act(_id uuid, _action text, _reason text, _expected_revision integer DEFAULT NULL::integer, _assignee uuid DEFAULT NULL::uuid, _financial boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 uid uuid := auth.uid(); req public.technology_requests; p public.governance_policy;
 is_admin boolean; is_member boolean; is_owner boolean; assigned uuid; why text := trim(coalesce(_reason,''));
 nxt text; votes integer; applied text; next_status text; next_stage text;
BEGIN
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
 IF _action IN ('comment','advance','needs_info','reject','publish','reopen') AND length(why)=0 THEN RAISE EXCEPTION 'A human-readable reason is required'; END IF;
 IF _action IN ('advance','approve','needs_info','reject','publish') AND is_owner AND NOT p.allow_self_approval THEN
  RAISE EXCEPTION 'Requesters cannot review their own request';
 END IF;
 SELECT reviewer_id INTO assigned FROM public.request_assignments WHERE request_id=req.id AND stage=req.stage;

 IF _action IN ('comment','attach') THEN
  NULL;
 ELSIF _action='assign' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Request is closed'; END IF;
  IF _assignee IS NULL OR NOT public.can_edit_items(_assignee) THEN RAISE EXCEPTION 'Reviewer must be an editor or admin'; END IF;
  IF _assignee=req.user_id AND NOT p.allow_self_approval THEN RAISE EXCEPTION 'Requesters cannot review their own request'; END IF;
  INSERT INTO public.request_assignments(request_id,stage,reviewer_id,assigned_by) VALUES(req.id,req.stage,_assignee,uid)
   ON CONFLICT (request_id,stage) DO UPDATE SET reviewer_id=EXCLUDED.reviewer_id, assigned_by=EXCLUDED.assigned_by, assigned_at=now();
  UPDATE public.technology_requests SET updated_at=now() WHERE id=req.id;
 ELSIF _action='set_financial' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF req.stage IN ('financial','committee','decided') THEN RAISE EXCEPTION 'Too late to change the financial review'; END IF;
  UPDATE public.technology_requests SET financial_required=coalesce(_financial,false), updated_at=now() WHERE id=req.id;
 ELSIF _action='advance' THEN
  IF req.status<>'pending' OR req.stage NOT IN ('triage','architecture','security','financial') THEN RAISE EXCEPTION 'This stage cannot be advanced now'; END IF;
  IF NOT (is_admin OR coalesce(assigned=uid,false)) THEN RAISE EXCEPTION 'Only the assigned reviewer or an admin can complete this stage'; END IF;
  nxt := public.governance_next_stage(req.stage, req.financial_required);
  UPDATE public.technology_requests SET stage=nxt, stage_due_at=now()+make_interval(days=>coalesce((p.sla_days->>nxt)::int,5)), updated_at=now() WHERE id=req.id;
 ELSIF _action='approve' THEN
  IF req.status<>'pending' OR req.stage<>'committee' THEN RAISE EXCEPTION 'Committee voting is not open for this request'; END IF;
  IF NOT is_member THEN RAISE EXCEPTION 'Committee members only'; END IF;
  IF EXISTS(SELECT 1 FROM public.request_decisions WHERE request_id=req.id AND round=req.round AND stage='committee' AND action='approve' AND actor_id=uid) THEN RAISE EXCEPTION 'You already approved this request'; END IF;
 ELSIF _action='needs_info' THEN
  IF req.status<>'pending' OR req.stage='decided' THEN RAISE EXCEPTION 'Request is not under review'; END IF;
  IF NOT (is_admin OR coalesce(assigned=uid,false) OR (req.stage='committee' AND is_member)) THEN RAISE EXCEPTION 'Not allowed at this stage'; END IF;
  UPDATE public.technology_requests SET status='needs_info', updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','needs_info','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='reject' THEN
  IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Request is already decided'; END IF;
  IF NOT (is_admin OR coalesce(assigned=uid,false) OR (req.stage='committee' AND is_member)) THEN RAISE EXCEPTION 'Not allowed at this stage'; END IF;
  UPDATE public.technology_requests SET status='rejected', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','rejected','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='publish' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can publish'; END IF;
  IF req.published_at IS NOT NULL THEN RAISE EXCEPTION 'Request is already published'; END IF;
  IF req.status<>'approved' THEN RAISE EXCEPTION 'Request must be approved by the committee before publishing'; END IF;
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
   jsonb_strip_nulls(jsonb_build_object('assignee',_assignee,'financial',CASE WHEN _action='set_financial' THEN _financial END,'next_stage',nxt,'item_id',applied)));

 IF _action='approve' THEN
  SELECT count(DISTINCT actor_id) INTO votes FROM public.request_decisions WHERE request_id=req.id AND round=req.round AND stage='committee' AND action='approve';
  IF votes >= p.quorum THEN
   UPDATE public.technology_requests SET status='approved', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','approved','message',coalesce(nullif(why,''),'Committee quorum reached'),'date',now())) WHERE id=req.id;
  ELSE
   UPDATE public.technology_requests SET updated_at=now() WHERE id=req.id;
  END IF;
 END IF;

 IF _action IN ('approve','reject','publish','reopen','needs_info','advance','assign') THEN
  INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(uid,'technology_request_'||_action,req.id::text,left(why,1000));
 END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id;
 RETURN jsonb_build_object('id',req.id,'status',req.status,'stage',req.stage,'revision',req.revision,'votes',coalesce(votes,0),'quorum',p.quorum,'item_id',req.item_id);
END $function$;