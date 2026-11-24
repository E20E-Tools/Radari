-- R03 admin approval for account actions (owner-approved 24 Nov 2026), installed with external
-- account execution switched OFF (admin_identity_rollout.execution_enabled = false). Effect now:
-- demoting an admin needs a request approved by a third admin; credential decisions are audited.
-- Rehearsed: 71 + 7 + 12 tests on today's schema. No account is changed by this migration.
CREATE TABLE public.admin_account_action_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 target_user uuid NOT NULL,
 requested_by uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('demote','suspend','delete')),
 new_role public.app_role,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','applying','completed','failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
 decided_by uuid,
 decided_at timestamptz,
 CHECK (target_user <> requested_by),
 CHECK ((action='demote' AND new_role IS NOT NULL AND new_role IN ('editor','viewer')) OR (action<>'demote' AND new_role IS NULL))
);
GRANT SELECT ON public.admin_account_action_requests TO authenticated;
GRANT ALL ON public.admin_account_action_requests TO service_role;
ALTER TABLE public.admin_account_action_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY active_admin_read ON public.admin_account_action_requests FOR SELECT TO authenticated USING(public.is_active_admin(auth.uid()));

CREATE FUNCTION public.admin_recent_role(_target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_target AND role='admin')
 OR EXISTS(SELECT 1 FROM public.admin_bootstrap WHERE user_id=_target)
 OR EXISTS(SELECT 1 FROM public.admin_activity WHERE target=_target::text
   AND action IN ('role_update','role_delete') AND details ~ '^admin( ->|$)'
   AND created_at >= now()-interval '7 days')
$$;
REVOKE ALL ON FUNCTION public.admin_recent_role(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recent_role(uuid) TO service_role;

CREATE FUNCTION public.admin_account_action_request(_target uuid,_action text,_role public.app_role DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result uuid;
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF _action IS NULL OR _action NOT IN ('demote','suspend','delete') OR
    (_action='demote' AND (_role IS NULL OR _role NOT IN ('editor','viewer'))) OR
    (_action<>'demote' AND _role IS NOT NULL) THEN RAISE EXCEPTION 'invalid_action'; END IF;
 IF auth.uid()=_target THEN RAISE EXCEPTION 'self'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=_target) THEN RAISE EXCEPTION 'not_found'; END IF;
 IF NOT public.admin_recent_role(_target) THEN RAISE EXCEPTION 'not_admin_target'; END IF;
 IF EXISTS(SELECT 1 FROM public.admin_account_action_requests WHERE target_user=_target AND status IN ('pending','approved','applying','failed') AND expires_at>now()) THEN RAISE EXCEPTION 'request_exists'; END IF;
 PERFORM public.assert_admin_removable(_target);
 INSERT INTO public.admin_account_action_requests(target_user,requested_by,action,new_role)
 VALUES(_target,auth.uid(),_action,_role) RETURNING id INTO result;
 PERFORM public.audit_record(auth.uid(),'user.action_request',_target::text,'success','pending ' || _action);
 RETURN result;
END $$;

-- Staged deployment boundary: the current published server still has direct Auth
-- paths. Never enable external execution until every caller has been deployed.
CREATE TABLE public.admin_identity_rollout (
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 execution_enabled boolean NOT NULL DEFAULT false
);
GRANT ALL ON public.admin_identity_rollout TO service_role;
ALTER TABLE public.admin_identity_rollout ENABLE ROW LEVEL SECURITY;
INSERT INTO public.admin_identity_rollout(id,execution_enabled) VALUES(true,false);

-- Operational token/lease data is never readable by authenticated accounts.
CREATE TABLE public.admin_identity_executions (
 request_id uuid PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('account','credential')),
 target_user uuid NOT NULL,
 actor uuid NOT NULL,
 token uuid NOT NULL DEFAULT gen_random_uuid(),
 state text NOT NULL DEFAULT 'applying' CHECK(state IN ('applying','failed','completed')),
 started_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 attempts integer NOT NULL DEFAULT 1,
 dispatched_at timestamptz,
 reconciliation_hold boolean NOT NULL DEFAULT false,
 failure_code text,
 CHECK(failure_code IS NULL OR failure_code IN ('apply_failed','sessions_failed','email_failed','uncertain'))
);
GRANT ALL ON public.admin_identity_executions TO service_role;
ALTER TABLE public.admin_identity_executions ENABLE ROW LEVEL SECURITY;

-- A reservation survives failure/timeout. Do not steal expired work: an Auth
-- request may still be in flight. The same approver must reconcile/retry it.
CREATE FUNCTION public.admin_identity_claim(_id uuid,_actor uuid,_kind text,_retry boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE a public.admin_account_action_requests; c public.admin_credential_requests;
 j public.admin_identity_executions; target uuid; requester uuid; deadline timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF _retry IS NULL THEN RAISE EXCEPTION 'invalid_retry'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admin_identity_rollout WHERE id AND execution_enabled) THEN RAISE EXCEPTION 'rollout_disabled'; END IF;
 IF NOT public.is_active_admin(_actor) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF _kind='account' THEN
  SELECT * INTO a FROM public.admin_account_action_requests WHERE id=_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  -- Deletion is deliberately never executed by R03, including after approval.
  IF a.action='delete' THEN RAISE EXCEPTION 'deletion_disabled'; END IF;
  IF a.action<>'suspend' THEN RAISE EXCEPTION 'invalid_action'; END IF;
  IF a.status NOT IN ('approved','applying','failed','completed') OR a.decided_by<>_actor THEN RAISE EXCEPTION 'not_approved'; END IF;
  target:=a.target_user; requester:=a.requested_by; deadline:=a.expires_at;
 ELSIF _kind='credential' THEN
  SELECT * INTO c FROM public.admin_credential_requests WHERE id=_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF c.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'not_pending'; END IF;
  IF c.status='approved' AND c.decided_by<>_actor THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  target:=c.target_user; requester:=c.requested_by; deadline:=c.expires_at;
 ELSE RAISE EXCEPTION 'invalid_kind'; END IF;
 IF _actor IN (target,requester) THEN RAISE EXCEPTION 'self'; END IF;
 IF NOT public.is_active_admin(requester) THEN RAISE EXCEPTION 'requester_inactive'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=target) THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _kind='account' AND NOT public.admin_recent_role(target) THEN RAISE EXCEPTION 'target_changed'; END IF;
 SELECT * INTO j FROM public.admin_identity_executions WHERE request_id=_id FOR UPDATE;
 IF FOUND AND j.state='completed' THEN RETURN jsonb_build_object('completed',true); END IF;
 IF deadline<=now() THEN RAISE EXCEPTION 'expired'; END IF;
 IF FOUND THEN
  IF j.kind<>_kind OR j.actor<>_actor THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF NOT _retry OR j.state<>'failed' THEN RAISE EXCEPTION 'in_progress'; END IF;
  IF j.failure_code='uncertain' OR j.dispatched_at IS NOT NULL OR j.reconciliation_hold THEN RAISE EXCEPTION 'reconciliation_required'; END IF;
 ELSE
  IF _retry THEN RAISE EXCEPTION 'not_failed'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.admin_identity_executions WHERE request_id<>_id AND state IN ('applying','failed')) THEN RAISE EXCEPTION 'execution_busy'; END IF;
 IF _kind='account' AND public.is_active_admin(target) AND NOT EXISTS(
  SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id WHERE r.role='admin' AND r.user_id<>target AND (u.banned_until IS NULL OR u.banned_until<=now())
 ) THEN RAISE EXCEPTION 'last_admin'; END IF;
 INSERT INTO public.admin_identity_executions(request_id,kind,target_user,actor)
 VALUES(_id,_kind,target,_actor) ON CONFLICT(request_id) DO UPDATE SET state='applying',token=gen_random_uuid(),attempts=public.admin_identity_executions.attempts+1,failure_code=NULL,dispatched_at=NULL,reconciliation_hold=false
 RETURNING * INTO j;
 IF _kind='account' THEN UPDATE public.admin_account_action_requests SET status='applying' WHERE id=_id;
 ELSE UPDATE public.admin_credential_requests SET status='approved',decided_by=_actor,decided_at=coalesce(decided_at,now()) WHERE id=_id; END IF;
 PERFORM public.audit_record(_actor,'user.identity_claim',target::text,'success',_kind);
 RETURN jsonb_build_object('token',j.token,'target',target,'action',CASE WHEN _kind='account' THEN a.action ELSE c.action END,'newEmail',c.new_email);
END $$;
REVOKE ALL ON FUNCTION public.admin_identity_claim(uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_claim(uuid,uuid,text,boolean) TO service_role;

CREATE FUNCTION public.admin_identity_finish(_id uuid,_token uuid,_success boolean,_failure text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j public.admin_identity_executions;
BEGIN
 IF _success IS NULL THEN RAISE EXCEPTION 'invalid_completion'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 SELECT * INTO j FROM public.admin_identity_executions WHERE request_id=_id FOR UPDATE;
 IF NOT FOUND OR _token IS NULL OR j.token IS DISTINCT FROM _token THEN RAISE EXCEPTION 'invalid_claim'; END IF;
 IF j.state='completed' AND _success THEN RETURN; END IF;
 IF j.state='completed' THEN RAISE EXCEPTION 'not_applying'; END IF;
 IF j.reconciliation_hold THEN RAISE EXCEPTION 'reconciliation_required'; END IF;
 IF j.state<>'applying' THEN RAISE EXCEPTION 'not_applying'; END IF;
 UPDATE public.admin_identity_executions SET state=CASE WHEN _success THEN 'completed' ELSE 'failed' END,
 completed_at=CASE WHEN _success THEN now() END,failure_code=CASE WHEN _success THEN NULL WHEN j.dispatched_at IS NOT NULL THEN 'uncertain' ELSE coalesce(_failure,'uncertain') END WHERE request_id=_id;
 IF j.kind='account' THEN UPDATE public.admin_account_action_requests SET status=CASE WHEN _success THEN 'completed' ELSE 'failed' END WHERE id=_id; END IF;
 PERFORM public.audit_record(j.actor,'user.identity_finish',j.target_user::text,CASE WHEN _success THEN 'success' ELSE 'failed' END,j.kind);
END $$;
REVOKE ALL ON FUNCTION public.admin_identity_finish(uuid,uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_finish(uuid,uuid,boolean,text) TO service_role;

-- Revalidate the exact claim at the last boundary before an external mutation.
CREATE FUNCTION public.admin_identity_authorize(_id uuid,_token uuid,_actor uuid,_target uuid,_action text,_email text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j public.admin_identity_executions; c public.admin_credential_requests; a public.admin_account_action_requests;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF NOT EXISTS(SELECT 1 FROM public.admin_identity_rollout WHERE id AND execution_enabled) THEN RAISE EXCEPTION 'rollout_disabled'; END IF;
 SELECT * INTO j FROM public.admin_identity_executions WHERE request_id=_id FOR UPDATE;
 IF NOT FOUND OR _token IS NULL OR j.token IS DISTINCT FROM _token OR j.actor IS DISTINCT FROM _actor OR j.target_user IS DISTINCT FROM _target OR j.state<>'applying' THEN RAISE EXCEPTION 'invalid_claim'; END IF;
 IF j.reconciliation_hold THEN RAISE EXCEPTION 'reconciliation_required'; END IF;
 IF j.dispatched_at IS NOT NULL THEN RAISE EXCEPTION 'already_dispatched'; END IF;
 IF NOT public.is_active_admin(_actor) THEN RAISE EXCEPTION 'forbidden'; END IF;
 IF j.kind='credential' THEN
  SELECT * INTO c FROM public.admin_credential_requests WHERE id=_id;
  IF c.id IS NULL OR c.status<>'approved' OR c.decided_by IS DISTINCT FROM _actor OR c.action IS DISTINCT FROM _action OR (c.action='email' AND c.new_email IS DISTINCT FROM _email) OR NOT public.is_active_admin(c.requested_by) THEN RAISE EXCEPTION 'intent_changed'; END IF;
 ELSE
  SELECT * INTO a FROM public.admin_account_action_requests WHERE id=_id;
  IF a.id IS NULL OR a.status<>'applying' OR a.decided_by IS DISTINCT FROM _actor OR _action IS DISTINCT FROM 'suspend' OR a.action IS DISTINCT FROM _action OR NOT public.is_active_admin(a.requested_by) THEN RAISE EXCEPTION 'intent_changed'; END IF;
 END IF;
 -- One external dispatch per attempt. This is durable replay fencing, not Auth cancellation.
 UPDATE public.admin_identity_executions SET dispatched_at=clock_timestamp() WHERE request_id=_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.admin_identity_authorize(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_authorize(uuid,uuid,uuid,uuid,text,text) TO service_role;

-- Append-only evidence. No replay/reset-email/deletion or automatic unlock exists.
CREATE TABLE public.admin_identity_reconciliations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL,
 execution_token uuid NOT NULL, operator_id uuid NOT NULL, reviewer_id uuid NOT NULL,
 evidence_ref text NOT NULL, resolution text NOT NULL CHECK(resolution IN ('hold','completed')),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(operator_id<>reviewer_id)
);
GRANT SELECT,INSERT ON public.admin_identity_reconciliations TO service_role;
ALTER TABLE public.admin_identity_reconciliations ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.admin_identity_evidence_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN RAISE EXCEPTION 'append_only'; END $$;
REVOKE ALL ON FUNCTION public.admin_identity_evidence_immutable() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_evidence_immutable() TO service_role;
CREATE TRIGGER identity_evidence_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.admin_identity_reconciliations FOR EACH STATEMENT EXECUTE FUNCTION public.admin_identity_evidence_immutable();

-- Service operator must inspect terminal Auth state and certify all workers stopped.
-- A boolean certification is operational evidence, NOT automated proof of quiescence.
CREATE FUNCTION public.admin_identity_reconcile(_id uuid,_token uuid,_operator uuid,_reviewer uuid,_evidence text,_resolution text,_quiesced boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j public.admin_identity_executions; c public.admin_credential_requests; a public.admin_account_action_requests; requester uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 SELECT * INTO j FROM public.admin_identity_executions WHERE request_id=_id FOR UPDATE;
 IF NOT FOUND OR _token IS NULL OR j.token IS DISTINCT FROM _token THEN RAISE EXCEPTION 'invalid_claim'; END IF;
 IF j.state NOT IN ('applying','failed') THEN RAISE EXCEPTION 'not_reserved'; END IF;
 IF _resolution IS NULL OR _resolution NOT IN ('hold','completed') OR _quiesced IS DISTINCT FROM true OR length(trim(coalesce(_evidence,'')))<10 OR length(_evidence)>500 THEN RAISE EXCEPTION 'evidence_required'; END IF;
 IF j.kind='credential' THEN SELECT * INTO c FROM public.admin_credential_requests WHERE id=_id; requester:=c.requested_by;
 ELSE SELECT * INTO a FROM public.admin_account_action_requests WHERE id=_id; requester:=a.requested_by; END IF;
 IF _operator IS NULL OR _reviewer IS NULL OR _operator=_reviewer OR _operator IN (j.actor,j.target_user,requester) OR _reviewer IN (j.actor,j.target_user,requester) OR NOT public.is_active_admin(_operator) OR NOT public.is_active_admin(_reviewer) THEN RAISE EXCEPTION 'independent_review_required'; END IF;
 IF _resolution='completed' THEN
  IF EXISTS(SELECT 1 FROM auth.sessions WHERE user_id=j.target_user) THEN RAISE EXCEPTION 'sessions_remaining'; END IF;
  IF j.kind='credential' THEN
   IF c.action<>'email' THEN RAISE EXCEPTION 'unverifiable_outcome'; END IF;
   IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=j.target_user AND email=c.new_email AND email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'auth_state_mismatch'; END IF;
  ELSE
   IF a.action<>'suspend' THEN RAISE EXCEPTION 'deletion_disabled'; END IF;
   IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=j.target_user AND banned_until>now()) THEN RAISE EXCEPTION 'auth_state_mismatch'; END IF;
  END IF;
 END IF;
 INSERT INTO public.admin_identity_reconciliations(request_id,execution_token,operator_id,reviewer_id,evidence_ref,resolution) VALUES(_id,_token,_operator,_reviewer,_evidence,_resolution);
 UPDATE public.admin_identity_executions SET reconciliation_hold=true WHERE request_id=_id;
 IF _resolution='completed' THEN
  UPDATE public.admin_identity_executions SET state='completed',completed_at=now(),failure_code=NULL WHERE request_id=_id;
  IF j.kind='account' THEN UPDATE public.admin_account_action_requests SET status='completed' WHERE id=_id; END IF;
 END IF;
 PERFORM public.audit_record(_operator,'user.identity_reconcile',j.target_user::text,'success',_resolution || '; independent review recorded');
 RETURN _resolution;
END $$;
REVOKE ALL ON FUNCTION public.admin_identity_reconcile(uuid,uuid,uuid,uuid,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_reconcile(uuid,uuid,uuid,uuid,text,text,boolean) TO service_role;

-- Flag changes share the lock order with claim/dispatch; active/uncertain work
-- cannot be hidden by a flag flip. Old external workers still require draining.
CREATE FUNCTION public.admin_identity_rollout_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF EXISTS(SELECT 1 FROM public.admin_identity_executions WHERE state IN ('applying','failed')) THEN RAISE EXCEPTION 'execution_busy'; END IF;
 IF TG_OP='UPDATE' THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'rollout_configuration_required';
END $$;
REVOKE ALL ON FUNCTION public.admin_identity_rollout_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_rollout_guard() TO service_role;
CREATE TRIGGER identity_rollout_guard BEFORE UPDATE OR DELETE ON public.admin_identity_rollout FOR EACH ROW EXECUTE FUNCTION public.admin_identity_rollout_guard();

-- Rehearsal replacement: legacy decisions participate in the same lock order as
-- claims. Once enabled, approvals must enter the reservation protocol, not Auth
-- directly. A recorded execution cannot be contradicted by a later rejection.
CREATE OR REPLACE FUNCTION public.credential_request_decide(_id uuid,_actor uuid,_approve boolean)
RETURNS public.admin_credential_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.admin_credential_requests; enabled boolean;
BEGIN
 IF _approve IS NULL THEN RAISE EXCEPTION 'invalid_decision'; END IF;
 IF _actor IS NULL OR NOT public.is_active_admin(_actor) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 SELECT * INTO r FROM public.admin_credential_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _actor IN (r.requested_by,r.target_user) THEN RAISE EXCEPTION 'self'; END IF;
 IF EXISTS(SELECT 1 FROM public.admin_identity_executions WHERE request_id=_id) THEN RAISE EXCEPTION 'execution_reserved'; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'not_pending'; END IF;
 IF r.expires_at<=now() THEN RAISE EXCEPTION 'expired'; END IF;
 IF _approve THEN
  IF NOT public.is_active_admin(r.requested_by) THEN RAISE EXCEPTION 'requester_inactive'; END IF;
  SELECT execution_enabled INTO enabled FROM public.admin_identity_rollout WHERE id;
  IF NOT FOUND THEN RAISE EXCEPTION 'rollout_unavailable'; END IF;
  IF enabled THEN RAISE EXCEPTION 'reserved_execution_required'; END IF;
 END IF;
 UPDATE public.admin_credential_requests SET status=CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
 decided_by=_actor,decided_at=now() WHERE id=_id RETURNING * INTO r;
 PERFORM public.audit_record(_actor,'user.credential_decision',r.target_user::text,
 CASE WHEN _approve THEN 'success' ELSE 'denied' END,r.action);
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.credential_request_decide(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.credential_request_decide(uuid,uuid,boolean) TO service_role;

-- Role writes cannot race a reserved external account mutation. A failed Auth
-- operation retains the reservation until a deliberate retry/reconciliation.
CREATE FUNCTION public.admin_identity_role_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF EXISTS(SELECT 1 FROM public.admin_identity_executions WHERE state IN ('applying','failed')) THEN RAISE EXCEPTION 'execution_busy'; END IF;
 RETURN coalesce(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.admin_identity_role_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_role_guard() TO service_role;
CREATE TRIGGER admin_identity_role_guard BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.admin_identity_role_guard();
REVOKE ALL ON FUNCTION public.admin_account_action_request(uuid,text,public.app_role) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_account_action_request(uuid,text,public.app_role) TO authenticated,service_role;

-- No spoofable transaction flag. This approval function updates roles itself,
-- using a protected, locked request row as its authorization evidence.
CREATE FUNCTION public.admin_account_action_decide(_id uuid,_approve boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.admin_account_action_requests;
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF _approve IS NULL THEN RAISE EXCEPTION 'invalid_decision'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 SELECT * INTO r FROM public.admin_account_action_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'not_pending'; END IF;
 IF r.expires_at<=now() THEN RAISE EXCEPTION 'expired'; END IF;
 IF auth.uid() IN (r.requested_by,r.target_user) THEN RAISE EXCEPTION 'self'; END IF;
 IF NOT public.is_active_admin(r.requested_by) THEN RAISE EXCEPTION 'requester_inactive'; END IF;
 IF _approve AND (NOT EXISTS(SELECT 1 FROM auth.users WHERE id=r.target_user) OR
   (r.action='demote' AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=r.target_user AND role='admin')) OR
   (r.action<>'demote' AND NOT public.admin_recent_role(r.target_user))) THEN RAISE EXCEPTION 'target_changed'; END IF;
 IF _approve THEN PERFORM public.assert_admin_removable(r.target_user); END IF;
 UPDATE public.admin_account_action_requests SET status=CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
 decided_by=auth.uid(),decided_at=now() WHERE id=_id;
 IF _approve AND r.action='demote' THEN
  UPDATE public.user_roles SET role=r.new_role WHERE user_id=r.target_user;
  UPDATE public.admin_account_action_requests SET status='completed' WHERE id=_id;
 END IF;
 PERFORM public.audit_record(auth.uid(),'user.action_decision',r.target_user::text,
 CASE WHEN _approve THEN 'success' ELSE 'denied' END,r.action);
 RETURN CASE WHEN NOT _approve THEN 'rejected' WHEN r.action='demote' THEN 'completed' ELSE 'approved' END;
END $$;
REVOKE ALL ON FUNCTION public.admin_account_action_decide(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_account_action_decide(uuid,boolean) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.set_user_role(_target uuid,_role public.app_role) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF _role NOT IN ('admin','editor','viewer') THEN RAISE EXCEPTION 'invalid_role'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=_target) THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _role<>'admin' AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_target AND role='admin') THEN
  IF _target=auth.uid() THEN RAISE EXCEPTION 'self'; END IF;
  RAISE EXCEPTION 'approval_required' USING ERRCODE='42501';
 END IF;
 INSERT INTO public.user_roles(user_id,role) VALUES(_target,_role)
 ON CONFLICT(user_id) DO UPDATE SET role=excluded.role WHERE public.user_roles.role IS DISTINCT FROM excluded.role;
END $$;