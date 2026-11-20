-- Isolated request-workspace candidate only. Never install this fixture on a hosted database.
ALTER TABLE public.request_decisions DROP CONSTRAINT request_decisions_action_check;
ALTER TABLE public.request_decisions ADD CONSTRAINT request_decisions_action_check CHECK(action IN('comment','assign','set_financial','advance','approve','needs_info','reject','publish','reopen','attach','reply','draft_saved','security_approve'));
CREATE TABLE public.request_department_grants(user_id uuid NOT NULL, quadrant text NOT NULL, granted_by uuid NOT NULL, PRIMARY KEY(user_id,quadrant));
GRANT SELECT ON public.request_department_grants TO authenticated;
GRANT ALL ON public.request_department_grants TO service_role;
ALTER TABLE public.request_department_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_department_read ON public.request_department_grants FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.is_active_admin(auth.uid()));
CREATE TABLE public.request_security_grants(user_id uuid PRIMARY KEY,granted_by uuid NOT NULL);
GRANT SELECT ON public.request_security_grants TO authenticated;
GRANT ALL ON public.request_security_grants TO service_role;
ALTER TABLE public.request_security_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_security_read ON public.request_security_grants FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.is_active_admin(auth.uid()));
CREATE FUNCTION public.request_workspace_grant(_user uuid,_quadrants text[],_security boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 PERFORM public.feature_require_operation('requests');
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admin_only'; END IF;
 IF _user IS NULL OR _quadrants IS NULL OR _security IS NULL OR NOT public.is_role_holder(_user) THEN RAISE EXCEPTION 'invalid_user'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(_quadrants) q WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c WHERE c->>'id'=q)) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
 DELETE FROM public.request_department_grants WHERE user_id=_user;
 INSERT INTO public.request_department_grants SELECT _user,q,auth.uid() FROM (SELECT DISTINCT unnest(_quadrants) q) x;
 IF _security THEN INSERT INTO public.request_security_grants VALUES(_user,auth.uid()) ON CONFLICT DO NOTHING; ELSE DELETE FROM public.request_security_grants WHERE user_id=_user; END IF;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'request.permissions',_user::text,array_to_string(_quadrants,','));
END $$;
REVOKE ALL ON FUNCTION public.request_workspace_grant(uuid,text[],boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_workspace_grant(uuid,text[],boolean) TO authenticated;
CREATE FUNCTION public.request_workspace_grants(_user uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 PERFORM public.feature_require_operation('requests');
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admin_only'; END IF;
 RETURN jsonb_build_object('quadrants',coalesce((SELECT jsonb_agg(quadrant) FROM public.request_department_grants WHERE user_id=_user),'[]'),'security',EXISTS(SELECT 1 FROM public.request_security_grants WHERE user_id=_user));
END $$;
REVOKE ALL ON FUNCTION public.request_workspace_grants(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_workspace_grants(uuid) TO authenticated;
CREATE TABLE public.request_workflow_state(request_id uuid PRIMARY KEY REFERENCES public.technology_requests(id), base_revision integer, admin_actor uuid, admin_revision integer, security_actor uuid, security_revision integer);
GRANT SELECT ON public.request_workflow_state TO authenticated;
GRANT ALL ON public.request_workflow_state TO service_role;
ALTER TABLE public.request_workflow_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_state_read ON public.request_workflow_state FOR SELECT TO authenticated USING(public.can_access_request(auth.uid(),request_id));

-- Fixed-purpose private checks: never expose another account's roles through client RPCs.
CREATE FUNCTION public.request_actor_active(_uid uuid,_admin boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id WHERE r.user_id=_uid AND (NOT _admin OR r.role='admin') AND (u.banned_until IS NULL OR u.banned_until<=now()) AND public.session_policy_ok(_uid,r.role))
$$;
REVOKE ALL ON FUNCTION public.request_actor_active(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.request_department_allowed(_uid uuid,_q text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.request_actor_active(_uid) AND (public.request_actor_active(_uid,true) OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_uid AND role='editor') OR EXISTS(SELECT 1 FROM public.request_department_grants WHERE user_id=_uid AND quadrant=_q))
$$;
CREATE FUNCTION public.request_item_allowed(_uid uuid,_item text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.radar_items i LEFT JOIN public.technology_stewardship s ON s.item_id=i.id WHERE i.id=_item AND public.request_actor_active(_uid) AND (public.request_department_allowed(_uid,i.data->>'quadrant') OR s.owner_user_id=_uid))
$$;
REVOKE ALL ON FUNCTION public.request_department_allowed(uuid,text),public.request_item_allowed(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_department_allowed(uuid,text),public.request_item_allowed(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.can_access_request(_uid uuid,_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.is_role_holder(_uid) AND EXISTS(SELECT 1 FROM public.technology_requests r WHERE r.id=_id AND (r.user_id=_uid OR public.request_department_allowed(_uid,r.payload->>'quadrant') OR (r.payload->>'workflow'='v2' AND r.stage='security' AND EXISTS(SELECT 1 FROM public.request_security_grants WHERE user_id=_uid))))
$$;
-- Replace only the access policies in this disposable schema; preserve the restrictive service gate.
DROP POLICY IF EXISTS "Owners and admins read requests" ON public.technology_requests;
DROP POLICY IF EXISTS "Committee members read requests" ON public.technology_requests;
CREATE POLICY request_workspace_read ON public.technology_requests FOR SELECT TO authenticated USING(public.can_access_request(auth.uid(),id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON public.technology_requests FROM authenticated,anon;

CREATE FUNCTION public.request_workspace_access() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid:=auth.uid(); BEGIN
 PERFORM public.feature_require_operation('requests');
 IF uid IS NULL THEN RAISE EXCEPTION 'not_authorized'; END IF;
 RETURN jsonb_build_object('installed',true,'admin',public.is_active_admin(uid),'staff',public.is_active_admin(uid) OR public.has_role(uid,'editor'),'cybersecurity',EXISTS(SELECT 1 FROM public.request_security_grants WHERE user_id=uid) AND public.is_role_holder(uid),
 'quadrants',coalesce((SELECT jsonb_agg(c->>'id') FROM jsonb_array_elements(coalesce((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c WHERE public.request_department_allowed(uid,c->>'id')),'[]'),
 'editableItems',coalesce((SELECT jsonb_agg(id) FROM public.radar_items WHERE public.request_item_allowed(uid,id)),'[]'));
END $$;

CREATE FUNCTION public.request_workspace_validate(_item jsonb,_base jsonb,_created date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE baseline date; BEGIN
 PERFORM public.radar_validate_item_fields(_item);
 IF octet_length(_item::text)>65536 OR EXISTS(SELECT 1 FROM jsonb_object_keys(_item) k WHERE k NOT IN('id','name','nameAr','quadrant','ring','status','tags','badge','badgeAr','description','descriptionAr','rationale','rationaleAr','history','pos','recommendedAlternative','whenToUse','whenNotToUse','techChampion','teamsUsing','license','securityStatus','nextReviewDate','documentationUrl','adrUrl','strategyObjective')) THEN RAISE EXCEPTION 'invalid_item_fields'; END IF;
 IF _item ? 'strategyObjective' AND (jsonb_typeof(_item->'strategyObjective')<>'string' OR length(_item->>'strategyObjective')>2000) THEN RAISE EXCEPTION 'invalid_strategy_objective'; END IF;
 IF jsonb_typeof(_item) IS DISTINCT FROM 'object' OR coalesce(trim(_item->>'name'),'')='' OR public.ring_rank(_item->>'ring') IS NULL THEN RAISE EXCEPTION 'invalid_item'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c WHERE c->>'id'=_item->>'quadrant') THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
 IF _item->>'license' NOT IN ('Commercial','Opensource') OR _item->>'license' IS NULL THEN RAISE EXCEPTION 'invalid_license'; END IF;
 IF coalesce(_item->>'securityStatus','') IS DISTINCT FROM coalesce(_base->>'securityStatus','') THEN RAISE EXCEPTION 'security_field_locked'; END IF;
 IF coalesce(_item->>'nextReviewDate','')<>'' THEN
  SELECT coalesce(last_reviewed,_created) INTO baseline FROM public.technology_stewardship WHERE item_id=_base->>'id';
  baseline:=coalesce(baseline,_created);
  IF (_item->>'nextReviewDate')::date>(baseline+interval '6 months')::date THEN RAISE EXCEPTION 'review_exceeds_six_months'; END IF;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.request_workspace_validate(jsonb,jsonb,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_workspace_validate(jsonb,jsonb,date) TO service_role;

CREATE FUNCTION public.request_workspace_save(_id uuid,_revision integer,_item_id text,_item jsonb,_name text,_opportunities text,_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid:=auth.uid(); old public.technology_requests; base public.radar_items; rid uuid; p jsonb; why text:=trim(coalesce(_reason,'')); BEGIN
 PERFORM public.feature_require_operation('requests');
 IF uid IS NULL OR NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized'; END IF;
 IF _id IS NOT NULL THEN
  SELECT * INTO old FROM public.technology_requests WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_access_request(uid,_id) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  IF old.payload->>'workflow' IS DISTINCT FROM 'v2' OR old.published_at IS NOT NULL OR old.status='rejected' THEN RAISE EXCEPTION 'request_closed'; END IF;
  IF _revision IS DISTINCT FROM old.revision THEN RAISE EXCEPTION 'stale_revision'; END IF;
  IF _item_id IS DISTINCT FROM old.item_id THEN RAISE EXCEPTION 'identity_locked'; END IF;
  IF NOT (public.is_active_admin(uid) OR public.has_role(uid,'editor') OR old.user_id=uid OR public.request_department_allowed(uid,old.payload->>'quadrant')) THEN RAISE EXCEPTION 'not_authorized'; END IF;
 END IF;
 IF _item_id IS NOT NULL THEN
  SELECT * INTO base FROM public.radar_items WHERE id=_item_id FOR UPDATE;
  IF NOT FOUND OR NOT public.request_item_allowed(uid,_item_id) THEN RAISE EXCEPTION 'item_not_allowed'; END IF;
 END IF;
 IF NOT public.request_department_allowed(uid,_item->>'quadrant') AND NOT (_item_id IS NOT NULL AND _item->>'quadrant'=base.data->>'quadrant' AND public.request_item_allowed(uid,_item_id)) THEN RAISE EXCEPTION 'quadrant_not_allowed'; END IF;
 IF _item IS NULL OR length(why)<3 OR length(why)>300 OR length(trim(coalesce(_name,''))) NOT BETWEEN 1 AND 150 OR length(trim(coalesce(_opportunities,''))) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'invalid_request'; END IF;
 PERFORM public.request_workspace_validate(_item,coalesce(base.data,'{}'),coalesce(old.created_at::date,current_date));
 rid:=coalesce(_id,gen_random_uuid());
 p:=jsonb_build_object('workflow','v2','name',_item->>'name','requesterName',_name,'department',_item->>'teamsUsing','quadrant',_item->>'quadrant','ring',_item->>'ring','fromRing',base.data->>'ring','description',_item->>'description','opportunities',_opportunities,'reason',why,'item',_item||jsonb_build_object('id',coalesce(_item_id,'request-'||rid::text)));
 IF _id IS NULL THEN
  INSERT INTO public.technology_requests(id,user_id,kind,item_id,payload) VALUES(rid,uid,CASE WHEN _item_id IS NULL THEN 'add' ELSE 'move' END,_item_id,p);
  INSERT INTO public.request_workflow_state(request_id,base_revision) VALUES(rid,base.revision);
 ELSE
  UPDATE public.technology_requests SET payload=p,status='pending',stage='triage',decided_at=NULL,updated_at=now(),conversation=conversation||jsonb_build_array(jsonb_build_object('author','requester','userId',uid,'action','edited','message',why,'date',now())) WHERE id=rid;
  UPDATE public.request_workflow_state SET admin_actor=NULL,admin_revision=NULL,security_actor=NULL,security_revision=NULL,base_revision=base.revision WHERE request_id=rid;
 END IF;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason,details) SELECT rid,round,stage,'draft_saved',uid,why,jsonb_build_object('revision',revision) FROM public.technology_requests WHERE id=rid;
 RETURN rid;
END $$;

-- Capability rows are private, transaction-bound and compare exact OLD/NEW data.
CREATE TABLE public.request_application_receipts(transaction_id bigint,actor uuid,item_id text,old_data jsonb,new_data jsonb,PRIMARY KEY(transaction_id,actor,item_id));
GRANT ALL ON public.request_application_receipts TO service_role;
ALTER TABLE public.request_application_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_application_receipts FROM anon,authenticated;
CREATE OR REPLACE FUNCTION public.radar_items_quadrant_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid:=auth.uid(); BEGIN
 IF uid IS NULL THEN RETURN coalesce(NEW,OLD); END IF;
 IF TG_OP IN('INSERT','UPDATE') AND EXISTS(SELECT 1 FROM public.request_application_receipts WHERE transaction_id=txid_current() AND actor=uid AND item_id=NEW.id AND new_data=NEW.data AND old_data IS NOT DISTINCT FROM (CASE WHEN TG_OP='UPDATE' THEN OLD.data ELSE NULL END)) THEN RETURN NEW; END IF;
 IF TG_OP IN('UPDATE','DELETE') AND NOT public.can_edit_quadrant(uid,OLD.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed'; END IF;
 IF TG_OP IN('INSERT','UPDATE') AND NOT public.can_edit_quadrant(uid,NEW.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed'; END IF;
 RETURN coalesce(NEW,OLD);
END $$;
CREATE FUNCTION public.request_workspace_apply(_id uuid,_revision integer,_action text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.technology_requests;s public.request_workflow_state;b public.radar_items;d jsonb;rev integer;uid uuid:=auth.uid();moved boolean;note text;src text:=current_setting('radar.source',true);why text:=current_setting('radar.reason',true);link text:=current_setting('radar.request_id',true); BEGIN
 PERFORM public.feature_require_operation('requests');
 IF NOT public.request_actor_active(uid) THEN RAISE EXCEPTION 'not_authorized'; END IF;
 SELECT * INTO r FROM public.technology_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR r.payload->>'workflow' IS DISTINCT FROM 'v2' OR r.published_at IS NOT NULL OR r.revision IS DISTINCT FROM _revision OR r.status<>'pending' THEN RAISE EXCEPTION 'invalid_application'; END IF;
 SELECT * INTO s FROM public.request_workflow_state WHERE request_id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'workflow_state_missing'; END IF;
 IF _action='security_approve' THEN
  IF r.stage<>'security' OR r.payload->>'ring'<>'adopt' OR s.admin_revision IS DISTINCT FROM r.revision OR NOT public.request_actor_active(s.admin_actor,true) OR NOT EXISTS(SELECT 1 FROM public.request_security_grants WHERE user_id=uid) THEN RAISE EXCEPTION 'security_approval_required'; END IF;
 ELSIF _action='approve' THEN
  IF NOT public.request_actor_active(uid,true) OR r.stage<>'triage' OR r.payload->>'ring'='adopt' THEN RAISE EXCEPTION 'admin_only'; END IF;
 ELSE RAISE EXCEPTION 'invalid_action'; END IF;
 IF r.item_id IS NOT NULL THEN
  SELECT * INTO b FROM public.radar_items WHERE id=r.item_id FOR UPDATE;
  IF NOT FOUND OR b.revision IS DISTINCT FROM s.base_revision THEN RAISE EXCEPTION 'stale_technology'; END IF;
 END IF;
 IF NOT public.request_department_allowed(r.user_id,r.payload->>'quadrant') AND NOT (r.item_id IS NOT NULL AND r.payload->>'quadrant'=b.data->>'quadrant' AND public.request_item_allowed(r.user_id,r.item_id)) THEN RAISE EXCEPTION 'requester_access_revoked'; END IF;
 d:=coalesce(b.data,'{}')||((r.payload->'item')-'history'-'status'-'pos');
 IF d->>'id' IS DISTINCT FROM coalesce(r.item_id,'request-'||r.id::text) THEN RAISE EXCEPTION 'identity_locked'; END IF;
 PERFORM public.request_workspace_validate(d,coalesce(b.data,'{}'),r.created_at::date);
 IF _action='security_approve' THEN d:=d||jsonb_build_object('securityStatus','Approved'); END IF;
 note:=r.payload->>'reason';moved:=r.item_id IS NOT NULL AND (d->>'ring' IS DISTINCT FROM b.data->>'ring' OR d->>'quadrant' IS DISTINCT FROM b.data->>'quadrant');
 d:=d||jsonb_build_object('status',CASE WHEN r.item_id IS NULL THEN 'new' WHEN d->>'ring' IS DISTINCT FROM b.data->>'ring' THEN CASE WHEN public.ring_rank(d->>'ring')<public.ring_rank(b.data->>'ring') THEN 'moved-in' ELSE 'moved-out' END ELSE coalesce(b.data->>'status','no-change') END,'history',coalesce(b.data->'history','[]')||CASE WHEN r.item_id IS NULL OR moved THEN jsonb_build_array(jsonb_build_object('date',current_date,'ring',d->>'ring','note',note,'noteAr','')) ELSE '[]'::jsonb END);
 IF NOT moved AND b.data ? 'pos' THEN d:=d||jsonb_build_object('pos',b.data->'pos'); END IF;
 PERFORM public.radar_validate_item_fields(d);
 INSERT INTO public.request_application_receipts VALUES(txid_current(),uid,d->>'id',b.data,d);
 PERFORM set_config('radar.source','manage',true);PERFORM set_config('radar.reason',note,true);PERFORM set_config('radar.request_id',_id::text,true);
 IF r.item_id IS NULL THEN INSERT INTO public.radar_items(id,data,sort) VALUES(d->>'id',d,coalesce((SELECT max(sort)+1 FROM public.radar_items),0)) RETURNING revision INTO rev;
 ELSE UPDATE public.radar_items SET data=d,updated_at=now() WHERE id=r.item_id RETURNING revision INTO rev; END IF;
 DELETE FROM public.request_application_receipts WHERE transaction_id=txid_current() AND actor=uid AND item_id=d->>'id';
 PERFORM set_config('radar.source',coalesce(src,''),true);PERFORM set_config('radar.reason',coalesce(why,''),true);PERFORM set_config('radar.request_id',coalesce(link,''),true);
 RETURN jsonb_build_object('id',d->>'id','revision',rev,'item',d);
END $$;
REVOKE ALL ON FUNCTION public.request_workspace_apply(uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.request_workspace_decide(_id uuid,_revision integer,_action text,_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid:=auth.uid(); r public.technology_requests; s public.request_workflow_state; base public.radar_items; p jsonb; res jsonb; admin boolean:=public.is_active_admin(uid); actor uuid; BEGIN
 PERFORM public.feature_require_operation('requests');
 IF uid IS NULL OR NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized'; END IF;
 SELECT * INTO r FROM public.technology_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR NOT public.can_access_request(uid,_id) THEN RAISE EXCEPTION 'not_authorized'; END IF;
 IF r.payload->>'workflow' IS DISTINCT FROM 'v2' OR r.published_at IS NOT NULL OR r.status='rejected' THEN RAISE EXCEPTION 'request_closed'; END IF;
 IF _revision IS DISTINCT FROM r.revision THEN RAISE EXCEPTION 'stale_revision'; END IF;
 IF length(trim(coalesce(_reason,''))) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'reason_required'; END IF;
 IF _action NOT IN ('approve','security_approve','reject','needs_info') OR _action IS NULL THEN RAISE EXCEPTION 'invalid_action'; END IF;
 IF _action<>'security_approve' AND NOT admin THEN RAISE EXCEPTION 'admin_only'; END IF;
 IF r.user_id=uid AND _action<>'security_approve' AND NOT coalesce((SELECT allow_self_approval FROM public.governance_policy WHERE id),false) THEN RAISE EXCEPTION 'self_review_disabled'; END IF;
 SELECT * INTO s FROM public.request_workflow_state WHERE request_id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'workflow_state_missing'; END IF;
 IF r.item_id IS NOT NULL THEN
  SELECT * INTO base FROM public.radar_items WHERE id=r.item_id FOR UPDATE;
  IF NOT FOUND OR base.revision IS DISTINCT FROM s.base_revision THEN RAISE EXCEPTION 'stale_technology'; END IF;
 END IF;
 IF NOT public.request_department_allowed(r.user_id,r.payload->>'quadrant') AND NOT (r.item_id IS NOT NULL AND r.payload->>'quadrant'=base.data->>'quadrant' AND public.request_item_allowed(r.user_id,r.item_id)) THEN RAISE EXCEPTION 'requester_access_revoked'; END IF;
 IF _action='approve' AND (r.status<>'pending' OR r.stage<>'triage') THEN RAISE EXCEPTION 'invalid_transition'; END IF;
 IF _action='security_approve' THEN
  IF r.stage<>'security' OR r.status<>'pending' OR r.payload->>'ring'<>'adopt' OR s.admin_revision IS DISTINCT FROM r.revision OR NOT public.request_actor_active(s.admin_actor,true) OR NOT EXISTS(SELECT 1 FROM public.request_security_grants WHERE user_id=uid) THEN RAISE EXCEPTION 'security_approval_required'; END IF;
 ELSIF _action='approve' AND r.stage='security' THEN RAISE EXCEPTION 'security_approval_required'; END IF;
 IF _action='approve' AND r.payload->>'ring'='adopt' THEN
  UPDATE public.technology_requests SET status='pending',stage='security',updated_at=now() WHERE id=_id RETURNING * INTO r;
  UPDATE public.request_workflow_state SET admin_actor=uid,admin_revision=r.revision,security_actor=NULL,security_revision=NULL WHERE request_id=_id;
 ELSIF _action IN ('approve','security_approve') THEN
  p:=r.payload->'item';
  PERFORM public.request_workspace_validate(p,coalesce(base.data,'{}'),r.created_at::date);
  IF _action='security_approve' THEN p:=p||jsonb_build_object('securityStatus','Approved'); END IF;
  actor:=CASE WHEN _action='security_approve' THEN s.admin_actor ELSE uid END;
  res:=public.request_workspace_apply(_id,_revision,_action);
  UPDATE public.technology_requests SET item_id=p->>'id',status='approved',stage='decided',decided_at=now(),published_at=now(),published_by=uid,updated_at=now() WHERE id=_id RETURNING * INTO r;
  UPDATE public.request_workflow_state SET admin_actor=actor,admin_revision=coalesce(admin_revision,_revision),security_actor=CASE WHEN _action='security_approve' THEN uid END,security_revision=CASE WHEN _action='security_approve' THEN _revision END WHERE request_id=_id;
 ELSE
  UPDATE public.technology_requests SET status=CASE WHEN _action='reject' THEN 'rejected' ELSE 'needs_info' END,stage=CASE WHEN _action='reject' THEN 'decided' ELSE 'triage' END,updated_at=now(),conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action',_action,'message',_reason,'date',now())) WHERE id=_id RETURNING * INTO r;
  UPDATE public.request_workflow_state SET admin_actor=NULL,admin_revision=NULL,security_actor=NULL,security_revision=NULL WHERE request_id=_id;
 END IF;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason,details) VALUES(_id,r.round,r.stage,_action,uid,_reason,jsonb_build_object('revision',r.revision,'applied',res));
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(uid,'request.workspace.'||_action,_id::text,left(_reason,1000));
 RETURN jsonb_build_object('id',r.id,'revision',r.revision,'status',r.status,'stage',r.stage,'item_id',r.item_id);
END $$;
REVOKE ALL ON FUNCTION public.request_workspace_access(),public.request_workspace_save(uuid,integer,text,jsonb,text,text,text),public.request_workspace_decide(uuid,integer,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_workspace_access(),public.request_workspace_save(uuid,integer,text,jsonb,text,text,text),public.request_workspace_decide(uuid,integer,text,text) TO authenticated;

-- Candidate requests must never reach legacy apply/decision entry points.
ALTER FUNCTION public.request_act(uuid,text,text,integer,uuid,boolean) RENAME TO request_act_baseline;
CREATE FUNCTION public.request_act(_id uuid,_action text,_reason text,_expected_revision integer DEFAULT NULL,_assignee uuid DEFAULT NULL,_financial boolean DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.technology_requests WHERE id=_id AND payload->>'workflow'='v2') THEN RAISE EXCEPTION 'versioned_workflow_required'; END IF;
 RETURN public.request_act_baseline(_id,_action,_reason,_expected_revision,_assignee,_financial);
END $$;
REVOKE ALL ON FUNCTION public.request_act_baseline(uuid,text,text,integer,uuid,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.request_act(uuid,text,text,integer,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_act(uuid,text,text,integer,uuid,boolean) TO authenticated,service_role;
ALTER FUNCTION public.technology_request_apply(uuid) RENAME TO technology_request_apply_baseline;
CREATE FUNCTION public.technology_request_apply(_id uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.technology_requests WHERE id=_id AND payload->>'workflow'='v2') THEN RAISE EXCEPTION 'versioned_workflow_required'; END IF;
 RETURN public.technology_request_apply_baseline(_id);
END $$;
REVOKE ALL ON FUNCTION public.technology_request_apply_baseline(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.technology_request_apply(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.technology_request_apply(uuid) TO service_role;

-- Retain historical requests, but never accept new submissions through the old unscoped RPC.
CREATE OR REPLACE FUNCTION public.submit_technology_request(_kind text,_item_id text,_payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 PERFORM public.feature_require_operation('requests');
 RAISE EXCEPTION 'versioned_workflow_required';
END $$;
REVOKE ALL ON FUNCTION public.submit_technology_request(text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.submit_technology_request(text,text,jsonb) TO authenticated,service_role;