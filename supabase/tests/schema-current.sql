--
-- PostgreSQL database dump
--


-- Dumped from database version 17.12 (Debian 17.12-1.pgdg13+1)
-- Dumped by pg_dump version 17.12 (Debian 17.12-1.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--



--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: app_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.app_role AS ENUM (
    'admin',
    'user',
    'editor',
    'viewer'
);


--
-- Name: active_admin_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.active_admin_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce(array_agg(ur.user_id), '{}') FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
  WHERE ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now())
$$;


--
-- Name: add_working_days(timestamp with time zone, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.add_working_days(_from timestamp with time zone, _n integer) RETURNS timestamp with time zone
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE d date := (_from AT TIME ZONE 'Asia/Riyadh')::date; left_n integer := greatest(0, coalesce(_n, 0));
BEGIN
 WHILE left_n > 0 LOOP
  d := d + 1;
  IF public.is_working_day(d) THEN left_n := left_n - 1; END IF;
 END LOOP;
 RETURN ((d + 1)::timestamp AT TIME ZONE 'Asia/Riyadh') - interval '1 millisecond';
END $$;


--
-- Name: admin_account_action_decide(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_account_action_decide(_id uuid, _approve boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: admin_account_action_request(uuid, text, public.app_role); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_account_action_request(_target uuid, _action text, _role public.app_role DEFAULT NULL::public.app_role) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: admin_activity_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_activity_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_prune', true) = 'on'
     AND OLD.created_at < now() - interval '730 days' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit log is append-only' USING ERRCODE = '42501';
END $$;


--
-- Name: admin_activity_no_truncate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_activity_no_truncate() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN RAISE EXCEPTION 'audit log is append-only' USING ERRCODE = '42501'; END $$;


--
-- Name: admin_auth_events(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_auth_events(_limit integer DEFAULT 200) RETURNS TABLE(created_at timestamp with time zone, email text, action text, source text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  BEGIN
    RETURN QUERY SELECT a.created_at, a.payload->>'actor_username', a.payload->>'action', 'auth_audit'::text
      FROM auth.audit_log_entries a
      WHERE a.payload->>'action' IN ('login','logout','user_signedup','user_deleted','token_revoked')
      ORDER BY a.created_at DESC LIMIT least(greatest(_limit, 1), 1000);
    IF FOUND THEN RETURN; END IF;
  EXCEPTION WHEN insufficient_privilege OR undefined_table THEN NULL;
  END;
  RETURN QUERY SELECT u.last_sign_in_at, u.email::text, 'last_sign_in'::text, 'auth_users'::text
    FROM auth.users u WHERE u.last_sign_in_at IS NOT NULL
    ORDER BY u.last_sign_in_at DESC LIMIT least(greatest(_limit, 1), 1000);
END $$;


--
-- Name: admin_change_queue(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_change_queue(_status text DEFAULT 'pending'::text, _limit integer DEFAULT 50) RETURNS TABLE(id uuid, created_at timestamp with time zone, actor uuid, email text, action text, target text, details text, outcome text, trusted boolean, verdict text, reviewer_email text, review_note text, reviewed_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT a.id, a.created_at, a.user_id, a.email, a.action, a.target, a.details, a.outcome, a.trusted,
         r.verdict, (SELECT u.email::text FROM auth.users u WHERE u.id = r.reviewer), r.note, r.created_at
  FROM admin_activity a LEFT JOIN admin_change_reviews r ON r.activity_id = a.id
  WHERE a.action NOT LIKE 'radar_items.%' AND a.action NOT LIKE 'radar_config.%'
    AND a.action <> 'admin_change.review' AND a.action NOT LIKE 'sign%'
    AND (_status = 'all' OR (_status = 'pending' AND r.activity_id IS NULL)
         OR (_status = 'reviewed' AND r.activity_id IS NOT NULL))
  ORDER BY a.created_at DESC LIMIT least(greatest(_limit,1),200);
END $$;


--
-- Name: admin_change_review(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_change_review(_activity_id uuid, _verdict text, _note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _actor uuid; _action text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _verdict NOT IN ('approved','flagged') THEN RAISE EXCEPTION 'invalid verdict'; END IF;
  IF _verdict = 'flagged' AND coalesce(btrim(_note),'') = '' THEN RAISE EXCEPTION 'a note is required when flagging'; END IF;
  SELECT user_id, action INTO _actor, _action FROM admin_activity WHERE id = _activity_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'change not found'; END IF;
  IF _actor = auth.uid() THEN RAISE EXCEPTION 'you cannot review your own change' USING ERRCODE = '42501'; END IF;
  INSERT INTO admin_change_reviews(activity_id, reviewer, verdict, note)
  VALUES (_activity_id, auth.uid(), _verdict, nullif(btrim(_note),''));
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), 'admin_change.review',
          left(_action, 150) || ':' || _activity_id, left(_verdict || coalesce(': ' || _note, ''), 500), 'server', 'success');
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'this change was already reviewed';
END $$;


--
-- Name: admin_identity_authorize(uuid, uuid, uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_identity_authorize(_id uuid, _token uuid, _actor uuid, _target uuid, _action text, _email text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: admin_identity_claim(uuid, uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_identity_claim(_id uuid, _actor uuid, _kind text, _retry boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: admin_identity_evidence_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_identity_evidence_immutable() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN RAISE EXCEPTION 'append_only'; END $$;


--
-- Name: admin_identity_finish(uuid, uuid, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_identity_finish(_id uuid, _token uuid, _success boolean, _failure text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: admin_identity_reconcile(uuid, uuid, uuid, uuid, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_identity_reconcile(_id uuid, _token uuid, _operator uuid, _reviewer uuid, _evidence text, _resolution text, _quiesced boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: admin_identity_role_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_identity_role_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF EXISTS(SELECT 1 FROM public.admin_identity_executions WHERE state IN ('applying','failed')) THEN RAISE EXCEPTION 'execution_busy'; END IF;
 RETURN coalesce(NEW,OLD);
END $$;


--
-- Name: admin_identity_rollout_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_identity_rollout_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
 IF EXISTS(SELECT 1 FROM public.admin_identity_executions WHERE state IN ('applying','failed')) THEN RAISE EXCEPTION 'execution_busy'; END IF;
 IF TG_OP='UPDATE' THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'rollout_configuration_required';
END $$;


--
-- Name: admin_list_users(text, text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_list_users(_search text DEFAULT ''::text, _role text DEFAULT ''::text, _limit integer DEFAULT 25, _offset integer DEFAULT 0) RETURNS TABLE(user_id uuid, email text, role text, created_at timestamp with time zone, last_sign_in_at timestamp with time zone, suspended boolean, total_count bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare _q text := '%' || replace(replace(replace(coalesce(_search,''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, coalesce(r.role::text, 'viewer'), u.created_at, u.last_sign_in_at,
         (u.banned_until is not null and u.banned_until > now()), count(*) over ()
  from auth.users u left join public.user_roles r on r.user_id = u.id
  where coalesce(u.email, '') ilike _q
    and (coalesce(_role, '') = '' or coalesce(r.role::text, 'viewer') = _role)
  order by u.created_at desc, u.id
  limit greatest(1, least(coalesce(_limit, 25), 100)) offset greatest(0, coalesce(_offset, 0));
end $$;


--
-- Name: admin_recent_role(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_recent_role(_target uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
 SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_target AND role='admin')
 OR EXISTS(SELECT 1 FROM public.admin_bootstrap WHERE user_id=_target)
 OR EXISTS(SELECT 1 FROM public.admin_activity WHERE target=_target::text
   AND action IN ('role_update','role_delete') AND details ~ '^admin( ->|$)'
   AND created_at >= now()-interval '7 days')
$_$;


--
-- Name: adopt_clearance_grant(text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adopt_clearance_grant(_item text, _request uuid, _note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); req public.technology_requests; ring text; new_id uuid;
BEGIN
  IF NOT public.is_cyber_approver(uid) THEN RAISE EXCEPTION 'cyber_approver_only' USING ERRCODE='42501'; END IF;
  IF (_item IS NULL) = (_request IS NULL) THEN RAISE EXCEPTION 'one_target_required'; END IF;
  IF _item IS NOT NULL THEN
    SELECT data->>'ring' INTO ring FROM public.radar_items WHERE id=_item;
    IF NOT FOUND THEN RAISE EXCEPTION 'Technology not found'; END IF;
    IF ring='adopt' THEN RAISE EXCEPTION 'already_in_adopt'; END IF;
  ELSE
    SELECT * INTO req FROM public.technology_requests WHERE id=_request;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
    IF req.kind NOT IN ('add','move') OR coalesce(req.payload->>'ring','')<>'adopt' THEN RAISE EXCEPTION 'not_an_adopt_request'; END IF;
    IF req.published_at IS NOT NULL OR req.status IN ('rejected','withdrawn') THEN RAISE EXCEPTION 'request_closed'; END IF;
  END IF;
  -- One live clearance per target: an older one is closed as replaced (used_by stays NULL).
  UPDATE public.adopt_clearances SET used_at=now()
   WHERE used_at IS NULL AND (item_id=_item OR request_id=_request);
  INSERT INTO public.adopt_clearances(item_id, request_id, approved_by, note)
  VALUES (_item, _request, uid, left(coalesce(_note,''),1000)) RETURNING id INTO new_id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'technology.adopt_clearance',
          coalesce(_item, 'technology_requests:'||_request::text), nullif(left(coalesce(_note,''),300),''));
  RETURN new_id;
END $$;


--
-- Name: adopt_clearance_withdraw(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adopt_clearance_withdraw(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); c public.adopt_clearances;
BEGIN
  SELECT * INTO c FROM public.adopt_clearances WHERE id=_id AND used_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Clearance not found'; END IF;
  IF NOT (public.is_cyber_approver(uid) OR public.is_active_admin(uid)) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  DELETE FROM public.adopt_clearances WHERE id=_id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'technology.adopt_clearance_withdrawn',
          coalesce(c.item_id, 'technology_requests:'||c.request_id::text), NULL);
END $$;


--
-- Name: adopt_security_due(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adopt_security_due(_days integer DEFAULT 365) RETURNS TABLE(item_id text, name text, quadrant text, last_checked_at timestamp with time zone, due boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  WITH adopt AS (
    SELECT i.id, i.data->>'name' AS name, i.data->>'quadrant' AS quadrant
    FROM public.radar_items i WHERE i.data->>'ring' = 'adopt'
  ), checks AS (
    SELECT r.item_id, max(r.reviewed_at) AS at FROM public.adopt_security_reviews r GROUP BY r.item_id
    UNION ALL
    SELECT coalesce(c.item_id, q.item_id), max(c.used_at)
    FROM public.adopt_clearances c LEFT JOIN public.technology_requests q ON q.id = c.request_id
    WHERE c.used_at IS NOT NULL AND c.used_by IS NOT NULL GROUP BY 1
  )
  SELECT a.id, a.name, a.quadrant, max(c.at),
         coalesce(max(c.at) < now() - make_interval(days => greatest(coalesce(_days, 365), 30)), true)
  FROM adopt a LEFT JOIN checks c ON c.item_id = a.id
  WHERE public.is_role_holder(auth.uid()) OR (auth.uid() IS NULL AND auth.role() = 'service_role')
  GROUP BY a.id, a.name, a.quadrant
$$;


--
-- Name: adopt_security_review_add(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.adopt_security_review_add(_item text, _outcome text, _note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); nm text; ring text; new_id uuid;
BEGIN
  IF NOT public.is_cyber_approver(uid) THEN RAISE EXCEPTION 'cyber_approver_only' USING ERRCODE = '42501'; END IF;
  SELECT data->>'name', data->>'ring' INTO nm, ring FROM public.radar_items WHERE id = _item;
  IF NOT FOUND THEN RAISE EXCEPTION 'Technology not found'; END IF;
  IF ring IS DISTINCT FROM 'adopt' THEN RAISE EXCEPTION 'not_in_adopt'; END IF;
  IF _outcome NOT IN ('still_approved', 'concern') THEN RAISE EXCEPTION 'Invalid outcome'; END IF;
  IF length(btrim(coalesce(_note, ''))) < 10 THEN RAISE EXCEPTION 'note_too_short'; END IF;
  INSERT INTO public.adopt_security_reviews(item_id, reviewed_by, outcome, note)
  VALUES (_item, uid, _outcome, left(btrim(_note), 2000)) RETURNING id INTO new_id;
  INSERT INTO public.admin_activity(user_id, email, action, details, source)
  VALUES (uid, (SELECT email FROM auth.users WHERE id = uid), 'security.adopt_recheck',
          nm || ': ' || replace(_outcome, '_', ' '), 'database');
  IF _outcome = 'concern' THEN
    PERFORM public.notify_users(public.active_admin_ids(), 'adopt-concern:' || new_id, 'account_security', _item,
      'Security concern on an Adopt technology: ' || left(coalesce(nm, _item), 120), '');
  END IF;
  RETURN new_id;
END $$;


--
-- Name: ai_begin(uuid, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT public.ai_begin(_user, _kind, _key, _input_chars, NULL::text) $$;


--
-- Name: ai_begin(uuid, text, text, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer, _model text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _result jsonb; _until timestamptz;
BEGIN
 IF NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled','retry_after',0); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_security:' || _user::text));
 IF _user IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users u JOIN public.user_roles r ON r.user_id=u.id WHERE u.id=_user AND (u.banned_until IS NULL OR u.banned_until <= now()) AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)) THEN
  IF _user IS NOT NULL THEN RETURN public.ai_security_record(_user,'account_required'); END IF;
  RETURN jsonb_build_object('ok',false,'code','account_required','retry_after',0);
 END IF;
 SELECT blocked_until INTO _until FROM ai_account_blocks WHERE user_id=_user;
 IF _until > now() THEN RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',ceil(extract(epoch FROM _until-now()))); END IF;
 IF _kind IS NULL OR _kind NOT IN ('assistant','classify') OR _input_chars IS NULL OR _input_chars < 0 THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
 _result := public.ai_begin_budget_core(_user,_kind,_key,_input_chars,_model);
 IF _result->>'code' IN ('rate_limited','busy') THEN
  IF public.ai_security_record(_user,_result->>'code')->>'code'='temporarily_blocked' THEN RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',900); END IF;
 END IF;
 RETURN _result;
END $$;


--
-- Name: ai_begin_attributed(uuid, text, text, integer, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin_attributed(_user uuid, _kind text, _key text, _input_chars integer, _model text, _provider text, _scheduled boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r jsonb; m text; BEGIN
 IF _provider IS NULL OR _provider NOT IN ('groq','openrouter','openai','mistral','deepseek','together','ai_gateway') OR _scheduled IS NULL THEN
  RETURN jsonb_build_object('ok', false, 'code', 'bad_request', 'retry_after', 0);
 END IF;
 m := nullif(btrim(_model), ''); IF m IS NULL THEN SELECT model INTO m FROM public.ai_provider_settings WHERE id = 1; END IF;
 IF _scheduled THEN r := public.ai_begin_scheduled(_key, _input_chars, m); ELSE r := public.ai_begin(_user, _kind, _key, _input_chars, m); END IF;
 IF r->>'ok' = 'true' THEN UPDATE public.ai_usage SET provider = _provider WHERE id = (r->>'id')::uuid; END IF;
 RETURN r;
END $$;


--
-- Name: ai_begin_budget_core(uuid, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT public.ai_begin_budget_core(_user, _kind, _key, _input_chars, NULL::text) $$;


--
-- Name: ai_begin_budget_core(uuid, text, text, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer, _model text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _now timestamptz := now(); _day timestamptz := date_trunc('day', now());
  _code text; _retry int := 0; _id uuid; _n int; _unlimited boolean; _limit int; _m text; _max_input int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_begin:' || coalesce(_user::text, '')));
  UPDATE public.ai_usage SET status = 'timeout', finished_at = _now, error_code = 'abandoned'
    WHERE status = 'running' AND started_at < _now - interval '10 minutes';
  _unlimited := _user = '00000000-0000-0000-0000-000000000000'::uuid OR public.is_active_admin(_user);
  SELECT daily_requests INTO _limit FROM public.ai_user_limits WHERE id;
  _limit := coalesce(_limit, 100);
  _max_input := CASE WHEN _unlimited THEN 400000 ELSE 12000 END;
  _m := nullif(btrim(coalesce(_model, '')), '');
  IF _m IS NULL THEN SELECT nullif(btrim(ps.model), '') INTO _m FROM public.ai_provider_settings ps WHERE ps.id = 1; END IF;
  IF _key IS NULL OR length(_key) NOT BETWEEN 8 AND 80 OR (_m IS NOT NULL AND length(_m) > 200) THEN _code := 'bad_request';
  ELSIF EXISTS (SELECT 1 FROM public.ai_usage WHERE user_id = _user AND request_key = _key) THEN _code := 'duplicate';
  ELSIF _input_chars > _max_input THEN _code := 'too_long';
  ELSIF NOT _unlimited AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND status = 'running') >= 2 THEN _code := 'busy'; _retry := 5;
  ELSIF NOT _unlimited AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at > _now - interval '1 minute') >= 6 THEN _code := 'rate_limited'; _retry := 60;
  ELSIF NOT _unlimited AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at >= _day) >= _limit THEN
    _code := 'user_daily_quota'; _retry := ceil(extract(epoch FROM _day + interval '1 day' - _now));
  END IF;
  IF _code IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', _code, 'retry_after', _retry); END IF;
  INSERT INTO public.ai_usage (user_id, kind, request_key, input_chars, model)
    VALUES (_user, _kind, _key, _input_chars, _m) RETURNING id INTO _id;
  SELECT count(*) INTO _n FROM public.ai_usage WHERE user_id = _user AND started_at >= _day;
  RETURN jsonb_build_object('ok', true, 'id', _id, 'max_output_tokens', 8000, 'timeout_ms', 120000,
    'log_prompts', false, 'model', _m,
    'remaining_today', CASE WHEN _unlimited THEN -1 ELSE greatest(_limit - _n, 0) END);
END $$;


--
-- Name: ai_begin_scheduled(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT public.ai_begin_scheduled(_key, _input_chars, NULL::text) $$;


--
-- Name: ai_begin_scheduled(text, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer, _model text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF _key LIKE 'cron-trends-%' THEN
  IF _key IS DISTINCT FROM 'cron-trends-en-'||date_trunc('week',now() AT TIME ZONE 'UTC')::date::text OR _input_chars IS NULL OR _input_chars<0 OR _input_chars>200000 THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
  IF NOT public.feature_enabled('ai') OR NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT EXISTS(SELECT 1 FROM public.ai_trends_state WHERE id=1 AND weekly_enabled AND paused IS NULL AND last_request=_key AND lease_token IS NOT NULL AND lease_until>now()) THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
  RETURN public.ai_begin_budget_core('00000000-0000-0000-0000-000000000000','assistant',_key,_input_chars,_model);
 END IF;
 RETURN public.ai_begin_scheduled_before_trends(_key,_input_chars,_model);
END $$;


--
-- Name: ai_begin_scheduled_before_trends(text, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin_scheduled_before_trends(_key text, _input_chars integer, _model text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
BEGIN
 IF NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled','retry_after',0); END IF;
 IF _key IS NULL OR _key !~ '^cron-[cr]-(ar|en)-[0-9]{4}-[0-9]{2}$'
    OR right(_key, 7) <> to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM')
    OR _input_chars IS NULL OR _input_chars < 0 OR _input_chars > 200000 THEN
  RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0);
 END IF;
 RETURN public.ai_begin_budget_core('00000000-0000-0000-0000-000000000000','assistant',_key,_input_chars,_model);
END $_$;


--
-- Name: ai_dashboard_panel_pins_touch(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_dashboard_panel_pins_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  NEW.user_id := OLD.user_id;
  NEW.panel_id := OLD.panel_id;
  NEW.updated_at := now();
  RETURN NEW;
END $$;


--
-- Name: ai_dashboard_panels_audit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_dashboard_panels_audit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF (TG_OP = 'DELETE' AND OLD.shared) OR (TG_OP <> 'DELETE' AND (NEW.shared OR (TG_OP = 'UPDATE' AND OLD.shared))) THEN
    INSERT INTO public.admin_activity(user_id, action, target, details, source, outcome, trusted)
    VALUES (auth.uid(), 'shared_ai_panel.' || lower(TG_OP), COALESCE(NEW.title, OLD.title), '', 'database', 'success', true);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;


--
-- Name: ai_dashboard_panels_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_dashboard_panels_limit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_dashboard_panels:' || NEW.owner_id::text));
  IF (SELECT count(*) FROM public.ai_dashboard_panels WHERE owner_id = NEW.owner_id) >= 24 THEN
    RAISE EXCEPTION 'panel_limit' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: ai_dashboard_panels_touch(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_dashboard_panels_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  NEW.owner_id := OLD.owner_id;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  RETURN NEW;
END $$;


--
-- Name: ai_finish_observed(uuid, text, integer, integer, integer, integer, text, boolean, text[], integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_finish_observed(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _error text, _estimated boolean, _request_ids text[], _calls integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
BEGIN
 IF _status IS NULL OR _status NOT IN ('ok','error','timeout','cancelled') OR _latency IS NULL OR _latency < 0
    OR _output_chars IS NULL OR _output_chars < 0 OR _tokens_in < 0 OR _tokens_out < 0
    OR _calls IS NULL OR _calls NOT BETWEEN 0 AND 1000 OR cardinality(coalesce(_request_ids, '{}')) > 1000
    OR EXISTS (SELECT 1 FROM unnest(coalesce(_request_ids, '{}')) x WHERE x IS NULL OR x !~ '^[A-Za-z0-9_.:-]{1,200}$') THEN
  RAISE EXCEPTION 'Invalid usage metadata' USING ERRCODE = '22023';
 END IF;
 UPDATE public.ai_usage SET status = _status, finished_at = now(), latency_ms = _latency, output_chars = _output_chars,
   tokens_in = coalesce(_tokens_in, ceil(greatest(input_chars, 0) / 4.0)::int),
   tokens_out = coalesce(_tokens_out, ceil(_output_chars / 4.0)::int),
   tokens_estimated = coalesce(_estimated, false) OR _tokens_in IS NULL OR _tokens_out IS NULL,
   error_code = left(_error, 400), provider_request_ids = coalesce(_request_ids, '{}'), call_count = _calls
  WHERE id = _id AND status = 'running';
END $_$;


--
-- Name: ai_limits_set(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_limits_set(_daily integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
 IF _daily IS NULL OR _daily NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid limit' USING ERRCODE = '22023'; END IF;
 UPDATE public.ai_user_limits SET daily_requests = _daily, updated_at = now(), updated_by = auth.uid() WHERE id;
 PERFORM public.audit_record(auth.uid(), 'ai.limits_saved', 'ai_user_limits', 'success', 'daily_requests=' || _daily);
END $$;


--
-- Name: ai_release_block(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_release_block(_user uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_security:' || _user::text));
 UPDATE ai_account_blocks SET blocked_until=now(),updated_at=now() WHERE user_id=_user;
 UPDATE ai_block_history SET released_at=now(), released_by=auth.uid() WHERE user_id=_user AND released_at IS NULL AND expires_at > now();
 INSERT INTO admin_activity(user_id,action,target,details) VALUES(auth.uid(),'ai_block_released',_user::text,'AI-only block released by admin');
END $$;


--
-- Name: ai_security_record(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_security_record(_user uuid, _code text, _confidence text DEFAULT 'high'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _until timestamptz; _hits integer; _threshold integer;
BEGIN
 IF _code NOT IN ('off_topic','unsafe_request','rate_limited','busy','account_required') THEN RAISE EXCEPTION 'invalid_security_code'; END IF;
 IF _confidence NOT IN ('high','low') THEN RAISE EXCEPTION 'invalid_confidence'; END IF;
 -- Never store events for identities that are not real role-holding accounts.
 IF _user IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user) THEN
  RETURN jsonb_build_object('ok',false,'code','account_required','retry_after',0);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_security:' || _user::text));
 SELECT blocked_until INTO _until FROM ai_account_blocks WHERE user_id = _user;
 IF _until > now() THEN RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',ceil(extract(epoch FROM _until-now()))); END IF;
 INSERT INTO ai_security_events(user_id,code,confidence) VALUES (_user,_code,_confidence);
 IF _code IN ('off_topic','unsafe_request') THEN
  SELECT count(*) FILTER (WHERE confidence='high') + count(*) FILTER (WHERE confidence='low') / 2 INTO _hits
   FROM ai_security_events WHERE user_id=_user AND code IN ('off_topic','unsafe_request') AND occurred_at > now()-interval '10 minutes';
  _threshold := 5;
 ELSIF _code IN ('rate_limited','busy') THEN
  SELECT count(*) INTO _hits FROM ai_security_events WHERE user_id=_user AND code IN ('rate_limited','busy') AND occurred_at > now()-interval '1 minute';
  _threshold := 10;
 ELSE _hits:=0; _threshold:=1;
 END IF;
 IF _hits >= _threshold THEN
  INSERT INTO ai_account_blocks(user_id,blocked_until,reason) VALUES (_user,now()+interval '15 minutes',_code)
   ON CONFLICT(user_id) DO UPDATE SET blocked_until=excluded.blocked_until, reason=excluded.reason, updated_at=now();
  INSERT INTO admin_activity(user_id,action,target,details) VALUES (_user,'ai_temporary_block',_user::text,'AI-only block for 15 minutes: '||_code);
  INSERT INTO ai_block_history(user_id,reason,expires_at) VALUES (_user,_code,now()+interval '15 minutes');
  RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',900);
 END IF;
 RETURN jsonb_build_object('ok',false,'code',_code,'retry_after',0);
END $$;


--
-- Name: ai_suggestion_accept_item(uuid, text, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_suggestion_accept_item(_id uuid, _item_key text, _kind text, _item_id text, _payload jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  k text := btrim(coalesce(_item_key, ''));
  sug public.ai_suggestions;
  existing uuid;
  cur jsonb;
  payload jsonb;
  rid uuid;
BEGIN
  PERFORM public.feature_require_operation('ai_analyst');
  PERFORM public.feature_require_operation('requests');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF char_length(k) = 0 OR char_length(k) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('add','move') THEN RAISE EXCEPTION 'invalid_kind'; END IF;
  IF jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR octet_length(_payload::text) > 20000 THEN
    RAISE EXCEPTION 'invalid_payload';
  END IF;

  -- Serialize concurrent decisions on this suggestion.
  SELECT * INTO sug FROM public.ai_suggestions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;

  SELECT request_id INTO existing FROM public.ai_suggestion_requests
   WHERE suggestion_id = _id AND item_key = k;
  IF existing IS NOT NULL THEN RETURN existing; END IF; -- idempotent retry

  IF sug.status <> 'draft' THEN RAISE EXCEPTION 'not_draft'; END IF;
  IF sug.item_status->>k = 'dismissed' THEN RAISE EXCEPTION 'already_dismissed'; END IF;

  payload := _payload || jsonb_build_object('requesterName','AI Suggest','department','AI Suggest');
  IF _kind = 'move' THEN
    -- Derive the real technology identity and section; never trust a placeholder.
    SELECT data INTO cur FROM public.radar_items WHERE id = _item_id FOR SHARE;
    IF cur IS NULL THEN RAISE EXCEPTION 'technology_not_found'; END IF;
    IF cur->>'ring' = payload->>'ring' THEN RAISE EXCEPTION 'technology_already_in_ring'; END IF;
    payload := payload || jsonb_build_object('name', cur->>'name', 'quadrant', cur->>'quadrant');
  END IF;

  rid := public.submit_technology_request(_kind, CASE WHEN _kind = 'move' THEN _item_id ELSE '' END, payload);

  INSERT INTO public.ai_suggestion_requests(suggestion_id, item_key, request_id, created_by)
  VALUES (_id, k, rid, auth.uid());
  UPDATE public.ai_suggestions
     SET item_status = jsonb_set(item_status, ARRAY[k], to_jsonb('accepted'::text)),
         reviewed_by = auth.uid(), reviewed_at = now()
   WHERE id = _id;
  INSERT INTO public.admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.accepted', _id::text, left(k || ' request ' || rid::text, 300),
          'database', 'success', true);
  RETURN rid;
END $$;


--
-- Name: ai_suggestion_review(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_suggestion_review(_id uuid, _status text, _note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.feature_require_operation('ai_analyst');
  IF auth.uid() IS NULL OR NOT can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  UPDATE ai_suggestions SET status = _status, reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(COALESCE(_note,''), 1000)
  WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.' || _status, _id::text, left(_note, 300), 'database', 'success', true);
END $$;


--
-- Name: ai_suggestion_review_item(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE prior text;
BEGIN
  PERFORM public.feature_require_operation('ai_analyst');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  SELECT item_status->>btrim(_item_key) INTO prior FROM ai_suggestions WHERE id = _id AND status = 'draft' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  IF prior IS NOT NULL AND prior <> _status THEN RAISE EXCEPTION 'already_%', prior; END IF;
  IF _status = 'dismissed' AND EXISTS (SELECT 1 FROM ai_suggestion_requests
       WHERE suggestion_id = _id AND item_key = btrim(_item_key)) THEN
    RAISE EXCEPTION 'already_accepted';
  END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $$;


--
-- Name: ai_trends_claim(text, boolean, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_trends_claim(_key text, _scheduled boolean, _period date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE s public.ai_trends_state; token uuid; current_week date := date_trunc('week',now() AT TIME ZONE 'UTC')::date;
BEGIN
 IF NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF _scheduled IS NULL OR _period IS DISTINCT FROM current_week OR _key IS NULL OR length(_key)>80 OR _key !~ '^[A-Za-z0-9_-]{8,80}$' OR (_scheduled AND _key<>'cron-trends-en-'||current_week::text) THEN RETURN jsonb_build_object('ok',false,'code','bad_request'); END IF;
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1 FOR UPDATE;
 IF _scheduled AND NOT s.weekly_enabled THEN RETURN jsonb_build_object('ok',false,'code','weekly_disabled'); END IF;
 IF s.lease_token IS NOT NULL THEN
  IF s.lease_until>now() THEN RETURN jsonb_build_object('ok',false,'code','busy'); END IF;
  UPDATE public.ai_trends_state SET paused='unknown_outcome' WHERE id=1;
  RETURN jsonb_build_object('ok',false,'code','unknown_outcome');
 END IF;
 IF s.paused='unknown_outcome' THEN RETURN jsonb_build_object('ok',false,'code','unknown_outcome'); END IF;
 IF _scheduled AND s.paused IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','paused'); END IF;
 IF _scheduled AND s.updated_at IS NOT NULL AND s.updated_at>now()-interval '7 days' THEN RETURN jsonb_build_object('ok',false,'code','fresh'); END IF;
 INSERT INTO public.ai_trends_requests(request_key) VALUES(_key) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','duplicate'); END IF;
 token:=gen_random_uuid();
 UPDATE public.ai_trends_state SET lease_token=token,lease_until=now()+interval '10 minutes',last_request=_key,paused=NULL WHERE id=1;
 RETURN jsonb_build_object('ok',true,'token',token);
END $_$;


--
-- Name: ai_trends_finish(uuid, jsonb, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_trends_finish(_token uuid, _report jsonb, _model text, _host text, _error text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.ai_trends_state;
BEGIN
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token OR s.lease_until<=now() THEN RETURN false; END IF;
 IF _report IS NOT NULL AND (_error IS NOT NULL OR jsonb_typeof(_report)<>'object' OR jsonb_typeof(_report->'technologies') IS DISTINCT FROM 'array' OR length(_report::text)>100000 OR length(_model)>200 OR length(_host)>250) THEN RAISE EXCEPTION 'invalid_report'; END IF;
 UPDATE public.ai_trends_state SET
  previous_report=CASE WHEN _report IS NOT NULL AND report IS NOT NULL THEN report ELSE previous_report END,
  previous_period=CASE WHEN _report IS NOT NULL AND report IS NOT NULL THEN period ELSE previous_period END,
  report=CASE WHEN _report IS NOT NULL THEN _report ELSE report END,
  updated_at=CASE WHEN _report IS NOT NULL THEN now() ELSE updated_at END,
  period=CASE WHEN _report IS NOT NULL THEN date_trunc('week',now() AT TIME ZONE 'UTC')::date ELSE period END,
  model=CASE WHEN _report IS NOT NULL THEN _model ELSE model END,
  provider_host=CASE WHEN _report IS NOT NULL THEN _host ELSE provider_host END,
  paused=CASE WHEN _report IS NOT NULL THEN NULL ELSE left(coalesce(_error,'unknown_outcome'),60) END,
  lease_token=NULL,lease_until=NULL WHERE id=1;
 RETURN true;
END $$;


--
-- Name: ai_trends_read(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_trends_read() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.feature_allowed('ai_trends',auth.uid()) THEN RAISE EXCEPTION 'feature_disabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
 RETURN (SELECT jsonb_build_object('report',report,'updatedAt',updated_at,'period',period,'paused',paused,'running',lease_token IS NOT NULL,'weeklyEnabled',weekly_enabled,
   'previous', CASE WHEN previous_report IS NULL THEN NULL ELSE jsonb_build_object('period',previous_period,
     'rings',(SELECT coalesce(jsonb_object_agg(t->>'ref', t->>'suggestedRing'),'{}'::jsonb)
              FROM jsonb_array_elements(coalesce(previous_report->'technologies','[]'::jsonb)) t WHERE t ? 'ref')) END)
   FROM public.ai_trends_state WHERE id=1);
END $$;


--
-- Name: ai_usage_policy(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_usage_policy() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT jsonb_build_object('user_daily', coalesce((SELECT daily_requests FROM public.ai_user_limits WHERE id), 100),
    'applies_to', 'non_admins')
$$;


--
-- Name: ai_usage_summary(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_usage_summary() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _day timestamptz := date_trunc('day', now()); _month timestamptz := date_trunc('month', now());
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'daily_requests', coalesce((SELECT daily_requests FROM public.ai_user_limits WHERE id), 100),
    'today', (SELECT jsonb_build_object('requests', count(*), 'errors', count(*) FILTER (WHERE status IN ('error','timeout')),
       'tokens_in', coalesce(sum(tokens_in), 0), 'tokens_out', coalesce(sum(tokens_out), 0))
       FROM public.ai_usage WHERE started_at >= _day),
    'month', (SELECT jsonb_build_object('requests', count(*), 'errors', count(*) FILTER (WHERE status IN ('error','timeout')),
       'tokens_in', coalesce(sum(tokens_in), 0), 'tokens_out', coalesce(sum(tokens_out), 0))
       FROM public.ai_usage WHERE started_at >= _month),
    'recent', (SELECT coalesce(jsonb_agg(r ORDER BY r.started_at DESC), '[]'::jsonb) FROM (
       SELECT u.started_at, u.kind, u.status, u.model, u.tokens_in, u.tokens_out, u.error_code,
         CASE WHEN u.user_id = '00000000-0000-0000-0000-000000000000'::uuid THEN 'Site service'
              ELSE coalesce(a.email, 'Deleted account') END AS who
       FROM public.ai_usage u LEFT JOIN auth.users a ON a.id = u.user_id
       ORDER BY u.started_at DESC LIMIT 200) r));
END $$;


--
-- Name: ai_view_spec_ok(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_view_spec_ok(_s jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce(
    jsonb_typeof(_s) = 'object'
    AND _s->>'version' = '1'
    AND _s->>'kind' = 'dashboard'
    AND jsonb_typeof(_s->'blocks') = 'array'
    AND jsonb_array_length(_s->'blocks') BETWEEN 1 AND 6
    AND pg_column_size(_s) < 16000, false)
$$;


--
-- Name: api_key_create(text, text[], timestamp with time zone, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.api_key_create(_name text, _scopes text[], _expires_at timestamp with time zone, _hash text, _prefix text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _id uuid;
BEGIN
 PERFORM public.feature_require_operation('api_keys');
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF _expires_at IS NOT NULL AND _expires_at <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
 INSERT INTO public.api_keys(name,prefix,key_hash,scopes,created_by,expires_at) VALUES(btrim(_name),_prefix,_hash,_scopes,auth.uid(),_expires_at) RETURNING id INTO _id;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'api_key_create',_id::text,'scopes=' || array_to_string(_scopes,','));
 RETURN _id;
END $$;


--
-- Name: api_key_revoke(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.api_key_revoke(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.feature_require_operation('api_keys');
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 UPDATE public.api_keys SET revoked_at=now() WHERE id=_id AND revoked_at IS NULL;
 IF FOUND THEN INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'api_key_revoke',_id::text,'API key revoked'); END IF;
END $$;


--
-- Name: api_key_verify(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.api_key_verify(_hash text) RETURNS TABLE(id uuid, scopes text[])
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN QUERY UPDATE public.api_keys k SET last_used_at=now() WHERE k.key_hash=_hash AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at>now()) RETURNING k.id,k.scopes;
END $$;


--
-- Name: api_keys_list(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.api_keys_list() RETURNS TABLE(id uuid, name text, prefix text, scopes text[], created_by uuid, created_at timestamp with time zone, expires_at timestamp with time zone, revoked_at timestamp with time zone, last_used_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.feature_require_operation('api_keys');
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT k.id,k.name,k.prefix,k.scopes,k.created_by,k.created_at,k.expires_at,k.revoked_at,k.last_used_at FROM public.api_keys k ORDER BY k.created_at DESC;
END $$;


--
-- Name: api_rate_hit(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.api_rate_hit(_client text, _endpoint text, _tier text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _limit integer; _win timestamptz := date_trunc('minute', now()); _count integer;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _endpoint IS NULL OR length(_endpoint) > 40 THEN
    RETURN jsonb_build_object('allowed', false, 'limit', 0, 'remaining', 0, 'reset', extract(epoch FROM _win + interval '1 minute')::bigint);
  END IF;
  _limit := CASE _tier WHEN 'api_key' THEN 1000 WHEN 'authenticated' THEN 100 ELSE 10 END;
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _endpoint, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > _limit THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _endpoint AND window_start = _win;
  END IF;
  -- Opportunistic prune uses the same rule as retention_prune: 7 days, never limited windows.
  IF random() < 0.02 THEN DELETE FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0; END IF;
  RETURN jsonb_build_object('allowed', _count <= _limit, 'limit', _limit, 'remaining', greatest(_limit - _count, 0),
    'reset', extract(epoch FROM _win + interval '1 minute')::bigint);
END $$;


--
-- Name: api_rate_hit_window(text, text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.api_rate_hit_window(_client text, _endpoint text, _limit integer, _window_seconds integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: api_rate_top(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.api_rate_top() RETURNS TABLE(client_hash text, endpoint text, limited bigint, last_seen timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT left(r.client_hash, 12), r.endpoint, sum(r.limited_count)::bigint, max(r.window_start)
    FROM api_rate_limits r WHERE r.limited_count > 0 AND r.window_start > now() - interval '1 day'
    GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20;
END $$;


--
-- Name: architecture_catalog(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.architecture_catalog() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT jsonb_build_object(
    'postgres', current_setting('server_version'),
    'tables', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'schema', n.nspname, 'name', c.relname,
               'rows', GREATEST(c.reltuples, 0)::bigint) ORDER BY n.nspname, c.relname)
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'auth', 'storage')
    ), '[]'::jsonb),
    'foreign_keys', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'from', fn.nspname || '.' || fc.relname,
               'columns', (SELECT jsonb_agg(a.attname ORDER BY k.ord)
                           FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                           JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum),
               'to', tn.nspname || '.' || tc.relname,
               'on_delete', CASE con.confdeltype WHEN 'c' THEN 'cascade' WHEN 'n' THEN 'set null'
                              WHEN 'r' THEN 'restrict' WHEN 'd' THEN 'set default' ELSE 'no action' END)
             ORDER BY fn.nspname, fc.relname, con.conname)
      FROM pg_constraint con
      JOIN pg_class fc ON fc.oid = con.conrelid JOIN pg_namespace fn ON fn.oid = fc.relnamespace
      JOIN pg_class tc ON tc.oid = con.confrelid JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      WHERE con.contype = 'f' AND fn.nspname IN ('public', 'auth', 'storage')
    ), '[]'::jsonb)
  );
$$;


--
-- Name: architecture_drift_notice(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.architecture_drift_notice(_key text, _count integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  ob bigint;
  made integer := 0;
  title text;
BEGIN
  IF _key IS NULL OR _key !~ '^[0-9a-f]{8}$' OR _count IS NULL OR _count < 1 OR _count > 10000 THEN
    RAISE EXCEPTION 'invalid drift notice' USING ERRCODE = '22023';
  END IF;
  title := 'The database diagram is out of date: ' || _count
           || CASE WHEN _count = 1 THEN ' foreign key differs' ELSE ' foreign keys differ' END
           || ' from the live database.';
  INSERT INTO public.notification_outbox(event_key, kind, item_id, payload, processed_at)
    VALUES ('architecture_drift:' || _key, 'architecture', NULL,
            jsonb_build_object('title_en', title), now())
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO ob;
  IF ob IS NULL THEN RETURN 0; END IF;
  INSERT INTO public.notifications(user_id, outbox_id, dedupe_key, kind, title_en, title_ar, delivery, email_status)
  SELECT r.user_id, ob, 'architecture_drift:' || _key, 'architecture', title, '', 'instant', 'not_requested'
  FROM public.user_roles r
  LEFT JOIN public.notification_preferences p ON p.user_id = r.user_id
  WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)
    AND NOT coalesce(p.unsubscribed_all, false)
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  GET DIAGNOSTICS made = ROW_COUNT;
  RETURN made;
END $_$;


--
-- Name: architecture_snapshots_keep_newest(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.architecture_snapshots_keep_newest() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  DELETE FROM public.architecture_snapshots
  WHERE id IN (
    SELECT id FROM public.architecture_snapshots ORDER BY created_at DESC, id DESC OFFSET 24
  );
  RETURN NULL;
END;
$$;


--
-- Name: assert_admin_removable(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assert_admin_removable(_target uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
  if public.is_active_admin(_target) and not exists (
    select 1 from public.user_roles r join auth.users u on u.id = r.user_id
    where r.role = 'admin' and r.user_id <> _target
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'last_admin' using errcode = 'P0001';
  end if;
end $$;


--
-- Name: assessment_compute_score(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assessment_compute_score(_assessment_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE WHEN count(*) FILTER (WHERE s.score IS NULL) > 0 OR count(c.key) = 0 THEN NULL
    ELSE round(sum(s.score * c.weight)::numeric / 100, 2) END
  FROM public.assessment_criteria c
  LEFT JOIN public.tech_assessment_scores s ON s.criterion_key = c.key AND s.assessment_id = _assessment_id
  WHERE c.active;
$$;


--
-- Name: assessment_criteria_save(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assessment_criteria_save(_criteria jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _total int; _count int;
BEGIN
 PERFORM public.feature_require_operation('assessments');
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(COALESCE(_criteria, '[]')) <> 'array' THEN RAISE EXCEPTION 'invalid_criteria'; END IF;

  CREATE TEMPORARY TABLE _crit ON COMMIT DROP AS
    SELECT e.value->>'key' AS key, e.value->>'name_en' AS name_en, e.value->>'name_ar' AS name_ar,
           (e.value->>'weight')::int AS weight, COALESCE((e.value->>'sort')::int, 0) AS sort,
           COALESCE((e.value->>'active')::boolean, true) AS active
    FROM jsonb_array_elements(_criteria) e;

  IF EXISTS (SELECT 1 FROM _crit WHERE key IS NULL OR name_en IS NULL OR name_ar IS NULL OR weight IS NULL OR weight < 0 OR weight > 100) THEN
    RAISE EXCEPTION 'invalid_criteria';
  END IF;
  SELECT COALESCE(sum(weight), 0), count(*) INTO _total, _count FROM _crit WHERE active;
  IF _count = 0 OR _total <> 100 THEN RAISE EXCEPTION 'weights_must_sum_100' USING DETAIL = _total::text; END IF;

  UPDATE public.assessment_criteria c SET active = false
  WHERE c.active AND NOT EXISTS (SELECT 1 FROM _crit n WHERE n.key = c.key AND n.active);

  INSERT INTO public.assessment_criteria (key, name_en, name_ar, weight, sort, active)
  SELECT key, name_en, name_ar, weight, sort, active FROM _crit
  ON CONFLICT (key) DO UPDATE SET name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar,
    weight = EXCLUDED.weight, sort = EXCLUDED.sort, active = EXCLUDED.active;

  RETURN jsonb_build_object('count', _count, 'total_weight', _total);
END $$;


--
-- Name: assessment_events_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assessment_events_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  RAISE EXCEPTION 'assessment_history_immutable' USING ERRCODE = '42501';
END $$;


--
-- Name: assessment_set_status(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assessment_set_status(_assessment_id uuid, _status text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _cur public.tech_assessments; _action text;
BEGIN
 PERFORM public.feature_require_operation('assessments');
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _cur FROM public.tech_assessments WHERE id = _assessment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _status NOT IN ('draft', 'in_review', 'approved') THEN RAISE EXCEPTION 'invalid_status'; END IF;

  IF _status = 'in_review' THEN
    IF _cur.status <> 'draft' THEN RAISE EXCEPTION 'invalid_transition'; END IF;
    IF _cur.assessor_id <> auth.uid() AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    IF _cur.weighted_score IS NULL THEN RAISE EXCEPTION 'missing_scores'; END IF;
    _action := 'submit';
  ELSIF _status = 'approved' THEN
    IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    IF _cur.status <> 'in_review' THEN RAISE EXCEPTION 'invalid_transition'; END IF;
    IF _cur.weighted_score IS NULL THEN RAISE EXCEPTION 'missing_scores'; END IF;
    _action := 'approve';
  ELSE
    IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    IF _cur.status <> 'in_review' THEN RAISE EXCEPTION 'invalid_transition'; END IF;
    _action := 'return_draft';
  END IF;

  UPDATE public.tech_assessments SET status = _status, updated_at = now() WHERE id = _assessment_id;
  INSERT INTO public.tech_assessment_events (assessment_id, action, actor_id, payload)
  VALUES (_assessment_id, _action, auth.uid(), jsonb_build_object('from', _cur.status, 'to', _status));
  RETURN jsonb_build_object('id', _assessment_id, 'status', _status);
END $$;


--
-- Name: assessment_upsert(text, text, jsonb, date, jsonb, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assessment_upsert(_item_id text, _rationale text, _evidence_links jsonb, _next_review_date date, _scores jsonb, _assessment_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _id uuid; _cur public.tech_assessments; _key text; _score int; _note text;
  _active_count int; _weighted numeric;
BEGIN
 PERFORM public.feature_require_operation('assessments');
  IF auth.uid() IS NULL OR NOT public.technology_metadata_allowed(auth.uid(),_item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item_id)) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item_id) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF length(COALESCE(_rationale, '')) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF jsonb_typeof(COALESCE(_evidence_links, '[]')) <> 'array' OR jsonb_array_length(COALESCE(_evidence_links, '[]')) > 20 THEN RAISE EXCEPTION 'invalid_evidence'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(_evidence_links, '[]')) u WHERE u !~ '^https://' OR length(u) > 500) THEN RAISE EXCEPTION 'invalid_evidence_url'; END IF;
  IF jsonb_typeof(COALESCE(_scores, '{}')) <> 'object' THEN RAISE EXCEPTION 'invalid_scores'; END IF;

  SELECT count(*) INTO _active_count FROM public.assessment_criteria WHERE active;

  FOR _key, _score, _note IN
    SELECT e.key, (e.value->>'score')::int, left(COALESCE(e.value->>'note', ''), 1000)
    FROM jsonb_each(_scores) e
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.assessment_criteria WHERE key = _key AND active) THEN RAISE EXCEPTION 'unknown_criterion' USING DETAIL = _key; END IF;
    IF _score IS NULL OR _score < 1 OR _score > 5 THEN RAISE EXCEPTION 'invalid_score' USING DETAIL = _key; END IF;
  END LOOP;

  IF _assessment_id IS NULL THEN
    INSERT INTO public.tech_assessments (item_id, assessor_id, rationale, evidence_links, next_review_date)
    VALUES (_item_id, auth.uid(), trim(_rationale), COALESCE(_evidence_links, '[]'), _next_review_date)
    RETURNING id INTO _id;
    INSERT INTO public.tech_assessment_events (assessment_id, action, actor_id, payload)
    VALUES (_id, 'create', auth.uid(), jsonb_build_object('item_id', _item_id));
  ELSE
    SELECT * INTO _cur FROM public.tech_assessments WHERE id = _assessment_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _cur.status = 'approved' THEN RAISE EXCEPTION 'assessment_locked'; END IF;
    IF _cur.assessor_id <> auth.uid() AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _id := _assessment_id;
    UPDATE public.tech_assessments
    SET rationale = trim(_rationale), evidence_links = COALESCE(_evidence_links, '[]'), next_review_date = _next_review_date, updated_at = now()
    WHERE id = _id;
    DELETE FROM public.tech_assessment_scores WHERE assessment_id = _id;
    INSERT INTO public.tech_assessment_events (assessment_id, action, actor_id, payload)
    VALUES (_id, 'update', auth.uid(), jsonb_build_object('item_id', _cur.item_id));
  END IF;

  INSERT INTO public.tech_assessment_scores (assessment_id, criterion_key, score, note)
  SELECT _id, e.key, (e.value->>'score')::int, left(COALESCE(e.value->>'note', ''), 1000)
  FROM jsonb_each(_scores) e;

  UPDATE public.tech_assessments SET weighted_score = public.assessment_compute_score(_id) WHERE id = _id
  RETURNING weighted_score INTO _weighted;

  RETURN jsonb_build_object('id', _id, 'weighted_score', _weighted, 'criteria_expected', _active_count);
END $$;


--
-- Name: audit_log_export(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_log_export(_rows integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  INSERT INTO admin_activity(user_id, email, action, details, source)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), 'audit.export', 'rows=' || greatest(_rows, 0), 'database');
END $$;


--
-- Name: audit_prune(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_prune() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _n int;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  PERFORM set_config('app.audit_prune', 'on', true);
  DELETE FROM admin_activity WHERE created_at < now() - interval '730 days';
  GET DIAGNOSTICS _n = ROW_COUNT;
  PERFORM set_config('app.audit_prune', 'off', true);
  INSERT INTO admin_activity(user_id, action, details, source) VALUES (auth.uid(), 'audit.prune', 'deleted=' || _n, 'database');
  RETURN _n;
END $$;


--
-- Name: audit_record(uuid, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_record(_actor uuid, _action text, _target text, _outcome text, _details text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (_actor, (SELECT email FROM auth.users WHERE id = _actor), left(_action, 80), left(_target, 200), left(_details, 500), 'server', _outcome);
END $$;


--
-- Name: bootstrap_admin(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.bootstrap_admin(_user_id uuid, _mode text DEFAULT 'bootstrap'::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare _email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres','supabase_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if _mode not in ('bootstrap','recovery') then raise exception 'invalid mode'; end if;
  perform pg_advisory_xact_lock(hashtext('public.bootstrap_admin'));
  select email into _email from auth.users where id = _user_id;
  if _email is null then raise exception 'user not found'; end if;
  if exists (select 1 from public.user_roles where role = 'admin') then
    raise exception 'an administrator already exists';
  end if;
  if _mode = 'bootstrap' then
    if exists (select 1 from public.admin_bootstrap) then
      raise exception 'bootstrap already performed; use recovery';
    end if;
    insert into public.admin_bootstrap(id, user_id) values (1, _user_id);
  elsif not exists (select 1 from public.admin_bootstrap) then
    raise exception 'bootstrap not performed yet';
  end if;
  insert into public.user_roles(user_id, role) values (_user_id, 'admin')
  on conflict (user_id) do update set role = 'admin';
  insert into public.admin_activity(user_id, email, action, target, details)
  values (_user_id, _email, 'admin_' || _mode, _user_id::text, 'Server-side ' || _mode || ' operation');
end $$;


--
-- Name: can_access_request(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_access_request(_uid uuid, _id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT _uid IS NOT NULL AND public.r11_may_inspect(_uid)
    AND (public.can_edit_items(_uid)
         OR (public.request_owner_eligible(_uid)
             AND EXISTS (SELECT 1 FROM public.technology_requests WHERE id=_id AND user_id=_uid)))
$$;


--
-- Name: can_access_request_path(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_access_request_path(_uid uuid, _path text) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE folder text := split_part(coalesce(_path,''),'/',1);
BEGIN
 IF folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 RETURN public.can_access_request(_uid, folder::uuid);
END $_$;


--
-- Name: can_edit_items(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_edit_items(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role::text in ('admin','editor')
                 and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$$;


--
-- Name: can_edit_quadrant(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT public.has_role(_uid, 'admin') OR public.perm_can_quadrant(_uid, _quadrant, true) $$;


--
-- Name: change_lines(jsonb, jsonb, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.change_lines(_old jsonb, _new jsonb, _skip text[]) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT string_agg(k || ': ' || public.change_short(_old -> k) || ' → ' || public.change_short(_new -> k), E'\n' ORDER BY k)
  FROM (
    SELECT k FROM (
      SELECT jsonb_object_keys(COALESCE(_old, '{}'::jsonb)) AS k
      UNION SELECT jsonb_object_keys(COALESCE(_new, '{}'::jsonb))
    ) keys
    WHERE NOT (k = ANY(_skip)) AND k NOT LIKE '%Ar'
      AND (_old -> k) IS DISTINCT FROM (_new -> k)
    ORDER BY k LIMIT 12
  ) changed
$$;


--
-- Name: change_short(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.change_short(_v jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE
    WHEN _v IS NULL OR _v = 'null'::jsonb THEN '—'
    WHEN jsonb_typeof(_v) = 'string' THEN
      CASE WHEN length(_v #>> '{}') > 80 THEN left(regexp_replace(_v #>> '{}', '\s+', ' ', 'g'), 80) || '…'
           WHEN _v #>> '{}' = '' THEN '—'
           ELSE regexp_replace(_v #>> '{}', '\s+', ' ', 'g') END
    ELSE CASE WHEN length(_v::text) > 80 THEN left(_v::text, 80) || '…' ELSE _v::text END
  END
$$;


--
-- Name: comment_authors(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.comment_authors(_ids uuid[]) RETURNS TABLE(user_id uuid, display_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT u.id, split_part(u.email, '@', 1)
  FROM auth.users u
  WHERE u.id = ANY(_ids) AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.item_comments c
      WHERE c.user_id = u.id
        AND (c.hidden_by IS NULL OR c.user_id = auth.uid() OR public.is_active_admin(auth.uid()))
    )
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: admin_credential_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_credential_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_user uuid NOT NULL,
    requested_by uuid NOT NULL,
    action text NOT NULL,
    new_email text,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    CONSTRAINT admin_credential_requests_action_check CHECK ((action = ANY (ARRAY['email'::text, 'password'::text]))),
    CONSTRAINT admin_credential_requests_check CHECK (((action = 'email'::text) = (new_email IS NOT NULL))),
    CONSTRAINT admin_credential_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'expired'::text])))
);


--
-- Name: credential_request_decide(uuid, uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.credential_request_decide(_id uuid, _actor uuid, _approve boolean) RETURNS public.admin_credential_requests
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: cyber_approver_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cyber_approver_ids() RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce(array_agg(DISTINCT u), '{}') FROM (
    SELECT user_id AS u FROM public.technology_cybersecurity_grants
    UNION
    SELECT m.user_id FROM public.perm_group_members m
      JOIN public.perm_groups g ON g.id = m.group_id WHERE g.grants_cyber_approval
  ) s WHERE public.is_cyber_approver(u) AND public.is_not_suspended(u)
$$;


--
-- Name: cyber_worklist(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cyber_worklist() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF NOT (public.is_cyber_approver(uid) OR public.is_active_admin(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'pending', coalesce((SELECT jsonb_agg(x ORDER BY x->>'created_at') FROM (
      SELECT jsonb_build_object('id', q.id, 'kind', q.kind, 'item_id', q.item_id,
        'name', q.payload->>'name', 'status', q.status, 'created_at', q.created_at,
        'cleared', EXISTS (SELECT 1 FROM public.adopt_clearances c WHERE c.request_id = q.id
                           AND c.used_at IS NULL AND c.approved_at > now() - interval '90 days')) AS x
      FROM public.technology_requests q
      WHERE q.kind IN ('add', 'move') AND q.payload->>'ring' = 'adopt' AND q.published_at IS NULL
        AND q.status IN ('pending', 'needs_info', 'approved')) s), '[]'::jsonb),
    'expiring', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'item_id', coalesce(c.item_id, q.item_id),
        'request_id', c.request_id, 'name', coalesce(i.data->>'name', q.payload->>'name'),
        'expires_at', c.approved_at + interval '90 days') ORDER BY c.approved_at)
      FROM public.adopt_clearances c
      LEFT JOIN public.technology_requests q ON q.id = c.request_id
      LEFT JOIN public.radar_items i ON i.id = c.item_id
      WHERE c.used_at IS NULL AND c.approved_at BETWEEN now() - interval '90 days' AND now() - interval '76 days'), '[]'::jsonb),
    'due', coalesce((SELECT jsonb_agg(jsonb_build_object('item_id', d.item_id, 'name', d.name,
        'quadrant', d.quadrant, 'last_checked_at', d.last_checked_at) ORDER BY d.last_checked_at NULLS FIRST)
      FROM public.adopt_security_due(365) d WHERE d.due), '[]'::jsonb),
    'unset', coalesce((SELECT jsonb_agg(jsonb_build_object('item_id', i.id, 'name', i.data->>'name',
        'ring', i.data->>'ring') ORDER BY i.data->>'name')
      FROM public.radar_items i
      WHERE coalesce(btrim(i.data->>'securityStatus'), '') = '' AND i.data->>'ring' IN ('adopt', 'trial')), '[]'::jsonb)
  );
END $$;


--
-- Name: data_cleanup(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.data_cleanup(_dry_run boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); dry boolean := coalesce(_dry_run, true); out jsonb; audit bigint;
BEGIN
  IF NOT ((uid IS NULL AND (auth.role() = 'service_role' OR session_user = 'postgres')) OR public.is_active_admin(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  out := jsonb_build_object(
    'general', public.retention_prune(dry),
    'security_events', public.security_events_prune(dry),
    'monitoring', public.ops_monitoring_prune(dry));
  IF dry THEN
    SELECT count(*) INTO audit FROM public.admin_activity WHERE created_at < now() - interval '730 days';
  ELSE
    audit := public.audit_prune();
    INSERT INTO public.admin_activity(user_id, email, action, details, source)
    VALUES (uid, (SELECT email FROM auth.users WHERE id = uid), 'data.cleanup', left(out::text, 1500), 'database');
  END IF;
  RETURN out || jsonb_build_object('change_log_over_2_years', audit, 'dry_run', dry);
END $$;


--
-- Name: demo_snapshot_build(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.demo_snapshot_build() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM public.feature_require_operation('demo_data');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'format', 'e20e-radar-demo', 'version', 1, 'generated_at', now(),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'sort', sort, 'data', data) ORDER BY sort, id) FROM radar_items), '[]'::jsonb),
    'categories', coalesce((SELECT value FROM radar_config WHERE key='categories'), '[]'::jsonb),
    'settings', coalesce((SELECT value - 'requireAdminMfa' FROM radar_config WHERE key='settings'), '{}'::jsonb),
    'stewardship', coalesce((SELECT jsonb_agg(to_jsonb(s) - 'owner_user_id' - 'updated_by' - 'revision' - 'updated_at' ORDER BY item_id) FROM technology_stewardship s), '[]'::jsonb)
  );
END $$;


--
-- Name: demo_snapshot_capture(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.demo_snapshot_capture(_note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE d jsonb; nid uuid;
BEGIN
  PERFORM public.feature_require_operation('demo_data');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  d := public.demo_snapshot_build();
  INSERT INTO demo_snapshots(created_by, note, item_count, data)
  VALUES (auth.uid(), left(coalesce(_note,''), 200), jsonb_array_length(d->'items'), d)
  RETURNING id INTO nid;
  RETURN nid;
END $$;


--
-- Name: dependency_monitor_summary(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.dependency_monitor_summary() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.feature_allowed('dependency_monitoring', auth.uid())
     OR NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'latest', (SELECT to_jsonb(r) - 'id' FROM public.dependency_scan_reports r ORDER BY received_at DESC LIMIT 1),
    'advisories', coalesce((SELECT jsonb_agg(to_jsonb(a) - 'fingerprint' - 'last_report_id' ORDER BY a.last_seen_at DESC)
       FROM (SELECT * FROM public.dependency_advisories ORDER BY last_seen_at DESC LIMIT 200) a), '[]'::jsonb),
    'notices_enabled', (SELECT notices_enabled FROM public.dependency_monitor_settings WHERE id));
END $$;


--
-- Name: dependency_scan_ingest(jsonb, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.dependency_scan_ingest(_report jsonb, _nonce text, _sent_at timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _id bigint; _f jsonb; _fp text; _new boolean; _sev text; _notify boolean; _new_count int := 0;
  _notified int := 0; _n int;
BEGIN
  IF _sent_at IS NULL OR _sent_at < now() - interval '10 minutes' OR _sent_at > now() + interval '2 minutes' THEN
    RAISE EXCEPTION 'stale_request' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(_report) <> 'object' OR pg_column_size(_report) > 262144 THEN
    RAISE EXCEPTION 'invalid_report' USING ERRCODE = '22023';
  END IF;
  _n := jsonb_array_length(coalesce(_report->'findings','[]'::jsonb));
  IF _n > 500 THEN RAISE EXCEPTION 'too_many_findings' USING ERRCODE = '22023'; END IF;
  DELETE FROM public.dependency_ingest_nonces WHERE received_at < now() - interval '1 day';
  BEGIN
    INSERT INTO public.dependency_ingest_nonces(nonce) VALUES (_nonce);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'replay' USING ERRCODE = '22023';
  END;
  BEGIN
    INSERT INTO public.dependency_scan_reports(repository, workflow, run_id, run_attempt, head_sha, event,
      scan_status, incomplete_reasons, counts)
    VALUES (_report->>'repository', _report->>'workflow', (_report->>'run_id')::bigint,
      (_report->>'run_attempt')::int, _report->>'sha', _report->>'event', _report->>'scan_status',
      ARRAY(SELECT left(x, 120) FROM jsonb_array_elements_text(coalesce(_report->'incomplete_reasons','[]')) x),
      jsonb_build_object('findings', _n))
    RETURNING id INTO _id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'replay' USING ERRCODE = '22023';
  END;
  SELECT s.notices_enabled AND public.feature_enabled('dependency_monitoring') INTO _notify
  FROM public.dependency_monitor_settings s WHERE s.id;
  FOR _f IN SELECT * FROM jsonb_array_elements(coalesce(_report->'findings','[]'::jsonb)) LOOP
    _sev := _f->>'severity';
    _fp := encode(sha256(convert_to(concat_ws('|', _f->>'package', _f->>'version', _f->>'advisory_id'), 'UTF8')), 'hex');
    INSERT INTO public.dependency_advisories(fingerprint, package, version, advisory_id, severity, exposure,
      patched_version, last_report_id)
    VALUES (_fp, _f->>'package', _f->>'version', _f->>'advisory_id', _sev, _f->>'exposure',
      nullif(_f->>'patched', ''), _id)
    ON CONFLICT (fingerprint) DO UPDATE SET last_seen_at = now(), last_report_id = _id,
      severity = EXCLUDED.severity, exposure = EXCLUDED.exposure, patched_version = EXCLUDED.patched_version
    RETURNING (xmax = 0) INTO _new;
    IF _new THEN _new_count := _new_count + 1; END IF;
    IF coalesce(_notify, false) AND _sev IN ('high','critical') THEN
      UPDATE public.dependency_advisories SET notified_at = now()
       WHERE fingerprint = _fp AND notified_at IS NULL;
      IF FOUND THEN
        PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
          WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)), 'dep:' || _fp, 'ops_alert', NULL,
          left(format('Dependency advisory %s in %s@%s (%s, %s exposure)', _f->>'advisory_id',
            _f->>'package', _f->>'version', _sev, _f->>'exposure'), 300), '');
        _notified := _notified + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('report_id', _id, 'new_advisories', _new_count, 'notified', _notified);
END $$;


--
-- Name: editor_quadrants_set(uuid, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.editor_quadrants_set(_user uuid, _quadrants text[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _user IS NULL THEN RAISE EXCEPTION 'invalid_user'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(_quadrants,'{}')) q
             WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c WHERE c->>'id' = q)) THEN
    RAISE EXCEPTION 'invalid_quadrant';
  END IF;
  DELETE FROM public.editor_quadrants WHERE user_id = _user;
  INSERT INTO public.editor_quadrants(user_id, quadrant, granted_by)
    SELECT DISTINCT _user, q, auth.uid() FROM unnest(COALESCE(_quadrants,'{}')) q;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO public.admin_activity(user_id, action, target, details)
    VALUES (auth.uid(), 'editor_quadrants_set', _user::text, CASE WHEN n = 0 THEN 'all quadrants' ELSE array_to_string(_quadrants, ', ') END);
  RETURN n;
END $$;


--
-- Name: email_topic_set(text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.email_topic_set(_key text, _enabled boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF _key IS NULL OR _key !~ '^[a-z_]{2,40}$' THEN RAISE EXCEPTION 'Invalid topic'; END IF;
  INSERT INTO public.email_topics(key, enabled, updated_at, updated_by)
    VALUES (_key, coalesce(_enabled, false), now(), auth.uid())
  ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now(), updated_by = auth.uid();
  INSERT INTO public.admin_activity(user_id, action, target, details)
    VALUES (auth.uid(), 'email_topic_' || CASE WHEN _enabled THEN 'on' ELSE 'off' END, _key, NULL);
END $_$;


--
-- Name: evaluation_reminder_config(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.evaluation_reminder_config() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 RETURN jsonb_build_object('staleDays',(SELECT stale_days FROM public.evaluation_reminder_settings WHERE id),
 'deliveryReleased',(SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),
 'lastRun',(SELECT jsonb_build_object('at',ran_at,'result',result) FROM public.evaluation_reminder_runs ORDER BY ran_at DESC LIMIT 1));
END $$;


--
-- Name: evaluation_reminder_email_claim(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.evaluation_reminder_email_claim() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE month_key text:=to_char(now() AT TIME ZONE 'Asia/Riyadh','YYYY-MM'); result jsonb;
BEGIN
 IF NOT public.feature_enabled('evaluation_reminder') OR NOT coalesce((SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),false) THEN RETURN '[]'::jsonb; END IF;
 WITH candidates AS (
 SELECT n.user_id,u.email,n.evaluation_items FROM public.notifications n
 JOIN auth.users u ON u.id=n.user_id AND (u.banned_until IS NULL OR u.banned_until<=now())
 JOIN public.notification_preferences p ON p.user_id=n.user_id AND p.email_requested AND NOT p.unsubscribed_all
 WHERE n.dedupe_key='evaluation:'||month_key||':'||n.user_id::text AND u.email IS NOT NULL
 ), claimed AS (
 INSERT INTO public.evaluation_reminder_email_sends(user_id,month)
 SELECT user_id,month_key FROM candidates ON CONFLICT DO NOTHING RETURNING user_id
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('userId',c.user_id,'email',c.email,'items',c.evaluation_items)),'[]'::jsonb) INTO result
 FROM candidates c JOIN claimed x ON x.user_id=c.user_id;
 RETURN result;
END $$;


--
-- Name: evaluation_reminder_plan(date, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.evaluation_reminder_plan(_today date, _days integer) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 WITH stale AS (
 SELECT i.id, coalesce(p.data->>'name',i.id) AS name,i.data->>'quadrant' AS quadrant,
 coalesce(s.owner_user_id,a.owner_id) AS owner,
 CASE WHEN nullif(i.data->>'nextReviewDate','')::date<_today THEN 'overdue' ELSE 'inactive' END AS reason
 FROM public.radar_items i JOIN public.radar_items_public p ON p.id=i.id
 LEFT JOIN public.technology_stewardship s ON s.item_id=i.id
 LEFT JOIN public.technology_access_state a ON a.item_id=i.id
 WHERE nullif(i.data->>'nextReviewDate','')::date<_today OR
 (SELECT max(d) FROM (
 SELECT s.last_reviewed AS d UNION ALL SELECT a.created_on UNION ALL
 SELECT max(e.created_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_change_events e WHERE e.item_id=i.id UNION ALL
 SELECT max(public.history_date(h->>'date')) FROM jsonb_array_elements(coalesce(i.data->'history','[]')) h
 ) dates) <= _today-_days
 ), assigned AS (
 SELECT s.*,u.id AS recipient FROM stale s JOIN auth.users u ON (u.banned_until IS NULL OR u.banned_until<=now())
 AND (
 (s.owner IS NOT NULL AND u.id=s.owner) OR
 (s.owner IS NULL AND EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role='editor') AND public.perm_can_quadrant(u.id,s.quadrant,true)) OR
 (s.owner IS NULL AND public.is_active_admin(u.id) AND NOT EXISTS(
 SELECT 1 FROM public.user_roles r JOIN auth.users e ON e.id=r.user_id WHERE r.role='editor' AND (e.banned_until IS NULL OR e.banned_until<=now()) AND public.perm_can_quadrant(e.id,s.quadrant,true)))
 ) LEFT JOIN public.notification_preferences pref ON pref.user_id=u.id
 WHERE NOT coalesce(pref.unsubscribed_all,false)
 AND public.feature_allowed('reviews',u.id) AND public.feature_allowed('follows',u.id)
 ), grouped AS (
 SELECT recipient,jsonb_agg(jsonb_build_object('id',id,'name',name,'reason',reason) ORDER BY id) AS items FROM assigned GROUP BY recipient
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('userId',g.recipient,'label',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email,g.recipient::text),'items',g.items) ORDER BY g.recipient),'[]'::jsonb)
 FROM grouped g JOIN auth.users u ON u.id=g.recipient
$$;


--
-- Name: evaluation_reminder_preview(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.evaluation_reminder_preview(_days integer DEFAULT 180) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 IF _days IS NULL OR _days NOT BETWEEN 30 AND 730 THEN RAISE EXCEPTION 'invalid_stale_days'; END IF;
 RETURN public.evaluation_reminder_plan((now() AT TIME ZONE 'Asia/Riyadh')::date,_days);
END $$;


--
-- Name: evaluation_reminder_require_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.evaluation_reminder_require_admin() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
END $$;


--
-- Name: evaluation_reminder_run(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.evaluation_reminder_run() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE today date:=(now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text:=to_char(today,'YYYY-MM'); cfg public.evaluation_reminder_settings;
 plan jsonb; recipient jsonb; key text; sent integer:=0; result jsonb;
BEGIN
 IF NOT public.feature_enabled('evaluation_reminder') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 SELECT * INTO cfg FROM public.evaluation_reminder_settings WHERE id;
 IF NOT cfg.delivery_released THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day:=date_trunc('month',today)::date;
 WHILE NOT public.is_working_day(first_day) LOOP first_day:=first_day+1; END LOOP;
 IF today<>first_day THEN RETURN jsonb_build_object('skipped','not_first_working_day'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('evaluation:'||month_key));
 IF EXISTS(SELECT 1 FROM public.evaluation_reminder_runs WHERE month=month_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 plan:=public.evaluation_reminder_plan(today,cfg.stale_days);
 FOR recipient IN SELECT value FROM jsonb_array_elements(plan) LOOP
 key:='evaluation:'||month_key||':'||(recipient->>'userId');
 IF EXISTS(SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
 PERFORM public.notify_users(ARRAY[(recipient->>'userId')::uuid],key,'request_stage',NULL,
 'Monthly evaluation: '||jsonb_array_length(recipient->'items')||' technologies need review.','');
 UPDATE public.notification_outbox SET payload=payload||jsonb_build_object('evaluation_items',recipient->'items') WHERE event_key=key;
 UPDATE public.notifications SET evaluation_items=recipient->'items' WHERE dedupe_key=key AND user_id=(recipient->>'userId')::uuid;
 sent:=sent+1;
 END LOOP;
 result:=jsonb_build_object('recipients',sent,'month',month_key,'email','held');
 INSERT INTO public.evaluation_reminder_runs(month,result) VALUES(month_key,result);
 RETURN result;
END $$;


--
-- Name: evaluation_reminder_save(integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.evaluation_reminder_save(_days integer, _reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 IF _days IS NULL OR _days NOT BETWEEN 30 AND 730 THEN RAISE EXCEPTION 'invalid_stale_days'; END IF;
 IF _reason IS NULL OR length(btrim(_reason))<5 OR length(_reason)>1000 THEN RAISE EXCEPTION 'reason_required'; END IF;
 UPDATE public.evaluation_reminder_settings SET stale_days=_days,updated_at=now() WHERE id;
 PERFORM public.audit_record(auth.uid(),'evaluation.settings','evaluation_reminder','success',btrim(_reason));
END $$;


--
-- Name: exit_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exit_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text NOT NULL,
    owner_user_id uuid,
    replacement_id text,
    target_date date,
    status text DEFAULT 'active'::text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT exit_plans_check CHECK (((replacement_id IS NULL) OR (replacement_id <> item_id))),
    CONSTRAINT exit_plans_note_check CHECK ((length(note) <= 2000)),
    CONSTRAINT exit_plans_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'cancelled'::text])))
);


--
-- Name: exit_plan_can_edit(uuid, public.exit_plans); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_can_edit(_uid uuid, _plan public.exit_plans) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT _uid IS NOT NULL AND public.is_role_holder(_uid) AND (
   public.technology_metadata_allowed(_uid,_plan.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_plan.item_id))
   OR _plan.owner_user_id = _uid)
$$;


--
-- Name: exit_plan_get(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_get(_item text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); p public.exit_plans;
BEGIN
 PERFORM public.exit_plan_require(uid);
 SELECT * INTO p FROM public.exit_plans WHERE item_id=_item;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN to_jsonb(p) || jsonb_build_object(
   'owner_label',(SELECT coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email) FROM auth.users u WHERE u.id=p.owner_user_id),
   'can_edit',public.exit_plan_can_edit(uid,p),
   'can_manage',public.technology_metadata_allowed(uid,p.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=p.item_id)),
   'steps',coalesce((SELECT jsonb_agg(to_jsonb(s) - 'plan_id' ORDER BY s.position, s.created_at) FROM public.exit_plan_steps s WHERE s.plan_id=p.id),'[]'::jsonb),
   'events',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'reason',e.reason,'detail',e.detail,'created_at',e.created_at,
       'actor_label',(SELECT coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email) FROM auth.users u WHERE u.id=e.actor)) ORDER BY e.id DESC)
     FROM (SELECT * FROM public.exit_plan_events WHERE plan_id=p.id ORDER BY id DESC LIMIT 50) e),'[]'::jsonb));
END $$;


--
-- Name: exit_plan_open(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_open(_item text, _reason text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
 PERFORM public.exit_plan_require(uid);
 IF NOT EXISTS(SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'unknown technology'; END IF;
 IF NOT public.technology_metadata_allowed(uid,_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN
   RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501';
 END IF;
 IF (SELECT data->>'ring' FROM public.radar_items WHERE id=_item) IS DISTINCT FROM 'hold' THEN RAISE EXCEPTION 'not_on_hold'; END IF;
 RETURN public.exit_plan_open_internal(_item,uid,coalesce(nullif(btrim(_reason),''),'Opened manually'));
END $$;


--
-- Name: exit_plan_open_internal(text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_open_internal(_item text, _actor uuid, _reason text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE pid uuid; cur public.exit_plans; s public.technology_stewardship; v_owner uuid;
BEGIN
 SELECT * INTO cur FROM public.exit_plans WHERE item_id=_item FOR UPDATE;
 IF FOUND THEN
   IF cur.status <> 'active' THEN
     UPDATE public.exit_plans SET status='active',revision=revision+1,updated_at=now(),updated_by=_actor WHERE id=cur.id;
     INSERT INTO public.exit_plan_events(plan_id,item_id,kind,reason,actor) VALUES(cur.id,_item,'reopened',left(coalesce(_reason,''),1000),_actor);
   END IF;
   RETURN cur.id;
 END IF;
 SELECT * INTO s FROM public.technology_stewardship WHERE item_id=_item;
 v_owner := coalesce(s.owner_user_id,(SELECT owner_id FROM public.technology_access_state WHERE item_id=_item));
 INSERT INTO public.exit_plans(item_id,owner_user_id,replacement_id,target_date,created_by,updated_by)
 VALUES(_item,v_owner,
   CASE WHEN s.replacement_id IS NOT NULL AND s.replacement_id<>_item AND EXISTS(SELECT 1 FROM public.radar_items WHERE id=s.replacement_id) THEN s.replacement_id END,
   s.sunset_date,_actor,_actor)
 RETURNING id INTO pid;
 INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail,reason,actor)
 VALUES(pid,_item,'created',jsonb_build_object('owner_user_id',v_owner),left(coalesce(_reason,''),1000),_actor);
 RETURN pid;
END $$;


--
-- Name: exit_plan_reminder_plan(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_reminder_plan(_today date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('planId',x.id,'itemId',x.item_id,'name',x.name,'userId',x.owner_user_id,
   'dueSteps',x.due_steps,'overdueSteps',x.overdue_steps,'targetPassed',x.target_passed) ORDER BY x.item_id),'[]'::jsonb)
 FROM (
   SELECT p.id,p.item_id,coalesce(pub.data->>'name',i.data->>'name',p.item_id) AS name,p.owner_user_id,
     (SELECT count(*) FROM public.exit_plan_steps s WHERE s.plan_id=p.id AND s.done_at IS NULL AND s.due_date BETWEEN _today AND _today+7) AS due_steps,
     (SELECT count(*) FROM public.exit_plan_steps s WHERE s.plan_id=p.id AND s.done_at IS NULL AND s.due_date < _today) AS overdue_steps,
     coalesce(p.target_date < _today,false) AS target_passed
   FROM public.exit_plans p
   JOIN public.radar_items i ON i.id=p.item_id
   LEFT JOIN public.radar_items_public pub ON pub.id=p.item_id
   JOIN auth.users u ON u.id=p.owner_user_id AND (u.banned_until IS NULL OR u.banned_until<=now())
   LEFT JOIN public.notification_preferences pref ON pref.user_id=u.id
   WHERE p.status='active' AND NOT coalesce(pref.unsubscribed_all,false)
     AND public.feature_allowed('exit_plan_tracking',u.id)
 ) x WHERE x.due_steps > 0 OR x.overdue_steps > 0 OR x.target_passed
$$;


--
-- Name: exit_plan_reminder_preview(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_reminder_preview() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 RETURN jsonb_build_object(
   'deliveryReleased',coalesce((SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),false),
   'enabled',public.feature_enabled('exit_plan_tracking'),
   'reminders',public.exit_plan_reminder_plan((now() AT TIME ZONE 'Asia/Riyadh')::date));
END $$;


--
-- Name: exit_plan_reminder_run(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_reminder_run() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; week_key text := to_char(today,'IYYY-"W"IW');
 r jsonb; key text; sent integer := 0; result jsonb; msg text;
BEGIN
 IF NOT public.feature_enabled('exit_plan_tracking') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 IF NOT coalesce((SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),false) THEN
   RETURN jsonb_build_object('skipped','live_delivery_hold');
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('exit-plan:'||week_key));
 IF EXISTS(SELECT 1 FROM public.exit_plan_reminder_runs WHERE week=week_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(public.exit_plan_reminder_plan(today)) LOOP
   key := 'exit-plan:'||week_key||':'||(r->>'planId');
   IF EXISTS(SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
   msg := 'Exit plan for '||(r->>'name')||': '||
     CASE WHEN (r->>'overdueSteps')::int > 0 THEN (r->>'overdueSteps')||' step(s) overdue'
          WHEN (r->>'dueSteps')::int > 0 THEN (r->>'dueSteps')||' step(s) due this week'
          ELSE 'target date has passed' END||'.';
   PERFORM public.notify_users(ARRAY[(r->>'userId')::uuid],key,'team_hold',r->>'itemId',msg,'');
   INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail)
   VALUES((r->>'planId')::uuid,r->>'itemId','reminder',jsonb_build_object('week',week_key,'due',r->'dueSteps','overdue',r->'overdueSteps','target_passed',r->'targetPassed'));
   sent := sent+1;
 END LOOP;
 result := jsonb_build_object('reminders',sent,'week',week_key);
 INSERT INTO public.exit_plan_reminder_runs(week,result) VALUES(week_key,result);
 RETURN result;
END $$;


--
-- Name: exit_plan_require(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_require(_uid uuid) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF _uid IS NULL OR NOT public.is_role_holder(_uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('exit_plan_tracking',_uid) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
END $$;


--
-- Name: exit_plan_save(uuid, jsonb, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_save(_plan uuid, _p jsonb, _expected_revision integer, _reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); cur public.exit_plans; nxt public.exit_plans; rev integer; meta boolean;
BEGIN
 PERFORM public.exit_plan_require(uid);
 SELECT * INTO cur FROM public.exit_plans WHERE id=_plan FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown plan'; END IF;
 IF NOT public.exit_plan_can_edit(uid,cur) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF cur.revision <> coalesce(_expected_revision,-1) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='40001'; END IF;
 IF jsonb_typeof(coalesce(_p,'null'::jsonb)) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid plan'; END IF;
 meta := public.technology_metadata_allowed(uid,cur.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=cur.item_id));
 nxt := cur;
 IF _p ? 'owner_user_id' THEN nxt.owner_user_id := nullif(_p->>'owner_user_id','')::uuid; END IF;
 IF _p ? 'replacement_id' THEN nxt.replacement_id := nullif(_p->>'replacement_id',''); END IF;
 IF _p ? 'target_date' THEN nxt.target_date := nullif(_p->>'target_date','')::date; END IF;
 IF _p ? 'status' THEN nxt.status := _p->>'status'; END IF;
 IF _p ? 'note' THEN nxt.note := coalesce(_p->>'note',''); END IF;
 IF nxt.status NOT IN ('active','completed','cancelled') THEN RAISE EXCEPTION 'invalid status'; END IF;
 IF length(nxt.note) > 2000 THEN RAISE EXCEPTION 'note too long'; END IF;
 IF nxt.replacement_id IS NOT NULL AND (nxt.replacement_id = cur.item_id OR NOT EXISTS(SELECT 1 FROM public.radar_items WHERE id=nxt.replacement_id)) THEN
   RAISE EXCEPTION 'invalid replacement';
 END IF;
 IF nxt.owner_user_id IS DISTINCT FROM cur.owner_user_id THEN
   IF NOT meta THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
   -- is_role_holder answers only about the caller, so check the new owner's role row directly.
   IF nxt.owner_user_id IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
     WHERE r.user_id=nxt.owner_user_id AND (u.banned_until IS NULL OR u.banned_until<=now())) THEN
     RAISE EXCEPTION 'owner must be a team member';
   END IF;
 END IF;
 IF nxt.status = 'cancelled' AND cur.status <> 'cancelled' THEN
   IF NOT meta THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
   IF length(btrim(coalesce(_reason,''))) < 5 THEN RAISE EXCEPTION 'a reason is required to cancel a plan'; END IF;
 END IF;
 UPDATE public.exit_plans SET owner_user_id=nxt.owner_user_id, replacement_id=nxt.replacement_id,
   target_date=nxt.target_date, status=nxt.status, note=nxt.note, revision=revision+1,
   updated_at=now(), updated_by=uid
 WHERE id=_plan RETURNING revision INTO rev;
 INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail,reason,actor)
 VALUES(_plan,cur.item_id,'updated',
   (SELECT coalesce(jsonb_object_agg(k, jsonb_build_object('from',o.v,'to',n.v)),'{}'::jsonb)
      FROM jsonb_each(to_jsonb(cur)) o(k,v) JOIN jsonb_each(to_jsonb(nxt)) n(k,v) USING(k)
     WHERE k IN ('owner_user_id','replacement_id','target_date','status','note') AND o.v IS DISTINCT FROM n.v),
   left(coalesce(_reason,''),1000),uid);
 RETURN rev;
END $$;


--
-- Name: exit_plan_step_save(uuid, uuid, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.exit_plan_step_save(_plan uuid, _step uuid, _p jsonb, _expected_revision integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); cur public.exit_plans; st public.exit_plan_steps; sid uuid; rev integer;
 v_kind text; v_title text; v_due date;
BEGIN
 PERFORM public.exit_plan_require(uid);
 SELECT * INTO cur FROM public.exit_plans WHERE id=_plan FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown plan'; END IF;
 IF NOT public.exit_plan_can_edit(uid,cur) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF cur.revision <> coalesce(_expected_revision,-1) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='40001'; END IF;
 IF cur.status <> 'active' THEN RAISE EXCEPTION 'plan is not active'; END IF;
 IF jsonb_typeof(coalesce(_p,'null'::jsonb)) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid step'; END IF;
 IF _step IS NULL THEN
   v_title := btrim(coalesce(_p->>'title',''));
   IF length(v_title) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'step title must be 1 to 200 characters'; END IF;
   IF (SELECT count(*) FROM public.exit_plan_steps WHERE plan_id=_plan) >= 50 THEN RAISE EXCEPTION 'at most 50 steps'; END IF;
   INSERT INTO public.exit_plan_steps(plan_id,position,title,due_date)
   VALUES(_plan,coalesce((SELECT max(position)+1 FROM public.exit_plan_steps WHERE plan_id=_plan),0),v_title,nullif(_p->>'due_date','')::date)
   RETURNING id INTO sid;
   v_kind := 'step_added';
 ELSE
   SELECT * INTO st FROM public.exit_plan_steps WHERE id=_step AND plan_id=_plan FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'unknown step'; END IF;
   sid := _step;
   IF coalesce((_p->>'remove')::boolean,false) THEN
     DELETE FROM public.exit_plan_steps WHERE id=_step;
     v_kind := 'step_removed';
   ELSIF _p ? 'done' THEN
     IF (_p->>'done')::boolean THEN
       UPDATE public.exit_plan_steps SET done_at=coalesce(done_at,now()),done_by=coalesce(done_by,uid) WHERE id=_step;
       v_kind := 'step_done';
     ELSE
       UPDATE public.exit_plan_steps SET done_at=NULL,done_by=NULL WHERE id=_step;
       v_kind := 'step_reopened';
     END IF;
   ELSE
     v_title := CASE WHEN _p ? 'title' THEN btrim(coalesce(_p->>'title','')) ELSE st.title END;
     v_due := CASE WHEN _p ? 'due_date' THEN nullif(_p->>'due_date','')::date ELSE st.due_date END;
     IF length(v_title) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'step title must be 1 to 200 characters'; END IF;
     UPDATE public.exit_plan_steps SET title=v_title, due_date=v_due WHERE id=_step;
     v_kind := 'step_updated';
   END IF;
 END IF;
 UPDATE public.exit_plans SET revision=revision+1,updated_at=now(),updated_by=uid WHERE id=_plan RETURNING revision INTO rev;
 INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail,actor)
 VALUES(_plan,cur.item_id,v_kind,jsonb_build_object('step_id',sid,'before',to_jsonb(st),'change',_p),uid);
 RETURN rev;
END $$;


--
-- Name: feature_actor_names(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_actor_names(_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF; RETURN coalesce((SELECT jsonb_object_agg(u.id::text,coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),split_part(u.email,'@',1))) FROM auth.users u WHERE u.id=ANY(_ids)), '{}'); END $$;


--
-- Name: feature_allowed(text, uuid, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_allowed(_key text, _uid uuid DEFAULT auth.uid(), _seen text[] DEFAULT '{}'::text[]) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r public.feature_registry; f public.feature_flags; role_name text; parent text; any_ok boolean:=false;
BEGIN
 SELECT * INTO r FROM public.feature_registry WHERE key=_key; IF NOT FOUND OR _key=ANY(_seen) THEN RETURN false; END IF;
 IF r.core THEN RETURN true; END IF;
 SELECT * INTO f FROM public.feature_flags WHERE key=_key;
 IF NOT coalesce(f.enabled,r.default_on) THEN RETURN false; END IF;
 -- R11: audience answers for another account would reveal that account's role.
 IF _uid IS NOT NULL AND coalesce(f.audience,'everyone') <> 'everyone' AND NOT public.r11_may_inspect(_uid) THEN RETURN false; END IF;
 SELECT role::text INTO role_name FROM public.user_roles WHERE user_id=_uid;
 IF coalesce(f.audience,'everyone')='signed_in' AND role_name IS NULL THEN RETURN false; END IF;
 IF f.audience='staff' AND coalesce(role_name,'') NOT IN ('editor','admin') THEN RETURN false; END IF;
 IF f.audience='admins' AND (role_name IS DISTINCT FROM 'admin' OR NOT public.is_active_admin(_uid)) THEN RETURN false; END IF;
 FOREACH parent IN ARRAY r.depends_on LOOP IF NOT public.feature_allowed(parent,_uid,_seen||_key) THEN RETURN false; END IF; END LOOP;
 IF cardinality(r.depends_on_any)>0 THEN FOREACH parent IN ARRAY r.depends_on_any LOOP any_ok:=any_ok OR public.feature_allowed(parent,_uid,_seen||_key); END LOOP; IF NOT any_ok THEN RETURN false; END IF; END IF;
 RETURN true;
END $$;


--
-- Name: feature_enabled(text, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_enabled(_key text, _seen text[] DEFAULT '{}'::text[]) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ DECLARE r public.feature_registry; on_state boolean; parent text; any_on boolean:=false; BEGIN SELECT * INTO r FROM public.feature_registry WHERE key=_key; IF NOT FOUND OR _key=ANY(_seen) THEN RETURN false; END IF; IF r.core THEN RETURN true; END IF; SELECT enabled INTO on_state FROM public.feature_flags WHERE key=_key; IF NOT coalesce(on_state,r.default_on) THEN RETURN false; END IF; FOREACH parent IN ARRAY r.depends_on LOOP IF NOT public.feature_enabled(parent,_seen||_key) THEN RETURN false; END IF; END LOOP; IF cardinality(r.depends_on_any)>0 THEN FOREACH parent IN ARRAY r.depends_on_any LOOP any_on:=any_on OR public.feature_enabled(parent,_seen||_key); END LOOP; IF NOT any_on THEN RETURN false; END IF; END IF; RETURN true; END $$;


--
-- Name: feature_event_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_event_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN RAISE EXCEPTION 'immutable_feature_history'; END $$;


--
-- Name: feature_flag_set(jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_flag_set(_changes jsonb, _reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE c jsonb; r public.feature_registry; prev public.feature_flags; old_on boolean; old_audience text; summary text; n integer:=0;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF _reason IS NULL OR length(btrim(_reason))<5 OR length(_reason)>1000 THEN RAISE EXCEPTION 'reason_required'; END IF;
 IF jsonb_typeof(_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(_changes)<1 OR jsonb_array_length(_changes)>100 THEN RAISE EXCEPTION 'invalid_changes'; END IF;
 IF (SELECT count(*)<>count(DISTINCT x->>'key') FROM jsonb_array_elements(_changes) x) THEN RAISE EXCEPTION 'duplicate_keys'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('feature_flags'));
 FOR c IN SELECT * FROM jsonb_array_elements(_changes) LOOP
  SELECT * INTO r FROM public.feature_registry WHERE key=c->>'key';
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_feature'; END IF; IF r.core THEN RAISE EXCEPTION 'core_feature'; END IF;
  IF jsonb_typeof(c->'enabled') IS DISTINCT FROM 'boolean' OR coalesce(c->>'audience','') NOT IN ('everyone','signed_in','staff','admins') THEN RAISE EXCEPTION 'invalid_feature_state'; END IF;
  SELECT * INTO prev FROM public.feature_flags WHERE key=r.key FOR UPDATE;
  old_on:=coalesce(prev.enabled,r.default_on); old_audience:=coalesce(prev.audience,'everyone');
  IF old_on=(c->>'enabled')::boolean AND old_audience=c->>'audience' THEN CONTINUE; END IF;
  INSERT INTO public.feature_flags(key,enabled,audience,updated_by,reason) VALUES(r.key,(c->>'enabled')::boolean,c->>'audience',auth.uid(),btrim(_reason)) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled,audience=excluded.audience,updated_by=excluded.updated_by,updated_at=now(),reason=excluded.reason;
  INSERT INTO public.feature_flag_events(key,old_enabled,new_enabled,old_audience,new_audience,reason,actor) VALUES(r.key,old_on,(c->>'enabled')::boolean,old_audience,c->>'audience',btrim(_reason),auth.uid());
  summary:=r.key||': '||CASE WHEN old_on THEN 'on' ELSE 'off' END||'→'||CASE WHEN (c->>'enabled')::boolean THEN 'on' ELSE 'off' END||' (audience '||old_audience||'→'||(c->>'audience')||'); '||btrim(_reason);
  PERFORM public.audit_record(auth.uid(),'feature.toggle',r.key,'success',summary); n:=n+1;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'changed',n);
END $$;


--
-- Name: feature_flags_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_flags_admin() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(f)) FROM public.feature_flags f),'[]');
END $$;


--
-- Name: feature_require(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_require(_key text, _uid uuid DEFAULT auth.uid()) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT public.feature_allowed(_key,_uid) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
END $$;


--
-- Name: feature_require_operation(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_require_operation(_key text) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN IF auth.role()='service_role' THEN IF NOT public.feature_enabled(_key) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF; ELSE PERFORM public.feature_require(_key,auth.uid()); END IF; END $$;


--
-- Name: feature_table_write_gate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feature_table_write_gate() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN PERFORM public.feature_require_operation(TG_ARGV[0]); IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;


--
-- Name: gov_action_progress(uuid, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_action_progress(_id uuid, _progress integer, _status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('read'); a public.gov_actions; st text; pr int;
BEGIN
  SELECT * INTO a FROM public.gov_actions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Action not found.'; END IF;
  IF NOT (public.gov_can_run(u) OR a.owner_user = u OR a.owner_member = public.gov_member_of(u)) THEN
    RAISE EXCEPTION 'Only the action owner or the committee can update it.' USING ERRCODE = '42501';
  END IF;
  st := coalesce(_status, CASE WHEN _progress >= 100 THEN 'done' WHEN _progress > 0 THEN 'in_progress' ELSE a.status END);
  pr := CASE WHEN st = 'done' THEN 100 ELSE least(greatest(coalesce(_progress, a.progress), 0), 99) END;
  UPDATE public.gov_actions SET status = st, progress = CASE WHEN st = 'cancelled' THEN a.progress ELSE pr END,
    done_at = CASE WHEN st = 'done' THEN coalesce(a.done_at, now()) ELSE NULL END, updated_at = now()
  WHERE id = _id;
END $$;


--
-- Name: gov_action_save(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_action_save(_id uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_actions (decision_id, item_id, title, owner_member, owner_user, due_on, created_by)
    VALUES (nullif(_p->>'decision_id', '')::uuid, nullif(_p->>'item_id', '')::uuid, _p->>'title',
      nullif(_p->>'owner_member', '')::uuid, nullif(_p->>'owner_user', '')::uuid, nullif(_p->>'due_on', '')::date, u)
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_actions SET title = coalesce(_p->>'title', title),
      owner_member = CASE WHEN _p ? 'owner_member' THEN nullif(_p->>'owner_member', '')::uuid ELSE owner_member END,
      owner_user = CASE WHEN _p ? 'owner_user' THEN nullif(_p->>'owner_user', '')::uuid ELSE owner_user END,
      due_on = CASE WHEN _p ? 'due_on' THEN nullif(_p->>'due_on', '')::date ELSE due_on END, updated_at = now()
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Action not found.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.action_saved', 'gov_actions:' || r, 'success', coalesce(_p->>'title', ''));
  RETURN r;
END $$;


--
-- Name: gov_agenda_order(uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_agenda_order(_meeting uuid, _ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run'); i int;
BEGIN
  FOR i IN 1 .. coalesce(array_length(_ids, 1), 0) LOOP
    UPDATE public.gov_items SET agenda_order = i WHERE id = _ids[i] AND meeting_id = _meeting;
  END LOOP;
END $$;


--
-- Name: gov_attendance_set(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_attendance_set(_meeting uuid, _member uuid, _status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _meeting AND stage IN ('planned', 'prepared', 'in_session')) THEN
    RAISE EXCEPTION 'Attendance can no longer be changed for this meeting.';
  END IF;
  INSERT INTO public.gov_attendance (meeting_id, member_id, status) VALUES (_meeting, _member, _status)
  ON CONFLICT (meeting_id, member_id) DO UPDATE SET status = excluded.status;
END $$;


--
-- Name: gov_can_read(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_can_read(_u uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT public.gov_self_or_staff(_u) AND public.feature_allowed('governance_committee', _u)
    AND NOT public.perm_service_denied(_u, 'committee.view')
    AND (public.gov_is_manager(_u) OR public.gov_member_of(_u) IS NOT NULL)
$$;


--
-- Name: gov_can_run(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_can_run(_u uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT public.gov_self_or_staff(_u) AND (public.gov_is_manager(_u)
    OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND role IN ('chair', 'secretary'))
      AND NOT public.perm_service_denied(_u, 'committee.manage')))
$$;


--
-- Name: gov_circulation_open(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_circulation_open(_item uuid, _days integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run'); cur public.gov_items; d int;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND OR cur.status <> 'in_review' THEN RAISE EXCEPTION 'Only items in review can be circulated.'; END IF;
  IF NOT public.gov_requirements_done(cur.requirements) THEN RAISE EXCEPTION 'Complete the item requirements before circulating it.'; END IF;
  SELECT coalesce(_days, circulation_days) INTO d FROM public.gov_settings WHERE id;
  IF d NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Choose between 1 and 60 days.'; END IF;
  DELETE FROM public.gov_votes WHERE item_id = _item;
  INSERT INTO public.gov_circulations (item_id, closes_at, opened_by) VALUES (_item, now() + make_interval(days => d), u)
  ON CONFLICT (item_id) DO UPDATE SET opened_at = now(), closes_at = excluded.closes_at, closed_at = NULL, opened_by = u;
  UPDATE public.gov_items SET status = 'in_circulation', updated_at = now() WHERE id = _item;
  PERFORM public.audit_record(u, 'gov.circulation_opened', 'gov_items:' || _item, 'success', d || ' days');
END $$;


--
-- Name: gov_decide(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_decide(_item uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run'); cur public.gov_items; ch text; t jsonb; o text := _p->>'outcome'; mstage text;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
  SELECT stage INTO mstage FROM public.gov_meetings WHERE id = cur.meeting_id;
  ch := CASE WHEN cur.status = 'scheduled' AND mstage = 'in_session' THEN 'meeting'
             WHEN cur.status = 'in_circulation' THEN 'circulation' END;
  IF ch IS NULL THEN RAISE EXCEPTION 'The item must be in a meeting in session or in circulation.'; END IF;
  IF o IS NULL OR o NOT IN ('approved', 'approved_with_conditions', 'rejected', 'changes_requested', 'deferred') THEN
    RAISE EXCEPTION 'Choose an outcome.';
  END IF;
  t := public.gov_tally(_item);
  IF o IN ('approved', 'approved_with_conditions', 'rejected') THEN
    IF NOT (t->>'quorum_met')::boolean THEN
      RAISE EXCEPTION 'Not enough votes: % cast, quorum is %.', (t->>'for')::int + (t->>'against')::int + (t->>'abstain')::int, coalesce(t->>'quorum', '0');
    END IF;
    IF o <> 'rejected' AND NOT (t->>'passed')::boolean THEN RAISE EXCEPTION 'The votes do not approve this item.'; END IF;
    IF o = 'rejected' AND (t->>'passed')::boolean THEN RAISE EXCEPTION 'The votes approve this item; it cannot be recorded as rejected.'; END IF;
  END IF;
  IF ch = 'circulation' AND o IN ('approved', 'approved_with_conditions', 'rejected')
     AND EXISTS (SELECT 1 FROM public.gov_circulations WHERE item_id = _item AND closes_at > now())
     AND (t->>'for')::int + (t->>'against')::int + (t->>'abstain')::int < (t->>'voters')::int THEN
    RAISE EXCEPTION 'Circulation is still open and not everyone has voted.';
  END IF;
  RETURN public.gov_record_decision(_item, ch, _p, t, u);
END $$;


--
-- Name: gov_decision_apply(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_decision_apply(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager'); d public.gov_decisions; i public.gov_items; r public.radar_items;
BEGIN
  SELECT * INTO d FROM public.gov_decisions WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR d.outcome NOT IN ('approved', 'approved_with_conditions') THEN RAISE EXCEPTION 'Only approvals can be applied.'; END IF;
  IF d.applied_at IS NOT NULL THEN RAISE EXCEPTION 'Already applied.'; END IF;
  SELECT * INTO i FROM public.gov_items WHERE id = d.item_id;
  IF i.technology_id IS NOT NULL AND i.proposed_ring IS NOT NULL THEN
    SELECT * INTO r FROM public.radar_items WHERE id = i.technology_id;
    IF FOUND AND r.data->>'ring' IS DISTINCT FROM i.proposed_ring THEN
      PERFORM public.radar_mutate_item('move', r.data || jsonb_build_object('id', r.id, 'ring', i.proposed_ring), r.revision,
        left('Committee decision GOV-' || i.ref || ': ' || d.decision, 500), 'manage');
    END IF;
  END IF;
  UPDATE public.gov_decisions SET applied_at = now(), applied_by = u WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.decision_applied', 'gov_decisions:' || _id, 'success', coalesce(i.proposed_ring, ''));
END $$;


--
-- Name: gov_decision_review(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_decision_review(_id uuid, _status text, _note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  UPDATE public.gov_decisions SET impact_status = _status, impact_note = left(coalesce(_note, ''), 2000), impact_recorded_at = now()
  WHERE id = _id AND outcome IN ('approved', 'approved_with_conditions');
  IF NOT FOUND THEN RAISE EXCEPTION 'Only approvals have an impact review.'; END IF;
  PERFORM public.audit_record(u, 'gov.impact_review', 'gov_decisions:' || _id, 'success', _status);
END $$;


--
-- Name: gov_exception_save(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_exception_save(_id uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_exceptions (technology_id, title, standard, rationale, decision_id, granted_on, expires_on, created_by)
    VALUES (nullif(_p->>'technology_id', ''), _p->>'title', coalesce(_p->>'standard', ''), coalesce(_p->>'rationale', ''),
      nullif(_p->>'decision_id', '')::uuid, coalesce(nullif(_p->>'granted_on', '')::date, current_date), (_p->>'expires_on')::date, u)
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_exceptions SET title = coalesce(_p->>'title', title), standard = coalesce(_p->>'standard', standard),
      rationale = coalesce(_p->>'rationale', rationale), expires_on = coalesce(nullif(_p->>'expires_on', '')::date, expires_on),
      status = coalesce(_p->>'status', status)
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Exception not found.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.exception_saved', 'gov_exceptions:' || r, 'success', coalesce(_p->>'status', ''));
  RETURN r;
END $$;


--
-- Name: gov_fast_track(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_fast_track(_item uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('read'); cur public.gov_items;
BEGIN
  IF NOT (public.is_active_admin(u) OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = u AND active AND role = 'chair')
          AND NOT public.perm_service_denied(u, 'committee.manage'))) THEN
    RAISE EXCEPTION 'Only the chair or an admin can use the fast track.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND OR cur.status NOT IN ('submitted', 'in_review') THEN RAISE EXCEPTION 'Only open items can be fast-tracked.'; END IF;
  IF NOT cur.fast_track OR cur.risk <> 'low' THEN RAISE EXCEPTION 'Only low-risk items marked for the fast track qualify.'; END IF;
  IF coalesce(_p->>'outcome', '') NOT IN ('approved', 'rejected', 'changes_requested') THEN RAISE EXCEPTION 'Choose approve, reject or request changes.'; END IF;
  RETURN public.gov_record_decision(_item, 'fast_track', _p, '{}'::jsonb, u);
END $$;


--
-- Name: gov_is_manager(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_is_manager(_u uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT _u IS NOT NULL AND public.gov_self_or_staff(_u) AND (public.is_active_admin(_u)
    OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND is_manager)
      AND NOT public.perm_service_denied(_u, 'committee.manage')))
$$;


--
-- Name: gov_is_recused(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_is_recused(_item uuid, _member uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT (auth.uid() IS NULL OR public.gov_can_read(auth.uid())) AND (
    EXISTS (SELECT 1 FROM public.gov_recusals WHERE item_id = _item AND member_id = _member)
    OR EXISTS (SELECT 1 FROM public.gov_items i JOIN public.gov_members m ON m.id = _member
               WHERE i.id = _item AND i.requested_by IS NOT NULL AND m.user_id = i.requested_by))
$$;


--
-- Name: gov_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    name text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    role text DEFAULT 'member'::text NOT NULL,
    is_manager boolean DEFAULT false NOT NULL,
    term_start date,
    term_end date,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_members_check CHECK (((term_end IS NULL) OR (term_start IS NULL) OR (term_end >= term_start))),
    CONSTRAINT gov_members_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120))),
    CONSTRAINT gov_members_role_check CHECK ((role = ANY (ARRAY['chair'::text, 'member'::text, 'secretary'::text, 'observer'::text]))),
    CONSTRAINT gov_members_title_check CHECK ((length(title) <= 120))
);


--
-- Name: gov_is_voter(public.gov_members); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_is_voter(m public.gov_members) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT m.active AND m.role IN ('chair', 'member')
    AND (m.term_start IS NULL OR m.term_start <= current_date)
    AND (m.term_end IS NULL OR m.term_end >= current_date)
$$;


--
-- Name: gov_item_ai_summary(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_item_ai_summary(_id uuid, _text text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  UPDATE public.gov_items SET ai_summary = left(coalesce(_text, ''), 4000), updated_at = now() WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
END $$;


--
-- Name: gov_item_from_request(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_item_from_request(_request uuid, _note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager'); q public.technology_requests; r uuid; sla int;
BEGIN
  SELECT * INTO q FROM public.technology_requests WHERE id = _request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found.'; END IF;
  IF q.status NOT IN ('pending', 'needs_info') THEN RAISE EXCEPTION 'Only open requests can go to the committee.'; END IF;
  IF EXISTS (SELECT 1 FROM public.gov_items WHERE request_id = _request AND status NOT IN ('decided', 'withdrawn')) THEN
    RAISE EXCEPTION 'This request is already with the committee.';
  END IF;
  SELECT decision_sla_days INTO sla FROM public.gov_settings WHERE id;
  INSERT INTO public.gov_items (kind, title, summary, technology_id, proposed_ring, request_id, requested_by, requirements, due_at, created_by)
  VALUES ('request', left(coalesce(nullif(q.payload->>'name', ''), 'Technology request'), 200),
    left(concat_ws(E'\n\n', nullif(q.payload->>'description', ''), nullif(q.payload->>'reason', ''), nullif(btrim(coalesce(_note, '')), '')), 4000),
    (SELECT id FROM public.radar_items WHERE id = q.item_id), nullif(q.payload->>'ring', ''), q.id, q.user_id,
    public.gov_requirements_template(), now() + make_interval(days => sla), u)
  RETURNING id INTO r;
  UPDATE public.technology_requests SET committee_outcome = 'pending', updated_at = now(),
    conversation = conversation || jsonb_build_array(jsonb_build_object('author', 'admin', 'userId', u, 'source', 'committee',
      'message', left('Sent to committee' || coalesce(nullif(': ' || btrim(coalesce(_note, '')), ': '), ''), 5000), 'date', now()))
  WHERE id = q.id;
  PERFORM public.audit_record(u, 'gov.item_from_request', 'gov_items:' || r, 'success', q.id::text);
  RETURN r;
END $$;


--
-- Name: gov_item_requirement(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_item_requirement(_id uuid, _key text, _done boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  UPDATE public.gov_items SET updated_at = now(), requirements = (
    SELECT coalesce(jsonb_agg(CASE WHEN r->>'key' = _key
      THEN r || jsonb_build_object('done', _done, 'by', u, 'at', now()) ELSE r END), '[]'::jsonb)
    FROM jsonb_array_elements(requirements) r)
  WHERE id = _id AND status NOT IN ('decided', 'withdrawn');
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found or already closed.'; END IF;
END $$;


--
-- Name: gov_item_save(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_item_save(_id uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid; cur public.gov_items; sla int;
BEGIN
  SELECT decision_sla_days INTO sla FROM public.gov_settings WHERE id;
  IF _id IS NULL THEN
    INSERT INTO public.gov_items (kind, title, summary, technology_id, proposed_ring, risk, fast_track, presenter_member,
      requirements, due_at, created_by, requested_by)
    VALUES (coalesce(_p->>'kind', 'other'), _p->>'title', coalesce(_p->>'summary', ''), nullif(_p->>'technology_id', ''),
      nullif(_p->>'proposed_ring', ''), coalesce(_p->>'risk', 'medium'), coalesce((_p->>'fast_track')::boolean, false),
      nullif(_p->>'presenter_member', '')::uuid, public.gov_requirements_template(), now() + make_interval(days => sla), u, NULL)
    RETURNING id INTO r;
  ELSE
    SELECT * INTO cur FROM public.gov_items WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
    IF cur.status IN ('decided', 'withdrawn') THEN RAISE EXCEPTION 'A decided or withdrawn item cannot be edited.'; END IF;
    UPDATE public.gov_items SET
      kind = coalesce(_p->>'kind', kind), title = coalesce(_p->>'title', title), summary = coalesce(_p->>'summary', summary),
      technology_id = CASE WHEN _p ? 'technology_id' THEN nullif(_p->>'technology_id', '') ELSE technology_id END,
      proposed_ring = CASE WHEN _p ? 'proposed_ring' THEN nullif(_p->>'proposed_ring', '') ELSE proposed_ring END,
      risk = coalesce(_p->>'risk', risk), fast_track = coalesce((_p->>'fast_track')::boolean, fast_track),
      presenter_member = CASE WHEN _p ? 'presenter_member' THEN nullif(_p->>'presenter_member', '')::uuid ELSE presenter_member END,
      updated_at = now()
    WHERE id = _id RETURNING id INTO r;
  END IF;
  PERFORM public.audit_record(u, 'gov.item_saved', 'gov_items:' || r, 'success', coalesce(_p->>'title', ''));
  RETURN r;
END $$;


--
-- Name: gov_item_schedule(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_item_schedule(_id uuid, _meeting uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run'); cur public.gov_items; m public.gov_meetings;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
  IF _meeting IS NULL THEN
    IF cur.status <> 'scheduled' OR EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = cur.meeting_id AND stage NOT IN ('planned', 'prepared')) THEN
      RAISE EXCEPTION 'Only items on a meeting that has not started can be taken off the agenda.';
    END IF;
    UPDATE public.gov_items SET status = 'in_review', meeting_id = NULL, updated_at = now() WHERE id = _id;
    RETURN;
  END IF;
  SELECT * INTO m FROM public.gov_meetings WHERE id = _meeting;
  IF NOT FOUND OR m.stage NOT IN ('planned', 'prepared') THEN RAISE EXCEPTION 'Items can only be added to a meeting that has not started.'; END IF;
  IF cur.status NOT IN ('in_review', 'scheduled') THEN RAISE EXCEPTION 'Move the item to review before scheduling it.'; END IF;
  IF NOT public.gov_requirements_done(cur.requirements) THEN RAISE EXCEPTION 'Complete the item requirements before scheduling it.'; END IF;
  UPDATE public.gov_items SET status = 'scheduled', meeting_id = _meeting, updated_at = now(),
    agenda_order = coalesce((SELECT max(agenda_order) + 1 FROM public.gov_items WHERE meeting_id = _meeting), 1)
  WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.item_scheduled', 'gov_items:' || _id, 'success', _meeting::text);
END $$;


--
-- Name: gov_item_set_status(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_item_set_status(_id uuid, _status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager'); cur public.gov_items;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found.'; END IF;
  IF NOT ((cur.status = 'submitted' AND _status = 'in_review')
       OR (cur.status IN ('submitted', 'in_review', 'scheduled') AND _status = 'withdrawn')) THEN
    RAISE EXCEPTION 'This status change is not allowed.';
  END IF;
  IF cur.status = 'scheduled' AND EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = cur.meeting_id AND stage = 'in_session') THEN
    RAISE EXCEPTION 'The item is being discussed in a meeting now.';
  END IF;
  UPDATE public.gov_items SET status = _status, meeting_id = CASE WHEN _status = 'withdrawn' THEN NULL ELSE meeting_id END, updated_at = now() WHERE id = _id;
  IF _status = 'withdrawn' AND cur.request_id IS NOT NULL THEN
    UPDATE public.technology_requests SET committee_outcome = NULL, updated_at = now() WHERE id = cur.request_id AND committee_outcome = 'pending';
  END IF;
  PERFORM public.audit_record(u, 'gov.item_status', 'gov_items:' || _id, 'success', cur.status || '->' || _status);
END $$;


--
-- Name: gov_meeting_advance(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_meeting_advance(_id uuid, _to text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run'); m public.gov_meetings; s public.gov_settings; n int; present int; q int;
BEGIN
  SELECT * INTO m FROM public.gov_meetings WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting not found.'; END IF;
  SELECT * INTO s FROM public.gov_settings WHERE id;
  IF m.stage = 'planned' AND _to = 'prepared' THEN
    IF NOT EXISTS (SELECT 1 FROM public.gov_items WHERE meeting_id = _id AND status = 'scheduled') THEN
      RAISE EXCEPTION 'Add at least one item to the agenda first.';
    END IF;
  ELSIF m.stage = 'prepared' AND _to = 'in_session' THEN
    SELECT count(*) INTO n FROM public.gov_members mm WHERE public.gov_is_voter(mm);
    SELECT count(*) INTO present FROM public.gov_attendance a JOIN public.gov_members mm ON mm.id = a.member_id
      WHERE a.meeting_id = _id AND a.status = 'present' AND public.gov_is_voter(mm);
    q := CASE WHEN n = 0 THEN NULL WHEN s.quorum_mode = 'fixed' AND s.quorum_fixed > 0 THEN least(s.quorum_fixed, n) ELSE floor(n / 2.0)::int + 1 END;
    IF q IS NULL OR present < q THEN
      RAISE EXCEPTION 'Quorum not met: % of % voting members present.', present, coalesce(q, 0);
    END IF;
    UPDATE public.gov_meetings SET quorum_required = q, opened_at = now() WHERE id = _id;
  ELSIF m.stage = 'in_session' AND _to = 'minutes' THEN
    IF EXISTS (SELECT 1 FROM public.gov_items WHERE meeting_id = _id AND status = 'scheduled') THEN
      RAISE EXCEPTION 'Decide or defer every agenda item first.';
    END IF;
    INSERT INTO public.gov_minutes (meeting_id) VALUES (_id) ON CONFLICT DO NOTHING;
  ELSIF m.stage = 'minutes' AND _to = 'closed' THEN
    IF NOT EXISTS (SELECT 1 FROM public.gov_minutes WHERE meeting_id = _id AND status = 'approved') THEN
      RAISE EXCEPTION 'Approve the minutes before closing the meeting.';
    END IF;
    UPDATE public.gov_meetings SET closed_at = now() WHERE id = _id;
  ELSE
    RAISE EXCEPTION 'A meeting cannot move from % to %.', m.stage, _to;
  END IF;
  UPDATE public.gov_meetings SET stage = _to WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.meeting_advanced', 'gov_meetings:' || _id, 'success', m.stage || '->' || _to);
END $$;


--
-- Name: gov_meeting_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_meeting_delete(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _id AND stage IN ('planned', 'prepared')) THEN
    RAISE EXCEPTION 'Only a meeting that has not started can be deleted.';
  END IF;
  UPDATE public.gov_items SET status = 'in_review', meeting_id = NULL, updated_at = now() WHERE meeting_id = _id AND status = 'scheduled';
  DELETE FROM public.gov_meetings WHERE id = _id;
  PERFORM public.audit_record(u, 'gov.meeting_deleted', 'gov_meetings:' || _id, 'success', '');
END $$;


--
-- Name: gov_meeting_save(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_meeting_save(_id uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_meetings (title, scheduled_at, location, created_by)
    VALUES (_p->>'title', (_p->>'scheduled_at')::timestamptz, coalesce(_p->>'location', ''), u) RETURNING id INTO r;
  ELSE
    UPDATE public.gov_meetings SET title = coalesce(_p->>'title', title),
      scheduled_at = coalesce((_p->>'scheduled_at')::timestamptz, scheduled_at), location = coalesce(_p->>'location', location)
    WHERE id = _id AND stage IN ('planned', 'prepared') RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Only a meeting that has not started can be edited.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.meeting_saved', 'gov_meetings:' || r, 'success', coalesce(_p->>'title', ''));
  RETURN r;
END $$;


--
-- Name: gov_member_of(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_member_of(_u uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT id FROM public.gov_members WHERE user_id = _u AND active AND public.gov_self_or_staff(_u) LIMIT 1
$$;


--
-- Name: gov_member_save(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_member_save(_id uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid;
BEGIN
  IF (_p->>'is_manager')::boolean AND NOT public.is_active_admin(u) THEN
    RAISE EXCEPTION 'Only an admin can make someone a committee manager.' USING ERRCODE = '42501';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.gov_members (user_id, name, title, role, is_manager, term_start, term_end, active)
    VALUES (nullif(_p->>'user_id', '')::uuid, _p->>'name', coalesce(_p->>'title', ''), coalesce(_p->>'role', 'member'),
      coalesce((_p->>'is_manager')::boolean, false), nullif(_p->>'term_start', '')::date, nullif(_p->>'term_end', '')::date,
      coalesce((_p->>'active')::boolean, true))
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_members SET
      user_id = CASE WHEN _p ? 'user_id' THEN nullif(_p->>'user_id', '')::uuid ELSE user_id END,
      name = coalesce(_p->>'name', name), title = coalesce(_p->>'title', title), role = coalesce(_p->>'role', role),
      is_manager = CASE WHEN public.is_active_admin(u) THEN coalesce((_p->>'is_manager')::boolean, is_manager) ELSE is_manager END,
      term_start = CASE WHEN _p ? 'term_start' THEN nullif(_p->>'term_start', '')::date ELSE term_start END,
      term_end = CASE WHEN _p ? 'term_end' THEN nullif(_p->>'term_end', '')::date ELSE term_end END,
      active = coalesce((_p->>'active')::boolean, active)
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Member not found.'; END IF;
  END IF;
  PERFORM public.audit_record(u, 'gov.member_saved', 'gov_members:' || r, 'success', coalesce(_p->>'role', ''));
  RETURN r;
END $$;


--
-- Name: gov_metrics(timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_metrics(_from timestamp with time zone, _to timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('read'); r jsonb;
BEGIN
  WITH dec AS (
    SELECT d.*, i.submitted_at, i.due_at FROM public.gov_decisions d JOIN public.gov_items i ON i.id = d.item_id
    WHERE d.decided_at >= _from AND d.decided_at < _to
  ), fin AS (SELECT * FROM dec WHERE outcome IN ('approved', 'approved_with_conditions', 'rejected')),
  act AS (SELECT * FROM public.gov_actions WHERE status <> 'cancelled' AND created_at < _to
            AND (created_at >= _from OR status IN ('open', 'in_progress'))),
  meet AS (SELECT id FROM public.gov_meetings WHERE opened_at >= _from AND opened_at < _to)
  SELECT jsonb_build_object(
    'waiting', (SELECT count(*) FROM public.gov_items WHERE status IN ('submitted', 'in_review', 'scheduled', 'in_circulation')),
    'past_due', (SELECT count(*) FROM public.gov_items WHERE status IN ('submitted', 'in_review', 'scheduled', 'in_circulation') AND due_at < now()),
    'by_status', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status, count(*) n FROM public.gov_items GROUP BY status) s),
    'decisions', (SELECT count(*) FROM fin),
    'outcomes', (SELECT coalesce(jsonb_object_agg(outcome, n), '{}') FROM (SELECT outcome, count(*) n FROM dec GROUP BY outcome) o),
    'channels', (SELECT coalesce(jsonb_object_agg(channel, n), '{}') FROM (SELECT channel, count(*) n FROM fin GROUP BY channel) c),
    'avg_lead_days', (SELECT round(avg(extract(epoch FROM decided_at - submitted_at) / 86400)::numeric, 1) FROM fin),
    'decided_on_time', (SELECT count(*) FROM fin WHERE decided_at <= due_at),
    'actions_total', (SELECT count(*) FROM act),
    'actions_done', (SELECT count(*) FROM act WHERE status = 'done'),
    'actions_done_on_time', (SELECT count(*) FROM act WHERE status = 'done' AND (due_on IS NULL OR done_at::date <= due_on)),
    'actions_overdue', (SELECT count(*) FROM public.gov_actions WHERE status IN ('open', 'in_progress') AND due_on < current_date),
    'impact_reviewed', (SELECT count(*) FROM public.gov_decisions WHERE impact_status IS NOT NULL AND impact_recorded_at >= _from AND impact_recorded_at < _to),
    'impact_achieved', (SELECT count(*) FROM public.gov_decisions WHERE impact_status = 'achieved' AND impact_recorded_at >= _from AND impact_recorded_at < _to),
    'reviews_due', (SELECT count(*) FROM public.gov_decisions WHERE review_on <= current_date AND impact_status IS NULL AND outcome IN ('approved', 'approved_with_conditions')),
    'conditions_expiring', (SELECT count(*) FROM public.gov_decisions WHERE outcome = 'approved_with_conditions' AND condition_expires BETWEEN current_date AND current_date + 30),
    'exceptions_active', (SELECT count(*) FROM public.gov_exceptions WHERE status = 'active' AND expires_on >= current_date),
    'exceptions_expiring', (SELECT count(*) FROM public.gov_exceptions WHERE status = 'active' AND expires_on BETWEEN current_date AND current_date + 30),
    'not_applied', (SELECT count(*) FROM public.gov_decisions WHERE outcome IN ('approved', 'approved_with_conditions') AND applied_at IS NULL),
    'by_month', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', m, 'decisions', n) ORDER BY m), '[]')
                 FROM (SELECT to_char(decided_at, 'YYYY-MM') m, count(*) n FROM fin GROUP BY 1) bm),
    'meetings', (SELECT count(*) FROM meet),
    'members', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'role', m.role, 'title', m.title, 'is_manager', m.is_manager, 'active', m.active,
        'term_start', m.term_start, 'term_end', m.term_end, 'user_id', m.user_id,
        'meetings', (SELECT count(*) FROM public.gov_attendance a WHERE a.member_id = m.id AND a.meeting_id IN (SELECT id FROM meet)),
        'present', (SELECT count(*) FROM public.gov_attendance a WHERE a.member_id = m.id AND a.status = 'present' AND a.meeting_id IN (SELECT id FROM meet)),
        'votes', (SELECT count(*) FROM public.gov_votes v WHERE v.member_id = m.id AND v.cast_at >= _from AND v.cast_at < _to),
        'open_actions', (SELECT count(*) FROM public.gov_actions x WHERE x.owner_member = m.id AND x.status IN ('open', 'in_progress')),
        'overdue_actions', (SELECT count(*) FROM public.gov_actions x WHERE x.owner_member = m.id AND x.status IN ('open', 'in_progress') AND x.due_on < current_date))
        ORDER BY m.active DESC, m.role, m.name), '[]') FROM public.gov_members m)
  ) INTO r;
  RETURN r;
END $$;


--
-- Name: gov_minutes_approve(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_minutes_approve(_meeting uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := auth.uid();
BEGIN
  PERFORM public.gov_require('read');
  IF NOT (public.gov_is_manager(u) OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = u AND active AND role = 'chair')
          AND NOT public.perm_service_denied(u, 'committee.manage'))) THEN
    RAISE EXCEPTION 'Only the chair or a manager can approve minutes.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.gov_minutes SET status = 'approved', approved_by = u, approved_at = now()
  WHERE meeting_id = _meeting AND status = 'draft' AND length(btrim(body)) > 0
    AND EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _meeting AND stage = 'minutes');
  IF NOT FOUND THEN RAISE EXCEPTION 'Write the minutes and finish the session before approving.'; END IF;
  PERFORM public.audit_record(u, 'gov.minutes_approved', 'gov_meetings:' || _meeting, 'success', '');
END $$;


--
-- Name: gov_minutes_save(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_minutes_save(_meeting uuid, _body text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _meeting AND stage IN ('in_session', 'minutes')) THEN
    RAISE EXCEPTION 'Minutes can be written during and after the session, before closing.';
  END IF;
  INSERT INTO public.gov_minutes (meeting_id, body) VALUES (_meeting, left(coalesce(_body, ''), 50000))
  ON CONFLICT (meeting_id) DO UPDATE SET body = excluded.body, updated_at = now() WHERE gov_minutes.status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved minutes are locked.'; END IF;
END $$;


--
-- Name: gov_public_decisions(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_public_decisions(_technology text DEFAULT NULL::text) RETURNS TABLE(ref bigint, title text, technology_id text, proposed_ring text, outcome text, channel text, decision text, consequences text, conditions text, condition_expires date, decided_at timestamp with time zone, applied boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT i.ref, i.title, i.technology_id, i.proposed_ring, d.outcome, d.channel, d.decision, d.consequences, d.conditions,
    d.condition_expires, d.decided_at, d.applied_at IS NOT NULL
  FROM public.gov_decisions d JOIN public.gov_items i ON i.id = d.item_id
  WHERE d.is_public AND d.outcome IN ('approved', 'approved_with_conditions', 'rejected')
    AND public.feature_allowed('governance_committee', auth.uid())
    AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid())
    AND (_technology IS NULL OR i.technology_id = _technology)
  ORDER BY d.decided_at DESC
  LIMIT 500
$$;


--
-- Name: gov_record_decision(uuid, text, jsonb, jsonb, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_record_decision(_item uuid, _channel text, _p jsonb, _t jsonb, _u uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE cur public.gov_items; o text := _p->>'outcome'; d uuid; final boolean;
BEGIN
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  final := o IN ('approved', 'approved_with_conditions', 'rejected');
  INSERT INTO public.gov_decisions (item_id, meeting_id, channel, outcome, context, options, decision, consequences, conditions,
    condition_expires, review_on, votes_for, votes_against, votes_abstain, quorum_required, is_public, decided_by)
  VALUES (_item, CASE WHEN _channel = 'meeting' THEN cur.meeting_id END, _channel, o, coalesce(_p->>'context', ''),
    coalesce(_p->>'options', ''), coalesce(_p->>'decision', ''), coalesce(_p->>'consequences', ''), coalesce(_p->>'conditions', ''),
    nullif(_p->>'condition_expires', '')::date, nullif(_p->>'review_on', '')::date,
    coalesce((_t->>'for')::int, 0), coalesce((_t->>'against')::int, 0), coalesce((_t->>'abstain')::int, 0),
    (_t->>'quorum')::int, coalesce((_p->>'is_public')::boolean, true), _u)
  RETURNING id INTO d;
  UPDATE public.gov_items SET
    status = CASE WHEN final THEN 'decided' ELSE 'in_review' END,
    meeting_id = CASE WHEN final THEN meeting_id ELSE NULL END,
    decided_at = CASE WHEN final THEN now() ELSE decided_at END, updated_at = now()
  WHERE id = _item;
  UPDATE public.gov_circulations SET closed_at = now() WHERE item_id = _item AND closed_at IS NULL;
  PERFORM public.gov_sync_request(cur, o, _p->>'decision', _u);
  IF final AND public.webhook_wants('committee_decision') THEN
    INSERT INTO public.team_webhook_queue (item_id, from_ring, to_ring, event, summary)
    SELECT coalesce(cur.technology_id, ''), r.data->>'ring', coalesce(cur.proposed_ring, ''), 'committee_decision',
      jsonb_strip_nulls(jsonb_build_object('name', left(coalesce(r.data->>'name', cur.title), 150), 'outcome', o, 'decidedBy', 'committee'))
    FROM (SELECT 1) one LEFT JOIN public.radar_items r ON r.id = cur.technology_id;
  END IF;
  PERFORM public.audit_record(_u, 'gov.decision', 'gov_items:' || _item, 'success', _channel || ':' || o);
  RETURN d;
END $$;


--
-- Name: gov_recusal_set(uuid, uuid, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_recusal_set(_item uuid, _member uuid, _on boolean, _note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('read');
BEGIN
  IF NOT (public.gov_can_run(u) OR public.gov_member_of(u) = _member) THEN
    RAISE EXCEPTION 'You can only declare your own conflicts.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gov_items WHERE id = _item AND status IN ('decided', 'withdrawn')) THEN
    RAISE EXCEPTION 'The item is closed.';
  END IF;
  IF _on THEN
    INSERT INTO public.gov_recusals (item_id, member_id, note) VALUES (_item, _member, coalesce(_note, '')) ON CONFLICT DO NOTHING;
    DELETE FROM public.gov_votes WHERE item_id = _item AND member_id = _member;
  ELSE
    DELETE FROM public.gov_recusals WHERE item_id = _item AND member_id = _member;
  END IF;
  PERFORM public.audit_record(u, 'gov.recusal', 'gov_items:' || _item, 'success', _member || ':' || _on);
END $$;


--
-- Name: gov_reminder_counts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_reminder_counts() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT jsonb_build_object(
    'released', (SELECT notices_released FROM public.gov_settings WHERE id),
    'overdue_actions', (SELECT count(*) FROM public.gov_actions WHERE status IN ('open', 'in_progress') AND due_on < current_date),
    'conditions_expiring', (SELECT count(*) FROM public.gov_decisions WHERE outcome = 'approved_with_conditions' AND condition_expires BETWEEN current_date AND current_date + 14),
    'exceptions_expiring', (SELECT count(*) FROM public.gov_exceptions WHERE status = 'active' AND expires_on BETWEEN current_date AND current_date + 14),
    'reviews_due', (SELECT count(*) FROM public.gov_decisions WHERE review_on <= current_date AND impact_status IS NULL AND outcome IN ('approved', 'approved_with_conditions')),
    'circulations_closing', (SELECT count(*) FROM public.gov_circulations WHERE closed_at IS NULL AND closes_at < now() + interval '1 day'))
$$;


--
-- Name: gov_require(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_require(_level text) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL OR NOT public.feature_allowed('governance_committee', u) THEN
    RAISE EXCEPTION 'The governance committee is not available.' USING ERRCODE = '42501';
  END IF;
  IF public.perm_service_denied(u, 'committee.view') THEN
    RAISE EXCEPTION 'You do not have permission for this committee action.' USING ERRCODE = '42501';
  END IF;
  IF (_level = 'manager' AND NOT public.gov_is_manager(u))
     OR (_level = 'run' AND NOT public.gov_can_run(u))
     OR (_level = 'read' AND NOT public.gov_can_read(u))
     OR (_level = 'admin' AND NOT public.is_active_admin(u)) THEN
    RAISE EXCEPTION 'You do not have permission for this committee action.' USING ERRCODE = '42501';
  END IF;
  RETURN u;
END $$;


--
-- Name: gov_requirements_done(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_requirements_done(_r jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_r, '[]'::jsonb)) x WHERE NOT coalesce((x->>'done')::boolean, false))
$$;


--
-- Name: gov_requirements_template(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_requirements_template() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', r->>'key', 'label', r->>'label', 'done', false)), '[]'::jsonb)
  FROM public.gov_settings s, jsonb_array_elements(s.requirements) r WHERE s.id
$$;


--
-- Name: gov_self_or_staff(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_self_or_staff(_u uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT auth.uid() IS NULL OR _u = auth.uid() OR public.is_active_admin(auth.uid())
$$;


--
-- Name: gov_settings_save(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_settings_save(_p jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('admin');
BEGIN
  UPDATE public.gov_settings SET
    quorum_mode = coalesce(_p->>'quorum_mode', quorum_mode),
    quorum_fixed = coalesce((_p->>'quorum_fixed')::int, quorum_fixed),
    majority_rule = coalesce(_p->>'majority_rule', majority_rule),
    decision_sla_days = coalesce((_p->>'decision_sla_days')::int, decision_sla_days),
    circulation_days = coalesce((_p->>'circulation_days')::int, circulation_days),
    requirements = CASE WHEN jsonb_typeof(_p->'requirements') = 'array' THEN _p->'requirements' ELSE requirements END,
    notices_released = coalesce((_p->>'notices_released')::boolean, notices_released),
    updated_at = now(), updated_by = u
  WHERE id;
  PERFORM public.audit_record(u, 'gov.settings_saved', 'gov_settings', 'success', left(_p::text, 500));
END $$;


--
-- Name: gov_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ref bigint NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    title text NOT NULL,
    summary text DEFAULT ''::text NOT NULL,
    technology_id text,
    proposed_ring text,
    request_id uuid,
    requested_by uuid,
    presenter_member uuid,
    risk text DEFAULT 'medium'::text NOT NULL,
    fast_track boolean DEFAULT false NOT NULL,
    status text DEFAULT 'submitted'::text NOT NULL,
    requirements jsonb DEFAULT '[]'::jsonb NOT NULL,
    meeting_id uuid,
    agenda_order integer DEFAULT 0 NOT NULL,
    ai_summary text DEFAULT ''::text NOT NULL,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    due_at timestamp with time zone NOT NULL,
    decided_at timestamp with time zone,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_items_ai_summary_check CHECK ((length(ai_summary) <= 4000)),
    CONSTRAINT gov_items_check CHECK (((NOT fast_track) OR (risk = 'low'::text))),
    CONSTRAINT gov_items_kind_check CHECK ((kind = ANY (ARRAY['request'::text, 'ring_move'::text, 'new_technology'::text, 'retire'::text, 'policy'::text, 'exception'::text, 'other'::text]))),
    CONSTRAINT gov_items_proposed_ring_check CHECK (((proposed_ring IS NULL) OR (proposed_ring = ANY (ARRAY['adopt'::text, 'trial'::text, 'assess'::text, 'hold'::text])))),
    CONSTRAINT gov_items_risk_check CHECK ((risk = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
    CONSTRAINT gov_items_status_check CHECK ((status = ANY (ARRAY['submitted'::text, 'in_review'::text, 'scheduled'::text, 'in_circulation'::text, 'decided'::text, 'withdrawn'::text]))),
    CONSTRAINT gov_items_summary_check CHECK ((length(summary) <= 4000)),
    CONSTRAINT gov_items_title_check CHECK (((length(btrim(title)) >= 3) AND (length(btrim(title)) <= 200)))
);


--
-- Name: gov_sync_request(public.gov_items, text, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_sync_request(_item public.gov_items, _outcome text, _text text, _actor uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE q public.technology_requests; o text; label text; label_ar text; msg text; nm text;
BEGIN
  IF _item.request_id IS NULL THEN RETURN; END IF;
  SELECT * INTO q FROM public.technology_requests WHERE id = _item.request_id FOR UPDATE;
  IF NOT FOUND OR q.status NOT IN ('pending', 'needs_info') THEN RETURN; END IF;
  o := CASE _outcome WHEN 'approved_with_conditions' THEN 'approved' ELSE _outcome END;
  label := CASE o WHEN 'approved' THEN 'Approved' WHEN 'rejected' THEN 'Rejected' WHEN 'changes_requested' THEN 'Needs info' ELSE 'Deferred' END;
  label_ar := CASE o WHEN 'approved' THEN 'تمت الموافقة' WHEN 'rejected' THEN 'مرفوض' WHEN 'changes_requested' THEN 'طُلبت تعديلات' ELSE 'مؤجل' END;
  msg := 'Committee decision: ' || label || coalesce(nullif(' — ' || btrim(coalesce(_text, '')), ' — '), '');
  UPDATE public.technology_requests SET committee_outcome = o,
    status = CASE o WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' WHEN 'changes_requested' THEN 'needs_info' ELSE status END,
    stage = CASE WHEN o IN ('approved', 'rejected') THEN 'decided' ELSE stage END,
    decided_at = CASE WHEN o IN ('approved', 'rejected') THEN now() ELSE decided_at END,
    stage_due_at = CASE WHEN o IN ('approved', 'rejected') THEN NULL ELSE stage_due_at END,
    updated_at = now(),
    conversation = conversation || jsonb_build_array(jsonb_build_object('author', 'admin', 'userId', _actor,
      'action', CASE o WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' WHEN 'changes_requested' THEN 'needs_info' ELSE 'committee_deferred' END,
      'source', 'committee', 'message', left(msg, 5000), 'date', now()))
  WHERE id = q.id;
  INSERT INTO public.request_decisions (request_id, round, stage, action, actor_id, reason, details)
  VALUES (q.id, q.round, q.stage, 'committee_outcome', _actor, left(msg, 5000), jsonb_build_object('outcome', o, 'gov_item', _item.id));
  nm := left(coalesce(q.payload->>'name', 'request'), 120);
  PERFORM public.notify_request_owner(q, 'request-committee:' || _item.id || ':' || o,
    'Committee decision on your request “' || nm || '”: ' || label, 'قرار اللجنة بشأن طلبك “' || nm || '”: ' || label_ar);
END $$;


--
-- Name: gov_tally(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_tally(_item uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.gov_settings; n int; q int; f int; a int; ab int; passed boolean;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.gov_can_read(auth.uid()) THEN
    RAISE EXCEPTION 'You do not have permission for this committee action.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.gov_settings WHERE id;
  SELECT count(*) INTO n FROM public.gov_members m WHERE public.gov_is_voter(m) AND NOT public.gov_is_recused(_item, m.id);
  q := CASE WHEN n = 0 THEN NULL WHEN s.quorum_mode = 'fixed' AND s.quorum_fixed > 0 THEN least(s.quorum_fixed, n) ELSE floor(n / 2.0)::int + 1 END;
  SELECT count(*) FILTER (WHERE v.vote = 'approve'), count(*) FILTER (WHERE v.vote = 'reject'), count(*) FILTER (WHERE v.vote = 'abstain')
    INTO f, a, ab
    FROM public.gov_votes v JOIN public.gov_members m ON m.id = v.member_id
   WHERE v.item_id = _item AND public.gov_is_voter(m) AND NOT public.gov_is_recused(_item, m.id);
  passed := CASE s.majority_rule
    WHEN 'unanimous' THEN f > 0 AND a = 0
    WHEN 'two_thirds' THEN f > 0 AND f * 3 >= (f + a) * 2
    ELSE f > a END;
  RETURN jsonb_build_object('voters', n, 'quorum', q, 'for', f, 'against', a, 'abstain', ab,
    'quorum_met', q IS NOT NULL AND f + a + ab >= q, 'passed', passed, 'rule', s.majority_rule);
END $$;


--
-- Name: gov_target_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_target_delete(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager');
BEGIN
  DELETE FROM public.gov_targets WHERE id = _id;
END $$;


--
-- Name: gov_target_save(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_target_save(_id uuid, _p jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('manager'); r uuid;
BEGIN
  IF _id IS NULL THEN
    INSERT INTO public.gov_targets (period, title, metric, target, manual_value, owner_member)
    VALUES (_p->>'period', _p->>'title', _p->>'metric', (_p->>'target')::numeric, nullif(_p->>'manual_value', '')::numeric,
      nullif(_p->>'owner_member', '')::uuid)
    RETURNING id INTO r;
  ELSE
    UPDATE public.gov_targets SET period = coalesce(_p->>'period', period), title = coalesce(_p->>'title', title),
      metric = coalesce(_p->>'metric', metric), target = coalesce((_p->>'target')::numeric, target),
      manual_value = CASE WHEN _p ? 'manual_value' THEN nullif(_p->>'manual_value', '')::numeric ELSE manual_value END,
      owner_member = CASE WHEN _p ? 'owner_member' THEN nullif(_p->>'owner_member', '')::uuid ELSE owner_member END
    WHERE id = _id RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Target not found.'; END IF;
  END IF;
  RETURN r;
END $$;


--
-- Name: gov_vote_cast(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_vote_cast(_item uuid, _vote text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('read'); me uuid := public.gov_member_of(auth.uid());
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'You are not a committee member.' USING ERRCODE = '42501'; END IF;
  PERFORM public.gov_vote_write(_item, me, _vote, u);
END $$;


--
-- Name: gov_vote_open(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_vote_open(_item uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE
    WHEN NOT (auth.uid() IS NULL OR public.gov_can_read(auth.uid())) THEN NULL
    WHEN i.status = 'scheduled' AND m.stage = 'in_session' THEN 'meeting'
    WHEN i.status = 'in_circulation' AND c.closed_at IS NULL AND c.closes_at > now() THEN 'circulation'
    ELSE NULL END
  FROM public.gov_items i LEFT JOIN public.gov_meetings m ON m.id = i.meeting_id
  LEFT JOIN public.gov_circulations c ON c.item_id = i.id WHERE i.id = _item
$$;


--
-- Name: gov_vote_record(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_vote_record(_item uuid, _member uuid, _vote text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE u uuid := public.gov_require('run');
BEGIN
  IF public.gov_vote_open(_item) IS DISTINCT FROM 'meeting' THEN RAISE EXCEPTION 'Votes can be recorded only during a meeting.'; END IF;
  PERFORM public.gov_vote_write(_item, _member, _vote, u);
END $$;


--
-- Name: gov_vote_write(uuid, uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gov_vote_write(_item uuid, _member uuid, _vote text, _by uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE ch text; m public.gov_members;
BEGIN
  -- Serialise with gov_decide (which holds FOR UPDATE on the item) before checking the channel.
  PERFORM 1 FROM public.gov_items WHERE id = _item FOR SHARE;
  ch := public.gov_vote_open(_item);
  IF ch IS NULL THEN RAISE EXCEPTION 'Voting is not open for this item.'; END IF;
  SELECT * INTO m FROM public.gov_members WHERE id = _member;
  IF NOT FOUND OR NOT public.gov_is_voter(m) THEN RAISE EXCEPTION 'Only active chairs and members vote.'; END IF;
  IF public.gov_is_recused(_item, _member) THEN RAISE EXCEPTION 'This member is recused from the item.'; END IF;
  INSERT INTO public.gov_votes (item_id, member_id, vote, channel, recorded_by) VALUES (_item, _member, _vote, ch, _by)
  ON CONFLICT (item_id, member_id) DO UPDATE SET vote = excluded.vote, channel = excluded.channel, cast_at = now(), recorded_by = excluded.recorded_by;
END $$;


--
-- Name: governance_next_stage(text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.governance_next_stage(_stage text, _financial boolean) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT CASE _stage WHEN 'triage' THEN 'architecture' WHEN 'architecture' THEN 'security'
  WHEN 'security' THEN CASE WHEN _financial THEN 'financial' ELSE 'committee' END
  WHEN 'financial' THEN 'committee' ELSE NULL END
$$;


--
-- Name: governance_policy_save(integer, boolean, boolean, boolean, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.governance_policy_save(_quorum integer, _allow_self_approval boolean, _allow_reopen boolean, _financial_default boolean, _sla_days jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE k text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admins only'; END IF;
 IF _quorum IS NULL OR _quorum NOT BETWEEN 1 AND 9 THEN RAISE EXCEPTION 'Quorum must be between 1 and 9'; END IF;
 IF jsonb_typeof(_sla_days) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid SLA'; END IF;
 FOREACH k IN ARRAY ARRAY['triage','architecture','security','financial','committee'] LOOP
  IF jsonb_typeof(_sla_days->k) IS DISTINCT FROM 'number' OR (_sla_days->>k)::numeric NOT BETWEEN 1 AND 90 OR (_sla_days->>k)::numeric <> floor((_sla_days->>k)::numeric) THEN RAISE EXCEPTION 'SLA days must be whole numbers from 1 to 90'; END IF;
 END LOOP;
 UPDATE public.governance_policy SET quorum=_quorum, allow_self_approval=coalesce(_allow_self_approval,false), allow_reopen=coalesce(_allow_reopen,true), financial_default=coalesce(_financial_default,false),
  sla_days=jsonb_build_object('triage',(_sla_days->>'triage')::int,'architecture',(_sla_days->>'architecture')::int,'security',(_sla_days->>'security')::int,'financial',(_sla_days->>'financial')::int,'committee',(_sla_days->>'committee')::int),
  updated_at=now(), updated_by=auth.uid() WHERE id;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'governance_policy_save','governance_policy',_quorum::text);
 RETURN (SELECT to_jsonb(g) FROM public.governance_policy g WHERE id);
END $$;


--
-- Name: governance_reviewers(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.governance_reviewers() RETURNS TABLE(user_id uuid, email text, role text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admins only'; END IF;
 RETURN QUERY SELECT r.user_id, u.email::text, r.role::text FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id WHERE r.role::text IN ('admin','editor') ORDER BY u.email;
END $$;


--
-- Name: governance_set_git_sync_mode(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.governance_set_git_sync_mode(_mode text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _mode NOT IN ('direct','proposal') THEN RAISE EXCEPTION 'invalid_mode'; END IF;
  UPDATE public.governance_policy SET git_sync_mode=_mode, updated_at=now(), updated_by=auth.uid() WHERE id;
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'governance.git_sync_mode', 'governance_policy', 'mode=' || _mode);
  RETURN _mode;
END $$;


--
-- Name: governance_set_static_sync_secret(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.governance_set_static_sync_secret(_allow boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _allow IS NULL THEN RAISE EXCEPTION 'invalid_value' USING ERRCODE='22023'; END IF;
  UPDATE public.governance_policy SET allow_static_sync_secret=_allow, updated_at=now(), updated_by=auth.uid() WHERE id;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (auth.uid(), 'governance.static_sync_secret', 'governance_policy', 'allow=' || _allow::text);
  RETURN _allow;
END $$;


--
-- Name: guard_last_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_last_admin() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    perform pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
    if not exists (
      select 1 from public.user_roles r join auth.users u on u.id = r.user_id
      where r.role = 'admin' and r.user_id <> old.user_id
        and (u.banned_until is null or u.banned_until <= now())
    ) then
      raise exception 'last_admin' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end $$;


--
-- Name: handle_first_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_first_admin() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if public.signup_email_allowed(new.email, new.email_confirmed_at is not null) then
    insert into public.user_roles(user_id, role) values (new.id, 'viewer')
    on conflict (user_id) do nothing;
  else
    perform public.audit_record(new.id, 'signup_domain_refused', coalesce(new.email,''), 'denied', 'no role granted');
  end if;
  return new;
end $$;


--
-- Name: has_role(uuid, public.app_role); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
     and public.is_not_suspended(_user_id)
     and public.session_policy_ok(_user_id, _role)
$$;


--
-- Name: history_date(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.history_date(_v text) RETURNS date
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE t text := btrim(coalesce(_v, ''));
BEGIN
  IF t ~ '^\d{4}-\d{2}$' THEN
    RETURN make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, 1);
  ELSIF t ~ '^\d{4}-\d{2}-\d{2}' THEN
    RETURN make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, substr(t, 9, 2)::int);
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN NULL;
END $_$;


--
-- Name: history_keep_latest(jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.history_keep_latest(_h jsonb, _n integer DEFAULT 50) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE WHEN jsonb_typeof(_h) <> 'array' THEN '[]'::jsonb
              WHEN jsonb_array_length(_h) <= _n THEN _h
              ELSE (SELECT jsonb_agg(e ORDER BY i) FROM jsonb_array_elements(_h) WITH ORDINALITY x(e, i)
                    WHERE i > jsonb_array_length(_h) - _n) END
$$;


--
-- Name: hold_compliance_report(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.hold_compliance_report() RETURNS TABLE(kind text, item_id text, item_name text, ring text, quadrant text, team_name text, status text, since date)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) THEN
    RAISE EXCEPTION 'role holders only' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT 'hold_usage', r.id, r.data->>'name', 'hold', r.data->>'quadrant', t.name, u.status, u.since
  FROM public.team_usage u JOIN public.teams t ON t.id=u.team_id JOIN public.radar_items r ON r.id=u.item_id
  WHERE lower(r.data->>'ring')='hold'
  UNION ALL
  SELECT 'assess_no_review', r.id, r.data->>'name', 'assess', r.data->>'quadrant', NULL, NULL, NULL
  FROM public.radar_items r
  WHERE lower(r.data->>'ring')='assess' AND coalesce(btrim(r.data->>'nextReviewDate'),'')='';
END $$;


--
-- Name: home_layout_color_valid(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.home_layout_color_valid(v jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
 SELECT CASE WHEN jsonb_typeof(v)<>'object' THEN false
 WHEN v->>'mode'='token' THEN (v-'mode'-'token')='{}' AND v->>'token' IN ('background','foreground','card','card-foreground','primary','primary-foreground','accent','accent-foreground','muted','muted-foreground','border','destructive')
 WHEN v->>'mode'='custom' THEN (v-'mode'-'light'-'dark')='{}' AND v->>'light' ~ '^#[0-9a-fA-F]{6}$' AND v->>'dark' ~ '^#[0-9a-fA-F]{6}$'
 ELSE false END
$_$;


--
-- Name: home_layout_default(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.home_layout_default() RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT '{"schema":1,"screens":{"entry":{"global":{},"blocks":[{"id":"entry-logo","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-title","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-subtitle","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-choice","type":"builtin","visible":true,"removed":false,"order":3,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-signin","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-guest","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]},"welcome":{"global":{},"blocks":[{"id":"welcome-icon","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-title","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-intro","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"ring-adopt","type":"builtin","visible":true,"removed":false,"order":3,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-trial","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-assess","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-hold","type":"builtin","visible":true,"removed":false,"order":6,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-sections","type":"builtin","visible":true,"removed":false,"order":7,"desktop":{"span":6,"align":"stretch"},"tablet":{"span":6,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-latest","type":"builtin","visible":true,"removed":false,"order":8,"desktop":{"span":6,"align":"stretch"},"tablet":{"span":6,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-explore","type":"builtin","visible":true,"removed":false,"order":9,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]},"radar":{"global":{},"blocks":[{"id":"radar-banner","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-filters","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-chart","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-timeline","type":"builtin","visible":false,"removed":false,"order":3,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-legend","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-list","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]}}}'::jsonb $$;


--
-- Name: home_layout_read(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.home_layout_read() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT coalesce(public.is_active_admin(auth.uid()),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_build_object('value',value,'updated_at',updated_at) FROM public.radar_config WHERE key='homeLayout'),'{"value":{"draft":null,"published":null,"history":[]},"updated_at":null}'::jsonb);
END $$;


--
-- Name: home_layout_save(jsonb, timestamp with time zone, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.home_layout_save(_layout jsonb, _expected timestamp with time zone, _action text, _version text DEFAULT NULL::text, _confirmation text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE c public.radar_config%ROWTYPE; next jsonb; layout jsonb; history jsonb; at timestamptz:=clock_timestamp(); version_id text:=gen_random_uuid()::text; actor_name text;
BEGIN
 IF NOT coalesce(public.is_active_admin(auth.uid()),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 PERFORM public.feature_require('appearance',auth.uid());
 IF _action NOT IN ('draft','publish','restore','reset','import') THEN RAISE EXCEPTION 'invalid_action'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('homeLayout',0));
 SELECT * INTO c FROM public.radar_config WHERE key='homeLayout' FOR UPDATE;
 IF c.updated_at IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'home_layout_conflict'; END IF;
 next:=coalesce(c.value,'{"draft":null,"published":null,"history":[]}'::jsonb);
 layout:=_layout;
 IF _action='restore' THEN SELECT v->'layout' INTO layout FROM jsonb_array_elements(next->'history') v WHERE v->>'id'=_version; IF layout IS NULL THEN RAISE EXCEPTION 'version_not_found'; END IF; END IF;
 IF _action='reset' THEN IF _confirmation IS DISTINCT FROM 'RESET' THEN RAISE EXCEPTION 'confirmation_required'; END IF; layout:=public.home_layout_default(); END IF;
 IF NOT public.home_layout_valid(layout) THEN RAISE EXCEPTION 'invalid_home_layout'; END IF;
 next:=jsonb_set(next,'{draft}',layout);
 IF _action IN ('publish','restore','reset') THEN
  SELECT left(coalesce(nullif(btrim(raw_user_meta_data->>'full_name'),''), nullif(btrim(raw_user_meta_data->>'name'),''), nullif(btrim(raw_user_meta_data->>'display_name'),'')),120) INTO actor_name FROM auth.users WHERE id=auth.uid();
  IF actor_name ~ '[@<>[:cntrl:]]' THEN actor_name:=NULL; END IF;
  SELECT coalesce(jsonb_agg(v),'[]'::jsonb) INTO history FROM (SELECT v FROM jsonb_array_elements(jsonb_build_array(jsonb_build_object('id',version_id,'actor',auth.uid(),'actorName',actor_name,'at',at,'layout',layout)) || coalesce(next->'history','[]')) WITH ORDINALITY AS e(v,n) ORDER BY n LIMIT 20) x;
  next:=jsonb_set(jsonb_set(next,'{published}',layout),'{history}',history);
 END IF;
 PERFORM set_config('app.home_layout_rpc','yes',true);
 INSERT INTO public.radar_config(key,value,updated_at) VALUES('homeLayout',next,at) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at;
 PERFORM set_config('app.home_layout_rpc','',true);
 PERFORM public.audit_record(auth.uid(),'home_layout.'||_action,'homeLayout','success',version_id);
 RETURN jsonb_build_object('value',next,'updated_at',at);
END $$;


--
-- Name: home_layout_valid(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.home_layout_valid(v jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE s text; sc jsonb; b jsonb; k text; x jsonb; field text; n numeric; seen text[]; required text[]; id text; url text;
BEGIN
 IF v IS NULL OR jsonb_typeof(v)<>'object' OR (v-'schema'-'screens')<>'{}' OR v->'schema' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(v->'screens')<>'object' OR ((v->'screens')-'entry'-'welcome'-'radar')<>'{}' THEN RETURN false; END IF;
 FOREACH s IN ARRAY ARRAY['entry','welcome','radar'] LOOP
  sc:=v->'screens'->s;
  IF sc IS NULL OR jsonb_typeof(sc)<>'object' OR (sc-'global'-'blocks')<>'{}' OR jsonb_typeof(sc->'global')<>'object' OR jsonb_typeof(sc->'blocks')<>'array' OR jsonb_array_length(sc->'blocks')>60 THEN RETURN false; END IF;
  required:=CASE s WHEN 'entry' THEN ARRAY['entry-logo','entry-title','entry-subtitle','entry-choice','entry-signin','entry-guest'] WHEN 'welcome' THEN ARRAY['welcome-icon','welcome-title','welcome-intro','ring-adopt','ring-trial','ring-assess','ring-hold','welcome-sections','welcome-latest','welcome-explore'] ELSE ARRAY['radar-banner','radar-filters','radar-chart','radar-timeline','radar-legend','radar-list'] END;
  seen:=ARRAY[]::text[];
  FOR k,x IN SELECT * FROM jsonb_each(sc->'global') LOOP
   IF k IN ('background','primary','accent') THEN IF NOT coalesce(public.home_layout_color_valid(x),false) THEN RETURN false; END IF;
   ELSIF k IN ('headingFont','bodyFont') THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('theme','Space Grotesk','DM Sans','Nunito','IBM Plex Mono','Playfair Display','Alexandria','Geist','Sora','JetBrains Mono','Orbitron','IBM Plex Sans Arabic') THEN RETURN false; END IF;
   ELSIF k IN ('maxWidth','spacing','radius') THEN
    IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric;
    IF n<>trunc(n) OR n<(CASE k WHEN 'maxWidth' THEN 320 ELSE 0 END) OR n>(CASE k WHEN 'maxWidth' THEN 1920 ELSE 64 END) THEN RETURN false; END IF;
   ELSE RETURN false; END IF;
  END LOOP;
  FOR b IN SELECT * FROM jsonb_array_elements(sc->'blocks') LOOP
   IF NOT (b ?& ARRAY['id','type','visible','removed','order','desktop','tablet','mobile','style','props']) OR jsonb_typeof(b)<>'object' OR (b-'id'-'type'-'visible'-'removed'-'order'-'desktop'-'tablet'-'mobile'-'style'-'props')<>'{}' THEN RETURN false; END IF;
   id:=b->>'id';
   IF id IS NULL OR id !~ '^[a-z][a-z0-9-]{0,79}$' OR id=ANY(seen) OR b->>'type' NOT IN ('builtin','heading','text','button','image','card','stats','latest','callout','divider','spacer') THEN RETURN false; END IF;
   seen:=array_append(seen,id);
   IF (b->>'type'='builtin')<>(id=ANY(required)) THEN RETURN false; END IF;
   IF jsonb_typeof(b->'visible')<>'boolean' OR jsonb_typeof(b->'removed')<>'boolean' OR jsonb_typeof(b->'order')<>'number' THEN RETURN false; END IF;
   n:=(b->>'order')::numeric; IF n<>trunc(n) OR n<0 OR n>59 THEN RETURN false; END IF;
   FOREACH field IN ARRAY ARRAY['desktop','tablet','mobile'] LOOP
    x:=b->field; IF x IS NULL OR jsonb_typeof(x)<>'object' OR NOT (x ?& ARRAY['span','align']) OR (x-'span'-'align')<>'{}' OR jsonb_typeof(x->'span')<>'number' OR x->>'align' NOT IN ('start','center','end','stretch') THEN RETURN false; END IF;
    n:=(x->>'span')::numeric; IF n<>trunc(n) OR n<1 OR n>12 THEN RETURN false; END IF;
   END LOOP;
   IF jsonb_typeof(b->'style')<>'object' OR jsonb_typeof(b->'props')<>'object' THEN RETURN false; END IF;
   FOR k,x IN SELECT * FROM jsonb_each(b->'style') LOOP
    IF k IN ('background','color','borderColor') THEN IF NOT coalesce(public.home_layout_color_valid(x),false) THEN RETURN false; END IF;
    ELSIF k='font' THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('theme','Space Grotesk','DM Sans','Nunito','IBM Plex Mono','Playfair Display','Alexandria','Geist','Sora','JetBrains Mono','Orbitron','IBM Plex Sans Arabic') THEN RETURN false; END IF;
    ELSIF k='shadow' THEN IF x#>>'{}' NOT IN ('none','small','medium','large') THEN RETURN false; END IF;
    ELSIF k='fontWeight' THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('400','500','600','700','800') THEN RETURN false; END IF;
    ELSIF k='textAlign' THEN IF x#>>'{}' NOT IN ('start','center','end') THEN RETURN false; END IF;
    ELSIF k IN ('borderWidth','radius','padding','margin','fontSize','width','height') THEN
     IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric;
     IF n<>trunc(n) OR n<(CASE WHEN k='fontSize' THEN 10 WHEN k IN ('width','height') THEN 44 ELSE 0 END) OR n>(CASE WHEN k='borderWidth' THEN 12 WHEN k IN ('radius','margin') THEN 64 WHEN k IN ('width','height') THEN 1600 ELSE 96 END) THEN RETURN false; END IF;
    ELSE RETURN false; END IF;
   END LOOP;
   FOR k,x IN SELECT * FROM jsonb_each(b->'props') LOOP
    IF k IN ('title','titleAr','text','textAr','label','labelAr','alt') THEN
     IF jsonb_typeof(x)<>'string' OR length(x#>>'{}')>(CASE WHEN k IN ('text','textAr') THEN 4000 ELSE 160 END) OR x#>>'{}' ~ '[<>]' THEN RETURN false; END IF;
    ELSIF k IN ('href','src') THEN
     IF jsonb_typeof(x)<>'string' OR length(x#>>'{}')>1000 THEN RETURN false; END IF;
     url:=x#>>'{}';
     IF url<>'' AND NOT (url ~ '^https://[^[:space:]"<>@]+([/@?#][^[:space:]"<>]*)?$') AND NOT (k='href' AND url IN ('/','/technologies','/history','/compare','/inspector','/timeline','/requests','/trends','/ai-suggest','/dependencies','/reviews','/notifications','/dashboard','/security','/monitoring','/dependency-monitoring','/manage/committee','/manage/integrations','/api-docs','/manage/help')) AND NOT (k='src' AND url ~ '^/brand/logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$') THEN RETURN false; END IF;
    ELSIF k='stats' THEN IF x#>>'{}' NOT IN ('rings','sections') THEN RETURN false; END IF;
    ELSIF k='level' THEN IF x#>>'{}' NOT IN ('h1','h2','h3') THEN RETURN false; END IF;
    ELSIF k='limit' THEN IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric; IF n<>trunc(n) OR n<1 OR n>20 THEN RETURN false; END IF;
    ELSE RETURN false; END IF;
   END LOOP;
   IF b->>'type'='image' AND (coalesce(b->'props'->>'src','')='' OR btrim(coalesce(b->'props'->>'alt',''))='') THEN RETURN false; END IF;
  END LOOP;
  IF NOT required<@seen THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $_$;


--
-- Name: home_layout_write_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.home_layout_write_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF (CASE WHEN TG_OP='DELETE' THEN OLD.key ELSE NEW.key END)='homeLayout' OR (TG_OP='UPDATE' AND OLD.key='homeLayout') THEN
  IF current_user<>'postgres' OR coalesce(current_setting('app.home_layout_rpc',true),'')<>'yes' THEN RAISE EXCEPTION 'home_layout_rpc_required' USING ERRCODE='42501'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;


--
-- Name: ingest_radar_event(text, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ingest_radar_event(_kind text, _query text, _client text, _results integer DEFAULT NULL::integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions', 'pg_temp'
    AS $$
declare
  _day date := (now() at time zone 'utc')::date;
  _hour timestamptz := date_trunc('hour', now());
  _salt text; _fp text; _hits int; _new int; _q text := nullif(trim(coalesce(_query, '')), ''); _norm text;
begin
  insert into public.radar_event_daily(day) values (_day) on conflict (day) do nothing;
  if _kind is null or _kind not in ('view', 'search', 'tech')
     or (_kind = 'view' and _q is not null)
     or (_kind = 'search' and (_q is null or length(_q) > 200))
     or (_kind = 'tech' and (_q is null or length(_q) > 120 or not exists (select 1 from public.radar_items_public where id = _q)))
     or (_results is not null and (_kind <> 'search' or _results < 0 or _results > 100000))
     or length(coalesce(_client, '')) > 600 then
    update public.radar_event_daily set rejected = rejected + 1 where day = _day;
    return 'rejected';
  end if;

  insert into public.radar_analytics_salt(day) values (_day) on conflict (day) do nothing;
  select salt into _salt from public.radar_analytics_salt where day = _day;
  _fp := encode(sha256(convert_to(_salt || '|' || coalesce(_client, ''), 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtext(_fp));

  insert into public.radar_event_limits(fingerprint, window_start, hits)
  values (_fp, date_trunc('minute', now()), 1)
  on conflict (fingerprint, window_start) do update set hits = public.radar_event_limits.hits + 1
  returning hits into _hits;
  if _hits > 30 then
    update public.radar_event_daily set throttled = throttled + 1 where day = _day;
    return 'throttled';
  end if;

  if exists (select 1 from public.radar_events where fingerprint = _fp and kind = _kind
             and created_at > now() - interval '30 minutes'
             and (_kind = 'view' or lower(query) = lower(_q))) then
    update public.radar_event_daily set duplicates = duplicates + 1 where day = _day;
    return 'duplicate';
  end if;

  insert into public.radar_events(kind, visitor_id, query, fingerprint) values (_kind, left(_fp, 12), _q, _fp);
  insert into public.radar_event_visitors(day, fingerprint) values (_day, _fp) on conflict do nothing;
  get diagnostics _new = row_count;
  update public.radar_event_daily set
    views = views + (_kind = 'view')::int,
    searches = searches + (_kind = 'search')::int,
    tech_views = tech_views + (_kind = 'tech')::int,
    unique_visitors = unique_visitors + _new
  where day = _day;
  insert into public.radar_event_hourly(hour, views, searches, tech_views)
    values (_hour, (_kind='view')::int, (_kind='search')::int, (_kind='tech')::int)
    on conflict (hour) do update set views = radar_event_hourly.views + excluded.views,
      searches = radar_event_hourly.searches + excluded.searches, tech_views = radar_event_hourly.tech_views + excluded.tech_views;
  if _kind = 'tech' then
    insert into public.radar_item_daily(day, item_id, views) values (_day, _q, 1)
      on conflict (day, item_id) do update set views = radar_item_daily.views + 1;
  end if;
  -- Batch E: zero-result searches keep only normalised text and a daily-salted visitor key.
  if _kind = 'search' and _results = 0 then
    _norm := public.search_query_normalize(_q);
    if public.search_query_storable(_norm) and public.feature_enabled('unmet_searches') then
      insert into public.radar_search_misses(day, query_norm, visitor) values (_day, _norm, left(_fp, 16))
        on conflict (day, query_norm, visitor) do update set hits = radar_search_misses.hits + 1, last_at = now();
    end if;
  end if;

  if random() < 0.05 then
    delete from public.radar_events where created_at < now() - interval '30 days';
    delete from public.radar_event_limits where window_start < now() - interval '1 hour';
    delete from public.radar_event_visitors where day < _day - 1;
    delete from public.radar_analytics_salt where day < _day - 1;
  end if;
  return 'accepted';
end $$;


--
-- Name: insights_require_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.insights_require_admin() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
END $$;


--
-- Name: integration_audit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.integration_audit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _r jsonb := to_jsonb(COALESCE(NEW, OLD)); _target text; _details text;
BEGIN
  IF TG_TABLE_NAME = 'integration_connectors' THEN _target := _r->>'key'; _details := _r->>'status';
  ELSE _target := _r->>'item_id'; _details := left(concat_ws(' ', _r->>'provider', _r->>'status', _r->>'url'), 400); END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), TG_TABLE_NAME || '.' || lower(TG_OP), _target, _details, 'database', 'success', true);
  RETURN COALESCE(NEW, OLD);
END $$;


--
-- Name: integration_connectors_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.integration_connectors_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(NEW.config) k WHERE k ~* '(secret|token|password|api_?key|private)') THEN
    RAISE EXCEPTION 'secrets_not_allowed_in_config' USING ERRCODE = '22023';
  END IF;
  NEW.updated_at := now(); NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;


--
-- Name: is_active_admin(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_active_admin(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select (_user_id is not distinct from auth.uid() or public.r11_may_inspect(_user_id))
    and exists (
    select 1 from public.user_roles r join auth.users u on u.id = r.user_id
    where r.user_id = _user_id and r.role = 'admin'
      and (u.banned_until is null or u.banned_until <= now())
  ) and public.session_policy_ok(_user_id, 'admin')
$$;


--
-- Name: is_cyber_approver(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_cyber_approver(_uid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT _uid IS NOT NULL AND public.is_role_holder(_uid) AND (
   EXISTS(SELECT 1 FROM public.technology_cybersecurity_grants WHERE user_id=_uid)
   OR EXISTS(SELECT 1 FROM public.perm_group_members m JOIN public.perm_groups g ON g.id = m.group_id
             WHERE m.user_id = _uid AND g.grants_cyber_approval)) $$;


--
-- Name: is_not_suspended(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_not_suspended(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select public.r11_may_inspect(_user_id)
     and not exists (select 1 from auth.users u where u.id = _user_id and u.banned_until is not null and u.banned_until > now())
$$;


--
-- Name: is_role_holder(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_role_holder(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles r where r.user_id = _user_id and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$$;


--
-- Name: is_working_day(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_working_day(_d date) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT extract(isodow FROM _d) NOT IN (5, 6)
     AND NOT EXISTS (SELECT 1 FROM public.public_holidays h WHERE h.day = _d)
$$;


--
-- Name: item_comment_add(text, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.item_comment_add(_item_id text, _body text, _parent_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _uid uuid := auth.uid();
  _body text := btrim(coalesce(_body, ''));
  _parent public.item_comments;
  _id uuid;
  _rate jsonb;
  _champion text;
  _champion_id uuid;
  _followers uuid[];
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF char_length(_body) < 1 OR char_length(_body) > 2000 THEN
    RAISE EXCEPTION 'comment must be 1-2000 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item_id) THEN
    RAISE EXCEPTION 'unknown technology' USING ERRCODE = '22023';
  END IF;
  IF _parent_id IS NOT NULL THEN
    SELECT * INTO _parent FROM public.item_comments WHERE id = _parent_id;
    IF NOT FOUND OR _parent.item_id <> _item_id OR _parent.parent_id IS NOT NULL OR _parent.hidden_by IS NOT NULL THEN
      RAISE EXCEPTION 'invalid reply target' USING ERRCODE = '22023';
    END IF;
  END IF;
  _rate := public.api_rate_hit_window(encode(sha256(convert_to(_uid::text, 'UTF8')), 'hex'), 'item_comment', 10, 3600);
  IF NOT coalesce((_rate->>'allowed')::boolean, false) THEN
    RAISE EXCEPTION 'rate limit reached: 10 comments per hour' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.item_comments(item_id, user_id, body, parent_id)
  VALUES (_item_id, _uid, _body, _parent_id) RETURNING id INTO _id;
  PERFORM public.audit_record(_uid, 'item_comment.add', _item_id, 'success', _id::text);
  IF _parent_id IS NULL THEN
    SELECT array_agg(f.user_id) INTO _followers
    FROM public.user_follows f
    WHERE _item_id = ANY(f.item_ids) AND f.user_id <> _uid;
    IF _followers IS NOT NULL THEN
      PERFORM public.notify_users(_followers, 'discussion:'||_id::text, 'discussion', _item_id,
        'New question on '||_item_id, '');
    END IF;
  END IF;
  SELECT data->>'techChampion' INTO _champion FROM public.radar_items WHERE id = _item_id;
  IF nullif(btrim(_champion), '') IS NOT NULL AND strpos(lower(_body), '@'||lower(btrim(_champion))) > 0 THEN
    SELECT id INTO _champion_id FROM auth.users
    WHERE lower(split_part(email, '@', 1)) = lower(btrim(_champion)) AND id <> _uid
    LIMIT 1;
    IF _champion_id IS NOT NULL THEN
      PERFORM public.notify_users(array[_champion_id], 'discussion-mention:'||_id::text, 'discussion', _item_id,
        'You were mentioned on '||_item_id, '');
    END IF;
  END IF;
  RETURN _id;
END $$;


--
-- Name: item_comment_edit(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.item_comment_edit(_id uuid, _body text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _uid uuid := auth.uid();
  _body text := btrim(coalesce(_body, ''));
  _c public.item_comments;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF char_length(_body) < 1 OR char_length(_body) > 2000 THEN
    RAISE EXCEPTION 'comment must be 1-2000 characters' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _c FROM public.item_comments WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown comment' USING ERRCODE = '22023'; END IF;
  IF _c.user_id <> _uid THEN RAISE EXCEPTION 'only the author can edit' USING ERRCODE = '42501'; END IF;
  IF _c.hidden_by IS NOT NULL THEN RAISE EXCEPTION 'hidden comments cannot be edited' USING ERRCODE = '42501'; END IF;
  IF _c.created_at < now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'edit window closed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.item_comments SET body = _body, edited_at = now() WHERE id = _id;
END $$;


--
-- Name: item_comment_hide(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.item_comment_hide(_id uuid, _reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _uid uuid := auth.uid();
  _reason text := btrim(coalesce(_reason, ''));
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  IF char_length(_reason) < 3 OR char_length(_reason) > 200 THEN
    RAISE EXCEPTION 'reason must be 3-200 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE public.item_comments SET hidden_by = _uid, hidden_reason = _reason
  WHERE id = _id AND hidden_by IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown or already hidden comment' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_record(_uid, 'item_comment.hide', _id::text, 'success', _reason);
END $$;


--
-- Name: item_comment_notify_mentions(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.item_comment_notify_mentions() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE who uuid[]; staff uuid[];
BEGIN
  SELECT array_agg(DISTINCT user_id) INTO staff FROM user_roles;
  who := array_remove(public.mentioned_users(NEW.body, coalesce(staff,'{}')), NEW.user_id);
  IF cardinality(who) > 0 THEN
    -- Same key as the champion mention in item_comment_add, so nobody is told twice.
    PERFORM public.notify_users(who, 'discussion-mention:'||NEW.id, 'discussion', NEW.item_id,
      'You were mentioned on '||NEW.item_id, '');
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;


--
-- Name: item_comment_unhide(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.item_comment_unhide(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.item_comments SET hidden_by = NULL, hidden_reason = NULL
  WHERE id = _id AND hidden_by IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown or visible comment' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_record(_uid, 'item_comment.unhide', _id::text, 'success', NULL);
END $$;


--
-- Name: lifecycle_can_edit(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_can_edit(_item text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT public.lifecycle_may_edit(auth.uid(), _item)
$$;


--
-- Name: lifecycle_claim(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_claim(_limit integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.lifecycle_state; token uuid; items jsonb;
BEGIN
 IF NOT public.feature_enabled('lifecycle_data') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF _limit IS NULL OR _limit NOT BETWEEN 1 AND 25 THEN RETURN jsonb_build_object('ok',false,'code','bad_request'); END IF;
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF s.lease_token IS NOT NULL AND s.lease_until > now() THEN RETURN jsonb_build_object('ok',false,'code','busy'); END IF;
 token := gen_random_uuid();
 UPDATE public.lifecycle_state SET lease_token=token, lease_until=now()+interval '5 minutes' WHERE id=1;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'eolProduct',x.eol_product,
   'eolMatched',x.eol_matched,'ecosystem',x.package_ecosystem,'package',x.package_name) ORDER BY x.due NULLS FIRST, x.id),'[]'::jsonb)
 INTO items FROM (
  SELECT i.id, left(coalesce(i.data->>'name', i.id),200) AS name, l.eol_product, l.eol_matched,
         l.package_ecosystem, l.package_name, l.checked_at AS due
  FROM public.radar_items i LEFT JOIN public.technology_lifecycle l ON l.item_id=i.id
  WHERE l.checked_at IS NULL OR l.checked_at < now() - interval '20 hours'
  ORDER BY l.checked_at NULLS FIRST, i.id LIMIT _limit) x;
 RETURN jsonb_build_object('ok',true,'token',token,'items',items);
END $$;


--
-- Name: lifecycle_eol_plan(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_eol_plan(_today date) RETURNS TABLE(item_id text, name text, cycle text, eol date, stage text, recipients uuid[])
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
 WITH tracked AS (
  SELECT l.item_id, left(coalesce(i.data->>'name',i.id),120) AS name, l.eol_cycle AS cycle,
   (SELECT CASE WHEN r->>'eolFrom' ~ '^\d{4}-\d{2}-\d{2}$' THEN (r->>'eolFrom')::date END
      FROM jsonb_array_elements(l.eol_releases) r WHERE lower(r->>'name') = lower(l.eol_cycle) LIMIT 1) AS eol,
   coalesce(s.owner_user_id, a.owner_id) AS owner
  FROM public.technology_lifecycle l JOIN public.radar_items i ON i.id=l.item_id
  LEFT JOIN public.technology_stewardship s ON s.item_id=l.item_id
  LEFT JOIN public.technology_access_state a ON a.item_id=l.item_id
  WHERE l.eol_cycle IS NOT NULL AND l.eol_error IS NULL
 )
 SELECT t.item_id, t.name, t.cycle, t.eol,
  CASE WHEN _today >= (t.eol - interval '3 months')::date THEN '3m' ELSE '6m' END,
  CASE WHEN t.owner IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id=t.owner AND (u.banned_until IS NULL OR u.banned_until<=now()))
            AND public.feature_allowed('lifecycle_data', t.owner)
       THEN ARRAY[t.owner]
       ELSE ARRAY(SELECT r.user_id FROM public.user_roles r WHERE r.role='admin' AND public.is_active_admin(r.user_id)) END
 FROM tracked t
 WHERE t.eol IS NOT NULL AND _today >= (t.eol - interval '6 months')::date AND _today < t.eol
$_$;


--
-- Name: lifecycle_finish(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_finish(_token uuid, _result jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.lifecycle_state; p record; due integer := 0; sent integer := 0; key text; lic_sent integer := 0;
 today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; out jsonb;
BEGIN
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token THEN RETURN jsonb_build_object('ok',false,'code','lease_lost'); END IF;
 IF public.feature_enabled('lifecycle_data') THEN
  FOR p IN SELECT * FROM public.lifecycle_eol_plan(today) LOOP
   key := 'lifecycle:eol:' || p.item_id || ':' || p.cycle || ':' || p.eol::text || ':' || p.stage;
   IF EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
   due := due + 1;
   IF s.delivery_released AND cardinality(p.recipients) > 0 THEN
    PERFORM public.notify_users(p.recipients, key, 'ops_alert', p.item_id,
     left(p.name || ' ' || p.cycle || ' reaches end of support on ' || p.eol::text || ' (' ||
      CASE WHEN p.stage='3m' THEN 'within 3 months' ELSE 'within 6 months' END || '). Plan the upgrade.', 300), '');
    sent := sent + 1;
   END IF;
  END LOOP;
 END IF;
 -- Licence notices held while the committee hold was on (M3) go out on the first run after release.
 IF public.feature_enabled('lifecycle_data') THEN lic_sent := public.lifecycle_licence_notices_release(); END IF;
 out := jsonb_build_object('run', CASE WHEN jsonb_typeof(_result)='object' AND length(_result::text) < 4000 THEN _result ELSE '{}'::jsonb END,
  'eolNoticesDue', due, 'eolNoticesSent', sent, 'licenceNoticesSent', lic_sent, 'delivery', CASE WHEN s.delivery_released THEN 'released' ELSE 'held' END);
 UPDATE public.lifecycle_state SET lease_token=NULL, lease_until=NULL, last_run_at=now(), last_result=out WHERE id=1;
 RETURN jsonb_build_object('ok',true) || out;
END $$;


--
-- Name: lifecycle_licence_notices_release(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_licence_notices_release() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE q record; cur text; sent integer := 0;
BEGIN
 IF NOT public.feature_enabled('governance_committee')
    OR NOT coalesce((SELECT notices_released FROM public.gov_settings WHERE id), false) THEN
  RETURN 0;
 END IF;
 FOR q IN SELECT * FROM public.lifecycle_licence_notice_queue WHERE settled_at IS NULL
          ORDER BY held_at, event_key FOR UPDATE SKIP LOCKED LOOP
  SELECT licence INTO cur FROM public.technology_lifecycle WHERE item_id = q.item_id;
  IF cur IS NULL OR upper(cur) <> upper(q.licence_to) THEN
   UPDATE public.lifecycle_licence_notice_queue SET settled_at = now(), outcome = 'superseded'
    WHERE event_key = q.event_key;
   CONTINUE;
  END IF;
  PERFORM public.notify_users(ARRAY(SELECT r.user_id FROM public.user_roles r WHERE public.gov_can_read(r.user_id)),
   q.event_key, 'committee', q.item_id, q.message, '');
  UPDATE public.lifecycle_licence_notice_queue SET settled_at = now(), outcome = 'sent' WHERE event_key = q.event_key;
  sent := sent + 1;
 END LOOP;
 RETURN sent;
END $$;


--
-- Name: lifecycle_may_edit(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_may_edit(_uid uuid, _item text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT _uid IS NOT NULL AND public.is_not_suspended(_uid) AND (
  public.is_active_admin(_uid)
  OR EXISTS (SELECT 1 FROM public.technology_stewardship s WHERE s.item_id=_item AND s.owner_user_id=_uid)
  OR EXISTS (SELECT 1 FROM public.technology_access_state a WHERE a.item_id=_item AND a.owner_id=_uid)
  OR (public.can_edit_items(_uid) AND EXISTS (SELECT 1 FROM public.radar_items i
       WHERE i.id=_item AND public.perm_can_quadrant(_uid, i.data->>'quadrant', true))))
$$;


--
-- Name: lifecycle_record(uuid, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_record(_token uuid, _item text, _facts jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE s public.lifecycle_state; old public.technology_lifecycle; f jsonb; err text; lic text;
 changed boolean := false; name text; held boolean; key text; msg text;
BEGIN
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token OR s.lease_until <= now() THEN RETURN jsonb_build_object('ok',false,'code','lease_lost'); END IF;
 IF NOT public.feature_enabled('lifecycle_data') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF jsonb_typeof(_facts) IS DISTINCT FROM 'object' OR length(_facts::text) > 60000 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RETURN jsonb_build_object('ok',false,'code','not_found'); END IF;
 INSERT INTO public.technology_lifecycle(item_id) VALUES (_item) ON CONFLICT DO NOTHING;
 SELECT * INTO old FROM public.technology_lifecycle WHERE item_id=_item FOR UPDATE;

 f := _facts->'eol';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  IF err IS NULL THEN
   IF jsonb_typeof(f->'releases') IS DISTINCT FROM 'array' OR jsonb_array_length(f->'releases') > 80 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
   UPDATE public.technology_lifecycle SET eol_matched=left(f->>'product',80), eol_label=left(f->>'label',120),
    eol_releases=f->'releases', eol_checked_at=now(), eol_error=NULL WHERE item_id=_item;
  ELSIF err='not_found' THEN
   UPDATE public.technology_lifecycle SET eol_matched=NULL, eol_label=NULL, eol_releases='[]', eol_checked_at=now(), eol_error=err WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET eol_checked_at=now(), eol_error=err WHERE item_id=_item;
  END IF;
 END IF;

 f := _facts->'advisories';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  IF err IS NULL THEN
   IF jsonb_typeof(f->'ids') IS DISTINCT FROM 'array' OR (f->>'count')::integer < 0 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
   UPDATE public.technology_lifecycle SET advisory_count=(f->>'count')::integer, advisory_more=coalesce((f->>'more')::boolean,false),
    advisory_ids=(SELECT coalesce(jsonb_agg(v),'[]') FROM (SELECT v FROM jsonb_array_elements(f->'ids') v
                  WHERE jsonb_typeof(v)='string' AND v #>> '{}' ~ '^[A-Za-z0-9._:-]{3,80}$' LIMIT 50) t),
    advisories_checked_at=now(), advisory_error=NULL WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET advisories_checked_at=now(), advisory_error=err WHERE item_id=_item;
  END IF;
 END IF;

 f := _facts->'licence';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  lic := nullif(left(btrim(f->>'value'),200),'');
  IF err IS NULL AND lic IS NOT NULL THEN
   changed := old.licence IS NOT NULL AND upper(old.licence) <> upper(lic);
   UPDATE public.technology_lifecycle SET licence=lic, licence_version=left(f->>'version',100), licence_checked_at=now(), licence_error=NULL,
    licence_previous=CASE WHEN changed THEN old.licence ELSE licence_previous END,
    licence_changed_at=CASE WHEN changed THEN now() ELSE licence_changed_at END WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET licence_checked_at=now(), licence_error=coalesce(err,'not_found') WHERE item_id=_item;
  END IF;
 END IF;

 UPDATE public.technology_lifecycle SET checked_at=now() WHERE item_id=_item;

 IF changed THEN
  -- Committee notice through the existing committee path and hold.
  held := NOT public.feature_enabled('governance_committee')
          OR NOT coalesce((SELECT notices_released FROM public.gov_settings WHERE id), false);
  SELECT left(coalesce(data->>'name',id),120) INTO name FROM public.radar_items WHERE id=_item;
  key := 'lifecycle:licence:' || _item || ':' || md5(upper(old.licence) || '>' || upper(lic));
  msg := left('Licence change for ' || name || ': ' || old.licence || ' → ' || lic || '. Check the terms before new use.',300);
  IF NOT held THEN
   PERFORM public.notify_users(ARRAY(SELECT r.user_id FROM public.user_roles r WHERE public.gov_can_read(r.user_id)),
    key, 'committee', _item, msg, '');
  ELSE
   -- Held, not dropped (review 2026-11-27 M3): queued and sent by lifecycle_finish once released.
   INSERT INTO public.lifecycle_licence_notice_queue(event_key, item_id, licence_from, licence_to, message)
   VALUES (key, _item, left(old.licence,200), lic, msg) ON CONFLICT (event_key) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('ok',true,'licenceChanged',true,'committeeNotice',CASE WHEN held THEN 'held' ELSE 'sent' END);
 END IF;
 RETURN jsonb_build_object('ok',true,'licenceChanged',false);
END $_$;


--
-- Name: lifecycle_set_sources(text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lifecycle_set_sources(_item text, _eol_product text, _eol_cycle text, _ecosystem text, _package text, _release_notes text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); old public.technology_lifecycle;
 p text := nullif(lower(btrim(_eol_product)),''); c text := nullif(btrim(_eol_cycle),'');
 e text := nullif(btrim(_ecosystem),''); n text := nullif(btrim(_package),''); u text := nullif(btrim(_release_notes),'');
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('lifecycle_data', uid) AND NOT public.feature_allowed('ai_release_notes', uid) THEN
  RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'not_found'; END IF;
 IF NOT public.lifecycle_may_edit(uid, _item) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF (e IS NULL) <> (n IS NULL) THEN RAISE EXCEPTION 'package_needs_ecosystem_and_name'; END IF;
 SELECT * INTO old FROM public.technology_lifecycle WHERE item_id=_item FOR UPDATE;
 INSERT INTO public.technology_lifecycle(item_id) VALUES (_item) ON CONFLICT DO NOTHING;
 UPDATE public.technology_lifecycle SET
  eol_product=p, eol_cycle=c, package_ecosystem=e, package_name=n, release_notes_url=u,
  sources_updated_by=uid, sources_updated_at=now(),
  -- A new source makes earlier facts meaningless: clear them so nothing stale is shown and a
  -- different package's licence is never reported as a licence change.
  eol_matched=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_matched END,
  eol_label=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_label END,
  eol_releases=CASE WHEN p IS DISTINCT FROM old.eol_product THEN '[]'::jsonb ELSE eol_releases END,
  eol_checked_at=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_checked_at END,
  eol_error=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_error END,
  advisory_count=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE advisory_count END,
  advisory_more=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN false ELSE advisory_more END,
  advisory_ids=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN '[]'::jsonb ELSE advisory_ids END,
  advisories_checked_at=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE advisories_checked_at END,
  advisory_error=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE advisory_error END,
  licence=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence END,
  licence_version=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_version END,
  licence_checked_at=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_checked_at END,
  licence_error=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_error END,
  licence_previous=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_previous END,
  licence_changed_at=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_changed_at END,
  checked_at=CASE WHEN p IS DISTINCT FROM old.eol_product OR (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE checked_at END
 WHERE item_id=_item;
 INSERT INTO public.admin_activity(user_id,email,action,target,details)
 VALUES (uid,(SELECT email FROM auth.users WHERE id=uid),'lifecycle.sources_set',_item,
  left(concat_ws(' · ', 'eol=' || coalesce(p,'auto'), 'version=' || coalesce(c,'-'),
   'package=' || coalesce(e || ':' || n,'-'), 'notes=' || CASE WHEN u IS NULL THEN '-' ELSE 'set' END), 500));
END $$;


--
-- Name: log_client_signin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.log_client_signin() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM admin_activity WHERE user_id = _uid AND action = 'sign_in' AND created_at > now() - interval '10 minutes') THEN RETURN; END IF;
  INSERT INTO admin_activity(user_id, email, action, source, trusted)
  VALUES (_uid, (SELECT email FROM auth.users WHERE id = _uid), 'sign_in', 'client', false);
END $$;


--
-- Name: log_radar_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.log_radar_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _target text;
  _details text;
  _action text := TG_TABLE_NAME || '.' || lower(TG_OP);
  _reason text;
  _diff text;
BEGIN
  SELECT email INTO _email FROM auth.users WHERE id = _uid;
  IF TG_TABLE_NAME = 'radar_items' THEN
    _target := COALESCE((CASE WHEN TG_OP = 'DELETE' THEN OLD.data ELSE NEW.data END)->>'name',
                        CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
    IF TG_OP = 'UPDATE' THEN
      IF OLD.data = NEW.data THEN RETURN NEW; END IF;
      IF OLD.data->>'ring' IS DISTINCT FROM NEW.data->>'ring' THEN
        _action := 'radar_items.ring_move';
        _reason := NULLIF(trim(COALESCE(NEW.data->'history'->-1->>'note', NEW.data->'history'->-1->>'noteAr', '')), '');
        IF jsonb_array_length(COALESCE(NEW.data->'history','[]'::jsonb)) <= jsonb_array_length(COALESCE(OLD.data->'history','[]'::jsonb)) THEN
          _reason := NULL;
        END IF;
        _details := concat_ws(' · ',
          coalesce(OLD.data->>'ring','') || ' → ' || coalesce(NEW.data->>'ring',''),
          CASE WHEN OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN 'quadrant: '||coalesce(OLD.data->>'quadrant','')||' → '||coalesce(NEW.data->>'quadrant','') END,
          'Reason: ' || COALESCE(left(_reason, 300), 'not given'));
        _diff := public.change_lines(OLD.data, NEW.data, ARRAY['history','pos','ring','quadrant','status']);
      ELSE
        _details := CASE WHEN OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN 'quadrant: '||coalesce(OLD.data->>'quadrant','')||' → '||coalesce(NEW.data->>'quadrant','') END;
        _diff := public.change_lines(OLD.data, NEW.data, ARRAY['history','pos','quadrant']);
      END IF;
      _details := left(concat_ws(E'\n', NULLIF(_details, ''), _diff), 1500);
    END IF;
  ELSE
    _target := CASE WHEN TG_OP = 'DELETE' THEN OLD.key ELSE NEW.key END;
    IF TG_OP = 'UPDATE' AND OLD.value = NEW.value THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND jsonb_typeof(OLD.value) = 'object' AND jsonb_typeof(NEW.value) = 'object' THEN
      _details := left(public.change_lines(OLD.value, NEW.value, ARRAY[]::text[]), 1500);
    END IF;
  END IF;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (_uid, _email, _action, _target, NULLIF(_details, ''));
  RETURN COALESCE(NEW, OLD);
END $$;


--
-- Name: log_role_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.log_role_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare _actor uuid := auth.uid(); _row public.user_roles;
begin
  _row := coalesce(new, old);
  insert into public.admin_activity(user_id, email, action, target, details)
  values (_actor, (select email from auth.users where id = _actor),
          'role_' || lower(tg_op), _row.user_id::text,
          case tg_op when 'UPDATE' then old.role::text || ' -> ' || new.role::text else _row.role::text end);
  return _row;
end $$;


--
-- Name: mentioned_users(text, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mentioned_users(_text text, _candidates uuid[]) RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce(array_agg(DISTINCT u.id), '{}')
  FROM (SELECT lower(m[1]) h FROM regexp_matches(coalesce(_text,''), '(?:^|[^A-Za-z0-9._%+-])@([A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?)', 'g') m) t
  JOIN auth.users u ON u.id = ANY(_candidates)
   AND (lower(u.email) = t.h OR lower(split_part(u.email, '@', 1)) = t.h)
$$;


--
-- Name: move_reason_ok(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.move_reason_ok(_r text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r text := coalesce(_r, ''); a int; b int; c int;
BEGIN
  a := position(E'Why move it now:\n' in r);
  b := position(E'Evidence:\n' in r);
  c := position(E'What changes:\n' in r);
  IF a = 0 OR b = 0 OR c = 0 OR NOT (a < b AND b < c) THEN RETURN false; END IF;
  RETURN length(btrim(substr(r, a + 17, b - a - 17))) >= 20
     AND length(btrim(substr(r, b + 10, c - b - 10))) >= 20
     AND length(btrim(substr(r, c + 14))) >= 20;
END $$;


--
-- Name: notification_email_claim(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notification_email_claim(_limit integer) RETURNS TABLE(id bigint, user_id uuid, kind text, title text, item_id text, request_id uuid, topic text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT n.id FROM public.notifications n
    JOIN public.email_topics t ON t.key = public.notification_email_topic(n.kind, n.request_id) AND t.enabled
    WHERE n.email_status = 'unavailable' AND n.created_at > now() - interval '7 days'
    ORDER BY n.id LIMIT greatest(1, least(coalesce(_limit, 25), 100))
    FOR UPDATE OF n SKIP LOCKED
  )
  UPDATE public.notifications n SET email_status = 'sending' FROM picked
  WHERE n.id = picked.id
  RETURNING n.id, n.user_id, n.kind, n.title_en, n.item_id, n.request_id,
            public.notification_email_topic(n.kind, n.request_id);
END $$;


--
-- Name: notification_email_done(bigint, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notification_email_done(_id bigint, _ok boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Not allowed'; END IF;
  UPDATE public.notifications SET email_status = CASE WHEN _ok THEN 'sent' ELSE 'failed' END
  WHERE id = _id AND email_status = 'sending';
END $$;


--
-- Name: notification_email_topic(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notification_email_topic(_kind text, _request uuid) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE
    WHEN _kind = 'request_review' THEN 'request_new'
    WHEN _kind = 'committee' THEN 'committee_notices'
    WHEN _request IS NOT NULL THEN 'request_updates'
    ELSE 'followed_changes'
  END
$$;


--
-- Name: notifications_mark_read(bigint[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notifications_mark_read(_ids bigint[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501'; END IF;
  UPDATE notifications SET read_at = now() WHERE user_id = auth.uid() AND read_at IS NULL AND (_ids IS NULL OR id = ANY(_ids));
  GET DIAGNOSTICS _n = ROW_COUNT; RETURN _n;
END $$;


--
-- Name: notify_admins_new_request(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_admins_new_request() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE ob bigint;
BEGIN
  -- Notifications hang off an outbox event; this one fans out to admins only (no item, no followers).
  INSERT INTO public.notification_outbox(event_key, kind, item_id, payload, processed_at)
    VALUES ('request_new:' || NEW.id, 'request_review', NULL,
            jsonb_build_object('title_en', left('New request to review: ' || coalesce(NEW.payload->>'name', 'technology'), 300)),
            now())
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO ob;
  IF ob IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(user_id, outbox_id, dedupe_key, kind, title_en, title_ar, request_id, delivery, email_status)
  SELECT r.user_id, ob, 'request_new:' || NEW.id, 'request_review',
         left('New request to review: ' || coalesce(NEW.payload->>'name', 'technology'), 300), '',
         NEW.id, 'instant',
         CASE WHEN coalesce(p.email_requested, false) THEN 'unavailable' ELSE 'not_requested' END
  FROM public.user_roles r
  LEFT JOIN public.notification_preferences p ON p.user_id = r.user_id
  WHERE r.role = 'admin' AND r.user_id <> NEW.user_id AND public.is_active_admin(r.user_id)
    AND NOT coalesce(p.unsubscribed_all, false)
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  RETURN NEW;
END $$;


--
-- Name: notify_enqueue(text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_enqueue(_key text, _kind text, _item text, _en text, _ar text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _o notification_outbox;
BEGIN
  INSERT INTO notification_outbox(event_key, kind, item_id, payload)
  VALUES (_key, _kind, _item, jsonb_build_object('title_en', _en, 'title_ar', _ar))
  ON CONFLICT (event_key) DO NOTHING RETURNING * INTO _o;
  IF _o.id IS NOT NULL THEN PERFORM notify_process(_o); END IF;
END $$;


--
-- Name: notification_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_outbox (
    id bigint NOT NULL,
    event_key text NOT NULL,
    kind text NOT NULL,
    item_id text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text
);


--
-- Name: notify_fanout(public.notification_outbox); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_fanout(_o public.notification_outbox) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _n integer; _q text; _r text;
BEGIN
  IF _o.kind <> 'edition' AND _o.item_id IS NOT NULL THEN
    -- Current ring/section (the public copy syncs after this runs); public technologies only.
    SELECT i.data->>'quadrant', i.data->>'ring' INTO _q, _r FROM radar_items i
     WHERE i.id = _o.item_id AND EXISTS (SELECT 1 FROM radar_items_public p WHERE p.id = i.id);
  END IF;
  INSERT INTO notifications(user_id, outbox_id, dedupe_key, kind, item_id, title_en, title_ar, delivery, email_status)
  SELECT who.user_id, _o.id, _o.event_key, _o.kind, _o.item_id,
         left(_o.payload->>'title_en', 300), left(_o.payload->>'title_ar', 300),
         CASE WHEN COALESCE(p.instant, true) THEN 'instant' ELSE 'digest' END,
         CASE WHEN COALESCE(p.email_requested, false) THEN 'unavailable' ELSE 'not_requested' END
  FROM (
    SELECT f.user_id FROM user_follows f
     WHERE (_o.kind = 'edition' OR _o.item_id = ANY(f.item_ids))
       AND (_o.kind = 'edition' OR cardinality(f.item_ids) > 0)
    UNION
    SELECT s.user_id FROM user_follow_scopes s
     WHERE _o.kind <> 'edition' AND (_q IS NOT NULL OR _r IS NOT NULL)
       AND (_q = ANY(s.quadrants) OR _r = ANY(s.rings))
  ) who
  JOIN user_roles r ON r.user_id = who.user_id
  LEFT JOIN notification_preferences p ON p.user_id = who.user_id
  WHERE NOT COALESCE(p.unsubscribed_all, false)
    AND (p.user_id IS NULL OR _o.kind = ANY(p.kinds))
    AND (_o.item_id IS NULL OR p.user_id IS NULL OR NOT (_o.item_id = ANY(p.muted_item_ids)))
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;


--
-- Name: notify_on_change_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_on_change_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _b jsonb := NEW.before; _a jsonb := NEW.after; _name text; _name_ar text; _kind text; _en text; _ar text;
BEGIN
  _name := COALESCE(_a->>'name', _b->>'name', NEW.item_id);
  _name_ar := COALESCE(NULLIF(_a->>'nameAr',''), NULLIF(_b->>'nameAr',''), _name);
  IF _a IS NULL THEN _kind := 'removed'; _en := _name || ' was removed from the radar'; _ar := 'تمت إزالة ' || _name_ar || ' من الرادار';
  ELSIF _b IS NULL THEN RETURN NEW;
  ELSIF (_a->>'ring') IS DISTINCT FROM (_b->>'ring') THEN _kind := 'ring'; _en := _name || ' moved to ' || (_a->>'ring'); _ar := 'انتقلت ' || _name_ar || ' إلى ' || (_a->>'ring');
  ELSIF (_a->>'quadrant') IS DISTINCT FROM (_b->>'quadrant') THEN _kind := 'section'; _en := _name || ' moved to another section'; _ar := 'انتقلت ' || _name_ar || ' إلى قسم آخر';
  ELSIF (_a->>'securityStatus') IS DISTINCT FROM (_b->>'securityStatus') THEN _kind := 'security'; _en := _name || ' security approval changed'; _ar := 'تغيّرت الموافقة الأمنية لـ ' || _name_ar;
  ELSIF (_a->>'status') IS DISTINCT FROM (_b->>'status') THEN _kind := 'status'; _en := _name || ' status changed'; _ar := 'تغيّرت حالة ' || _name_ar;
  ELSE _kind := 'updated'; _en := _name || ' was updated'; _ar := 'تم تحديث ' || _name_ar;
  END IF;
  PERFORM notify_enqueue('change:' || NEW.id, _kind, NEW.item_id, _en, _ar);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW; -- never block a radar write because of notifications
END $$;


--
-- Name: notify_on_publication(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_on_publication() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN
    PERFORM notify_enqueue('edition:' || NEW.id, 'edition', NULL,
      'Radar edition ' || COALESCE(NEW.edition::text, '') || ' published: ' || NEW.title,
      'نُشر إصدار الرادار ' || COALESCE(NEW.edition::text, '') || ': ' || NEW.title);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;


--
-- Name: notify_process(public.notification_outbox); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_process(_o public.notification_outbox) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  BEGIN
    PERFORM notify_fanout(_o);
    UPDATE notification_outbox SET processed_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = _o.id;
  EXCEPTION WHEN OTHERS THEN
    UPDATE notification_outbox SET attempts = attempts + 1, last_error = left(SQLERRM, 300) WHERE id = _o.id;
  END;
END $$;


--
-- Name: technology_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.technology_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    item_id text,
    payload jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    conversation jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stage text DEFAULT 'triage'::text NOT NULL,
    financial_required boolean DEFAULT false NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    round integer DEFAULT 1 NOT NULL,
    stage_due_at timestamp with time zone,
    decided_at timestamp with time zone,
    published_at timestamp with time zone,
    published_by uuid,
    board_required boolean,
    committee_outcome text,
    sla_stage text,
    sla_entered_at timestamp with time zone,
    sla_due_at timestamp with time zone,
    sla_decision_due_at timestamp with time zone,
    CONSTRAINT technology_requests_committee_outcome_check CHECK (((committee_outcome IS NULL) OR (committee_outcome = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'deferred'::text, 'changes_requested'::text])))),
    CONSTRAINT technology_requests_kind_check CHECK ((kind = ANY (ARRAY['add'::text, 'move'::text, 'edit'::text, 'remove'::text]))),
    CONSTRAINT technology_requests_stage_check CHECK ((stage = ANY (ARRAY['triage'::text, 'architecture'::text, 'security'::text, 'financial'::text, 'committee'::text, 'decided'::text]))),
    CONSTRAINT technology_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'needs_info'::text, 'approved'::text, 'rejected'::text, 'withdrawn'::text])))
);


--
-- Name: COLUMN technology_requests.sla_due_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.technology_requests.sla_due_at IS 'Working-day due date of the current tracked stage, frozen when the stage began.';


--
-- Name: notify_request_owner(public.technology_requests, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_request_owner(_r public.technology_requests, _key text, _en text, _ar text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF _r.user_id IS NULL OR NOT public.can_access_request(_r.user_id, _r.id) THEN RETURN; END IF;
 PERFORM public.notify_users(ARRAY[_r.user_id], _key, 'request_stage', NULL, _en, _ar);
 UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('title_ar', left(_ar,300), 'request_id', _r.id) WHERE event_key=_key;
 UPDATE public.notifications SET title_ar = left(_ar,300), request_id = _r.id WHERE dedupe_key=_key AND user_id=_r.user_id;
END $$;


--
-- Name: notify_request_stage_change_f5(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_request_stage_change_f5() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 RETURN NEW;
END $$;


--
-- Name: notify_retry_pending(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_retry_pending() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _o notification_outbox; _c integer := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  FOR _o IN SELECT * FROM notification_outbox WHERE processed_at IS NULL AND attempts < 5 ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED LOOP
    PERFORM notify_process(_o); _c := _c + 1;
  END LOOP;
  RETURN _c;
END $$;


--
-- Name: notify_users(uuid[], text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security','board','discussion','team_hold','committee','ops_alert') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
 INSERT INTO public.notification_outbox(event_key,kind,item_id,payload,processed_at,attempts)
 VALUES (_key,_kind,_item,jsonb_build_object('title_en',left(_en,300),'title_ar',''),now(),1)
 ON CONFLICT(event_key) DO NOTHING RETURNING id INTO _outbox;
 IF _outbox IS NULL THEN SELECT id INTO _outbox FROM public.notification_outbox WHERE event_key=_key; END IF;
 INSERT INTO public.notifications(user_id,outbox_id,dedupe_key,kind,item_id,title_en,title_ar,delivery,email_status)
 SELECT DISTINCT u.id,_outbox,_key,_kind,_item,left(_en,300),'',
   CASE WHEN coalesce(p.instant,true) THEN 'instant' ELSE 'digest' END,
   CASE WHEN coalesce(p.email_requested,false) THEN 'unavailable' ELSE 'not_requested' END
 FROM unnest(_user_ids) AS u(id)
 LEFT JOIN public.notification_preferences p ON p.user_id=u.id
 WHERE u.id IS NOT NULL AND NOT coalesce(p.unsubscribed_all,false)
 ON CONFLICT(user_id,dedupe_key) DO NOTHING;
END $$;


--
-- Name: operational_health(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.operational_health() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object(
    'ai_ok_24h', (SELECT count(*) FROM ai_usage WHERE started_at > now()-interval '24 hours' AND status='ok'),
    'ai_failed_24h', (SELECT count(*) FROM ai_usage WHERE started_at > now()-interval '24 hours' AND status NOT IN ('ok','pending','started')),
    'ai_last_error', (SELECT jsonb_build_object('at', started_at, 'code', left(error_code,200)) FROM ai_usage
        WHERE error_code IS NOT NULL ORDER BY started_at DESC LIMIT 1),
    'ai_errors_24h', (SELECT coalesce(jsonb_agg(x ORDER BY x.n DESC), '[]') FROM (
        SELECT left(coalesce(error_code, status), 120) AS code, kind, count(*) AS n, max(started_at) AS last_at
        FROM ai_usage WHERE started_at > now()-interval '24 hours' AND status NOT IN ('ok','pending','started')
        GROUP BY 1, 2) x),
    'outbox_pending', (SELECT count(*) FROM notification_outbox WHERE processed_at IS NULL),
    'outbox_failing', (SELECT count(*) FROM notification_outbox WHERE processed_at IS NULL AND last_error IS NOT NULL),
    'last_monthly_review', (SELECT max(created_at) FROM ai_suggestions WHERE period IS NOT NULL),
    'last_snapshot', (SELECT max(created_at) FROM radar_snapshots),
    'last_edition', (SELECT max(published_at) FROM radar_publications WHERE published_at IS NOT NULL),
    'oldest_raw_event', (SELECT min(created_at) FROM radar_events),
    'raw_events', (SELECT count(*) FROM radar_events),
    'last_item_change', (SELECT max(updated_at) FROM radar_items),
    'items', (SELECT count(*) FROM radar_items),
    'public_items', (SELECT count(*) FROM radar_items_public),
    'reviews_overdue', (SELECT count(*) FROM technology_stewardship WHERE next_review < now()),
    'db_size_mb', round(pg_database_size(current_database()) / 1048576.0)
  ) INTO r;
  RETURN r;
END $$;


--
-- Name: ops_access(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_access() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('ops_monitoring', auth.uid())
    AND public.security_is_viewer(auth.uid())
$$;


--
-- Name: ops_capture_integration_failure(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_capture_integration_failure() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  _cat text; _sev text; _module text; _code text;
BEGIN
  IF NOT public.feature_enabled('ops_monitoring') THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'ai_usage' THEN
    IF NEW.status NOT IN ('error','timeout') OR OLD.status = NEW.status THEN RETURN NEW; END IF;
    _code := CASE WHEN NEW.status = 'timeout' THEN 'timeout' ELSE coalesce(NEW.error_code, 'error') END;
    IF _code ~ '(quota|limit|blocked|budget|unpriced|disabled|cancel)' THEN RETURN NEW; END IF;
    _cat := 'ai_provider'; _sev := 'medium'; _module := 'ai:' || left(coalesce(NEW.kind, 'unknown'), 40);
  ELSIF TG_TABLE_NAME = 'webhook_deliveries' THEN
    IF NEW.status NOT IN ('failed','dead') OR OLD.status IS NOT DISTINCT FROM NEW.status AND NEW.status = 'dead' THEN RETURN NEW; END IF;
    _code := coalesce(NEW.last_error, 'failed');
    _cat := 'webhook'; _sev := CASE WHEN NEW.status = 'dead' THEN 'high' ELSE 'low' END;
    _module := 'webhook:delivery';
  ELSIF TG_TABLE_NAME = 'digest_email_sends' THEN
    IF NEW.code IN ('ok','pending','no_email','no_recipients') THEN RETURN NEW; END IF;
    _code := NEW.code;
    _cat := 'email'; _sev := CASE WHEN NEW.code = 'not_configured' THEN 'low' ELSE 'medium' END;
    _module := 'email:weekly_digest';
  ELSE
    RETURN NEW;
  END IF;
  _code := CASE WHEN lower(_code) ~ '^[a-z0-9_]{1,40}$' THEN lower(_code) ELSE 'failed' END;
  BEGIN
    PERFORM public.ops_error_record(md5(_cat || '|' || _module || '|' || _code), _cat, _sev,
      'production', '', _module, _cat || ' failure: ' || _code, '', 'server', NULL);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ops_capture_integration_failure skipped';
  END;
  RETURN NEW;
END $_$;


--
-- Name: ops_error_record(text, text, text, text, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_error_record(_fingerprint text, _category text, _severity text, _environment text, _app_version text, _module text, _message text, _stack text, _trust text, _request_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  _clean text := left(regexp_replace(coalesce(_message, ''),
    '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 500);
  _st text := left(regexp_replace(coalesce(_stack, ''),
    '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 4000);
  _id uuid;
  _inserted boolean;
  _prev text;
BEGIN
  _clean := regexp_replace(_clean, '[\w.+-]+@[\w-]+\.[\w.-]+', '[email]', 'g');
  _st := regexp_replace(_st, '[\w.+-]+@[\w-]+\.[\w.-]+', '[email]', 'g');
  IF _clean = '' THEN _clean := 'unknown error'; END IF;
  SELECT g.status INTO _prev FROM public.ops_error_groups g WHERE g.fingerprint = _fingerprint;
  INSERT INTO public.ops_error_groups AS g (fingerprint, category, severity, environment, app_version,
    module, message, stack, trust, last_request_id)
  VALUES (_fingerprint, _category, _severity, lower(left(coalesce(nullif(_environment,''),'production'),20)),
    left(coalesce(_app_version, ''), 40), left(coalesce(nullif(btrim(_module), ''), 'unknown'), 120),
    _clean, _st, _trust,
    CASE WHEN _request_id ~ '^[A-Za-z0-9._:-]{1,100}$' THEN _request_id END)
  ON CONFLICT (fingerprint) DO UPDATE SET
    occurrences = g.occurrences + 1,
    last_seen = now(),
    last_request_id = coalesce(EXCLUDED.last_request_id, g.last_request_id),
    app_version = EXCLUDED.app_version,
    -- server evidence outranks client reports; severity only escalates
    trust = CASE WHEN g.trust = 'server' OR EXCLUDED.trust = 'server' THEN 'server' ELSE 'client_reported' END,
    severity = CASE WHEN array_position(ARRAY['low','medium','high','critical'], EXCLUDED.severity)
        > array_position(ARRAY['low','medium','high','critical'], g.severity) THEN EXCLUDED.severity ELSE g.severity END,
    -- a resolved error that recurs is a regression and reopens; ignored stays ignored
    status = CASE WHEN g.status = 'resolved' THEN 'new' ELSE g.status END
  RETURNING g.id, (g.xmax = 0) INTO _id, _inserted;
  INSERT INTO public.ops_error_daily(group_id, day, n) VALUES (_id, (now() AT TIME ZONE 'utc')::date, 1)
    ON CONFLICT (group_id, day) DO UPDATE SET n = public.ops_error_daily.n + 1;
  IF _severity = 'critical' AND (_inserted OR _prev = 'resolved') THEN
    PERFORM public.ops_notify_admins('ops:error:' || _fingerprint || ':' || CASE WHEN _inserted THEN 'new'
      ELSE 'reopen:' || to_char(now(), 'YYYYMMDD') END, _id::text,
      'New critical error in ' || left(coalesce(nullif(btrim(_module), ''), 'unknown'), 80));
  END IF;
  RETURN jsonb_build_object('id', _id, 'new', _inserted);
END $_$;


--
-- Name: ops_error_set_status(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_error_set_status(_id uuid, _status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _old text;
BEGIN
  PERFORM public.ops_require_admin();
  IF _status IS NULL OR _status NOT IN ('new','acknowledged','resolved','ignored') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  SELECT g.status INTO _old FROM public.ops_error_groups g WHERE g.id = _id FOR UPDATE;
  IF _old IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF _old = _status THEN RETURN; END IF;
  UPDATE public.ops_error_groups SET status = _status, status_by = auth.uid(), status_at = now()
    WHERE id = _id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    'monitoring.error_status', _id::text, _old || ' -> ' || _status, 'database', 'success');
END $$;


--
-- Name: ops_errors_search(timestamp with time zone, timestamp with time zone, text[], text[], text[], text, text, text, uuid, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_errors_search(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone, _severities text[] DEFAULT NULL::text[], _categories text[] DEFAULT NULL::text[], _statuses text[] DEFAULT NULL::text[], _module text DEFAULT NULL::text, _environment text DEFAULT NULL::text, _q text DEFAULT NULL::text, _id uuid DEFAULT NULL::uuid, _limit integer DEFAULT 25, _offset integer DEFAULT 0) RETURNS TABLE(id uuid, fingerprint text, category text, severity text, environment text, app_version text, module text, message text, stack text, trust text, last_request_id text, occurrences bigint, first_seen timestamp with time zone, last_seen timestamp with time zone, status text, status_at timestamp with time zone, total bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _admin boolean := public.ops_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '7 days'), _t - interval '31 days');
  _lim integer := least(greatest(coalesce(_limit, 25), 1), 100);
  _off integer := least(greatest(coalesce(_offset, 0), 0), 5000);
  _qq text := nullif(left(btrim(coalesce(_q, '')), 100), '');
  _mod text := nullif(left(btrim(coalesce(_module, '')), 120), '');
BEGIN
  RETURN QUERY
  SELECT g.id, g.fingerprint, g.category, g.severity, g.environment, g.app_version, g.module,
    g.message, CASE WHEN _admin THEN g.stack ELSE ''::text END, g.trust, g.last_request_id,
    g.occurrences, g.first_seen, g.last_seen, g.status, g.status_at, count(*) OVER ()
  FROM public.ops_error_groups g
  WHERE g.last_seen >= _f AND g.first_seen < _t
    AND (_id IS NULL OR g.id = _id)
    AND (_severities IS NULL OR cardinality(_severities) = 0 OR g.severity = ANY(_severities))
    AND (_categories IS NULL OR cardinality(_categories) = 0 OR g.category = ANY(_categories))
    AND (_statuses IS NULL OR cardinality(_statuses) = 0 OR g.status = ANY(_statuses))
    AND (_environment IS NULL OR g.environment = left(_environment, 20))
    AND (_mod IS NULL OR g.module ILIKE '%' || replace(replace(replace(_mod, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    AND (_qq IS NULL OR concat_ws(' ', g.message, g.module, g.fingerprint, g.last_request_id)
      ILIKE '%' || replace(replace(replace(_qq, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ORDER BY g.last_seen DESC, g.id LIMIT _lim OFFSET _off;
END $$;


--
-- Name: ops_errors_summary(timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_errors_summary(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _admin boolean := public.ops_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '7 days'), _t - interval '31 days');
  _out jsonb;
BEGIN
  WITH d AS MATERIALIZED (
    SELECT g.id, g.module, g.message, g.category, g.severity, g.status, g.first_seen, g.last_seen,
      x.day, x.n
    FROM public.ops_error_daily x JOIN public.ops_error_groups g ON g.id = x.group_id
    WHERE x.day >= (_f AT TIME ZONE 'utc')::date AND x.day <= (_t AT TIME ZONE 'utc')::date
  ), grp2 AS MATERIALIZED (
    SELECT d.id, d.module, d.message, d.category, d.severity, d.status, d.first_seen, d.last_seen,
      sum(d.n) AS n
    FROM d GROUP BY 1,2,3,4,5,6,7,8
  )
  SELECT jsonb_build_object(
    'from', _f, 'to', _t,
    'total', coalesce((SELECT sum(g.n) FROM grp2 g), 0),
    'groups', (SELECT count(*) FROM grp2),
    'criticalHigh', coalesce((SELECT sum(g.n) FROM grp2 g WHERE g.severity IN ('critical','high')), 0),
    'newGroups', (SELECT count(*) FROM grp2 g WHERE g.first_seen >= _f),
    'byStatus', coalesce((SELECT jsonb_object_agg(s.st, s.c) FROM
        (SELECT g.status AS st, count(*) c FROM grp2 g GROUP BY 1) s), '{}'::jsonb),
    'byModule', coalesce((SELECT jsonb_agg(jsonb_build_object('module', m.md, 'count', m.c) ORDER BY m.c DESC, m.md) FROM
        (SELECT g.module AS md, sum(g.n) c FROM grp2 g GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10) m), '[]'::jsonb),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', x.dy, 'count', x.c) ORDER BY x.dy) FROM
        (SELECT d.day AS dy, sum(d.n) c FROM d GROUP BY 1) x), '[]'::jsonb),
    'frequent', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'module', f.module,
        'message', f.message, 'severity', f.severity, 'status', f.status, 'count', f.n) ORDER BY f.n DESC) FROM
        (SELECT * FROM grp2 g ORDER BY g.n DESC, g.last_seen DESC LIMIT 8) f), '[]'::jsonb),
    'recentCritical', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'module', r.module,
        'message', r.message, 'severity', r.severity, 'status', r.status, 'lastSeen', r.last_seen) ORDER BY r.last_seen DESC) FROM
        (SELECT * FROM grp2 g WHERE g.severity IN ('critical','high') ORDER BY g.last_seen DESC LIMIT 8) r), '[]'::jsonb),
    'isAdmin', _admin
  ) INTO _out;
  RETURN _out;
END $$;


--
-- Name: ops_health_record(text, text, integer, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_health_record(_service text, _status text, _latency integer, _code text, _source text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  _label text; _notify boolean; _fail_t integer; _rec_t integer;
  _cur text; _fails integer; _succ integer; _fcount bigint;
  _lsucc timestamptz; _lfail timestamptz; _lcode text; _llat integer; _open uuid;
  _bad boolean := _status IN ('degraded','down');
  _good boolean := _status = 'operational';
  _code_ok text := CASE WHEN _code ~ '^[a-z0-9_]{1,40}$' THEN _code END;
  _event text := NULL;
  _inc uuid;
BEGIN
  SELECT s.label, s.notify, s.fail_threshold, s.recover_threshold INTO _label, _notify, _fail_t, _rec_t
    FROM public.ops_services s WHERE s.key = _service;
  IF _label IS NULL THEN RAISE EXCEPTION 'unknown_service' USING ERRCODE = '22023'; END IF;
  IF _status IS NULL OR _status NOT IN ('operational','degraded','down','unknown') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ops_health_checks(service, status, latency_ms, error_code, source)
  VALUES (_service, _status, CASE WHEN _latency BETWEEN 0 AND 600000 THEN _latency END, _code_ok,
    CASE WHEN _source IN ('scheduled','manual','passive') THEN _source ELSE 'scheduled' END);
  INSERT INTO public.ops_service_state(service) VALUES (_service) ON CONFLICT DO NOTHING;
  SELECT t.status, t.consecutive_failures, t.consecutive_successes, t.failure_count, t.last_success_at,
      t.last_failure_at, t.last_error_code, t.last_latency_ms, t.open_incident
    INTO _cur, _fails, _succ, _fcount, _lsucc, _lfail, _lcode, _llat, _open
    FROM public.ops_service_state t WHERE t.service = _service FOR UPDATE;

  IF _status <> 'unknown' THEN _llat := _latency; END IF;
  IF _bad THEN
    _fails := _fails + 1; _succ := 0; _fcount := _fcount + 1; _lfail := now();
    _lcode := coalesce(_code_ok, _lcode);
  ELSIF _good THEN
    _succ := _succ + 1; _fails := 0; _lsucc := now();
  END IF;

  PERFORM set_config('app.ops_write', 'on', true);
  IF _bad AND _open IS NULL AND _fails >= _fail_t THEN
    INSERT INTO public.ops_incidents(service, started_at, worst_status, last_error_code, failed_checks)
    VALUES (_service, now(), _status, _code_ok, _fails) RETURNING id INTO _inc;
    _open := _inc;
    _event := 'start';
  ELSIF _bad AND _open IS NOT NULL THEN
    UPDATE public.ops_incidents SET failed_checks = failed_checks + 1,
      last_error_code = coalesce(_code_ok, last_error_code),
      worst_status = CASE WHEN _status = 'down' THEN 'down' ELSE worst_status END
    WHERE id = _open;
  ELSIF _good AND _open IS NOT NULL AND _succ >= _rec_t THEN
    UPDATE public.ops_incidents SET ended_at = now() WHERE id = _open;
    _inc := _open;
    _open := NULL;
    _event := 'recovered';
  END IF;
  PERFORM set_config('app.ops_write', 'off', true);

  -- displayed status follows the thresholds: a single blip doesn't flip an operational service
  IF _open IS NOT NULL THEN
    _cur := CASE WHEN _bad THEN _status ELSE 'degraded' END;
  ELSIF _good THEN
    _cur := 'operational';
  ELSIF _bad AND _cur = 'unknown' THEN
    _cur := _status;
  END IF;

  UPDATE public.ops_service_state SET status = _cur,
    consecutive_failures = _fails, consecutive_successes = _succ, failure_count = _fcount,
    last_checked_at = now(), last_success_at = _lsucc, last_failure_at = _lfail,
    last_error_code = _lcode, last_latency_ms = _llat, open_incident = _open
  WHERE service = _service;

  IF _event IS NOT NULL AND _notify THEN
    PERFORM public.ops_notify_admins('ops:incident:' || _inc::text || ':' || _event, _inc::text,
      CASE WHEN _event = 'start' THEN _label || ' outage started' ELSE _label || ' recovered' END);
  END IF;
  RETURN jsonb_build_object('status', _cur, 'event', _event, 'incident', _inc);
END $_$;


--
-- Name: ops_health_summary(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_health_summary(_days integer DEFAULT 7) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _admin boolean := public.ops_require();
  _d integer := least(greatest(coalesce(_days, 7), 1), 30);
  _f timestamptz := now() - make_interval(days => _d);
  _out jsonb;
BEGIN
  SELECT jsonb_build_object(
    'days', _d,
    'isAdmin', _admin,
    'services', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'key', s.key, 'label', s.label, 'mode', s.mode, 'enabled', s.enabled,
        'status', CASE WHEN NOT s.enabled THEN 'unknown'
          WHEN t.last_checked_at IS NULL OR t.last_checked_at < now() - make_interval(secs => s.interval_seconds * 3)
            THEN 'unknown' ELSE t.status END,
        'stale', t.last_checked_at IS NULL OR t.last_checked_at < now() - make_interval(secs => s.interval_seconds * 3),
        'lastCheckedAt', t.last_checked_at, 'lastSuccessAt', t.last_success_at,
        'lastFailureAt', t.last_failure_at, 'lastErrorCode', t.last_error_code,
        'latencyMs', t.last_latency_ms, 'failureCount', coalesce(t.failure_count, 0),
        'openIncident', t.open_incident,
        'availability', (SELECT round(100.0 * count(*) FILTER (WHERE c.status IN ('operational','degraded'))
            / nullif(count(*) FILTER (WHERE c.status <> 'unknown'), 0), 2)
          FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f),
        'checks', (SELECT count(*) FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f),
        'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', x.dy, 'uptime', x.up, 'avgMs', x.ms, 'checks', x.cnt) ORDER BY x.dy)
          FROM (SELECT (c.checked_at AT TIME ZONE 'utc')::date AS dy,
              round(100.0 * count(*) FILTER (WHERE c.status IN ('operational','degraded'))
                / nullif(count(*) FILTER (WHERE c.status <> 'unknown'), 0), 2) AS up,
              round(avg(c.latency_ms))::int AS ms, count(*) AS cnt
            FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f GROUP BY 1) x), '[]'::jsonb),
        'config', CASE WHEN _admin THEN jsonb_build_object('intervalSeconds', s.interval_seconds,
          'timeoutMs', s.timeout_ms, 'degradedMs', s.degraded_ms, 'failThreshold', s.fail_threshold,
          'recoverThreshold', s.recover_threshold, 'notify', s.notify) END
      ) ORDER BY s.key) FROM public.ops_services s LEFT JOIN public.ops_service_state t ON t.service = s.key), '[]'::jsonb),
    'incidents', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'service', i.service,
        'startedAt', i.started_at, 'endedAt', i.ended_at, 'worstStatus', i.worst_status,
        'errorCode', i.last_error_code, 'failedChecks', i.failed_checks,
        'durationSeconds', extract(epoch FROM coalesce(i.ended_at, now()) - i.started_at)::bigint)
        ORDER BY i.started_at DESC) FROM (SELECT * FROM public.ops_incidents oi
          WHERE coalesce(oi.ended_at, now()) >= _f ORDER BY oi.started_at DESC LIMIT 50) i), '[]'::jsonb),
    'failures', coalesce((SELECT jsonb_agg(jsonb_build_object('service', c.service, 'checkedAt', c.checked_at,
        'status', c.status, 'errorCode', c.error_code, 'latencyMs', c.latency_ms) ORDER BY c.checked_at DESC)
        FROM (SELECT * FROM public.ops_health_checks hc WHERE hc.checked_at >= _f AND hc.status IN ('degraded','down')
          ORDER BY hc.checked_at DESC LIMIT 50) c), '[]'::jsonb)
  ) INTO _out;
  RETURN _out;
END $$;


--
-- Name: ops_history_lock(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_history_lock() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.ops_prune', true) = 'on' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'ops_incidents'
     AND current_setting('app.ops_write', true) = 'on' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'monitoring history is append-only' USING ERRCODE = '42501';
END $$;


--
-- Name: ops_job_failed(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_job_failed(_job text, _detail text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
BEGIN
 IF NOT public.feature_enabled('job_alerts') THEN RETURN; END IF;
 IF _job IS NULL OR _job !~ '^[a-z0-9-]{1,60}$' THEN RAISE EXCEPTION 'bad_request'; END IF;
 PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
   WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)),
   'ops:job-failed:' || _job || ':' || (now() AT TIME ZONE 'Asia/Riyadh')::date::text, 'ops_alert', _job,
   left('Scheduled job failed: ' || _job || coalesce(' (' || nullif(left(_detail, 160), '') || ')', '') || '. See Monitoring, Scheduled jobs.', 300), '');
END $_$;


--
-- Name: ops_monitoring_prune(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_monitoring_prune(_dry_run boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _cutoff timestamptz := now() - interval '30 days';
  _checks bigint; _incidents bigint; _errors bigint; _daily bigint;
BEGIN
  SELECT count(*) INTO _checks FROM public.ops_health_checks WHERE checked_at < _cutoff;
  SELECT count(*) INTO _incidents FROM public.ops_incidents WHERE ended_at IS NOT NULL AND ended_at < _cutoff;
  SELECT count(*) INTO _errors FROM public.ops_error_groups WHERE last_seen < _cutoff;
  SELECT count(*) INTO _daily FROM public.ops_error_daily WHERE day < (_cutoff AT TIME ZONE 'utc')::date;
  IF coalesce(_dry_run, true) THEN
    RETURN jsonb_build_object('dryRun', true, 'cutoff', _cutoff, 'checks', _checks,
      'incidents', _incidents, 'errorGroups', _errors, 'dailyRows', _daily);
  END IF;
  PERFORM set_config('app.ops_prune', 'on', true);
  DELETE FROM public.ops_health_checks WHERE checked_at < _cutoff;
  DELETE FROM public.ops_incidents i WHERE i.ended_at IS NOT NULL AND i.ended_at < _cutoff
    AND NOT EXISTS (SELECT 1 FROM public.ops_service_state s WHERE s.open_incident = i.id);
  DELETE FROM public.ops_error_daily WHERE day < (_cutoff AT TIME ZONE 'utc')::date;
  DELETE FROM public.ops_error_groups WHERE last_seen < _cutoff;
  PERFORM set_config('app.ops_prune', 'off', true);
  RETURN jsonb_build_object('dryRun', false, 'cutoff', _cutoff, 'checks', _checks,
    'incidents', _incidents, 'errorGroups', _errors, 'dailyRows', _daily);
END $$;


--
-- Name: ops_monitoring_prune_preview(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_monitoring_prune_preview() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM public.ops_require_admin();
  RETURN public.ops_monitoring_prune(true);
END $$;


--
-- Name: ops_notify_admins(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_notify_admins(_key text, _item text, _text text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.feature_enabled('ops_monitoring') THEN RETURN; END IF;
  PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
    WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)), _key, 'ops_alert', _item, _text, '');
END $$;


--
-- Name: ops_require(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_require() RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('ops_monitoring', auth.uid());
  IF NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN public.is_active_admin(auth.uid());
END $$;


--
-- Name: ops_require_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_require_admin() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.ops_require() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
END $$;


--
-- Name: ops_service_config_set(text, integer, integer, integer, integer, integer, boolean, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_service_config_set(_service text, _interval integer, _timeout integer, _degraded integer, _fail integer, _recover integer, _notify boolean, _enabled boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _old record;
BEGIN
  PERFORM public.ops_require_admin();
  SELECT s.interval_seconds, s.timeout_ms, s.degraded_ms, s.fail_threshold, s.recover_threshold,
      s.notify, s.enabled INTO _old
    FROM public.ops_services s WHERE s.key = _service FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_service' USING ERRCODE = '22023'; END IF;
  UPDATE public.ops_services SET interval_seconds = _interval, timeout_ms = _timeout,
    degraded_ms = _degraded, fail_threshold = _fail, recover_threshold = _recover,
    notify = _notify, enabled = _enabled, updated_at = now(), updated_by = auth.uid()
  WHERE key = _service;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    'monitoring.service_config', _service,
    format('interval %s->%s, timeout %s->%s, degraded %s->%s, fail %s->%s, recover %s->%s, notify %s->%s, enabled %s->%s',
      _old.interval_seconds, _interval, _old.timeout_ms, _timeout, _old.degraded_ms, _degraded,
      _old.fail_threshold, _fail, _old.recover_threshold, _recover, _old.notify, _notify, _old.enabled, _enabled),
    'database', 'success');
END $$;


--
-- Name: ops_services_due(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_services_due(_force boolean DEFAULT false) RETURNS TABLE(key text, mode text, timeout_ms integer, degraded_ms integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT s.key, s.mode, s.timeout_ms, s.degraded_ms FROM public.ops_services s
  LEFT JOIN public.ops_service_state t ON t.service = s.key
  WHERE s.enabled AND (t.last_checked_at IS NULL
    OR t.last_checked_at <= now() - make_interval(secs => CASE WHEN _force THEN 60 ELSE s.interval_seconds - 15 END))
  ORDER BY s.key
$$;


--
-- Name: ops_trends_late_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ops_trends_late_check() RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.ai_trends_state;
BEGIN
 IF NOT public.feature_enabled('job_alerts') THEN RETURN false; END IF;
 IF NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT public.feature_enabled('ai') THEN RETURN false; END IF;
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1;
 IF NOT FOUND OR NOT s.weekly_enabled OR s.lease_token IS NOT NULL THEN RETURN false; END IF;
 IF s.updated_at IS NOT NULL AND s.updated_at > now() - interval '8 days' THEN RETURN false; END IF;
 PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
   WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)),
   'ops:trends-late:since:' || coalesce(to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), 'never'),
   'ops_alert', 'ai-trends',
   'The weekly AI trends report is late. Check Monitoring, Scheduled jobs (the schedule needs CRON_SECRET), or run it from the Trends page.', '');
 RETURN true;
END $$;


--
-- Name: perm_can_quadrant(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_can_quadrant(_uid uuid, _q text, _edit boolean) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE d record; g_edit boolean; g_view boolean;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN false; END IF;
  IF public.is_active_admin(_uid) THEN RETURN true; END IF;
  SELECT can_view, can_edit INTO d FROM public.perm_user_quadrants
   WHERE user_id=_uid AND quadrant_id=_q AND public.perm_live(expires_at);
  IF FOUND THEN RETURN CASE WHEN _edit THEN d.can_edit ELSE (d.can_view OR d.can_edit) END; END IF;
  SELECT bool_or(gq.can_edit), bool_or(gq.can_view OR gq.can_edit) INTO g_edit, g_view
    FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id
   WHERE m.user_id=_uid AND gq.quadrant_id=_q;
  IF g_view IS NOT NULL THEN RETURN CASE WHEN _edit THEN g_edit ELSE g_view END; END IF;
  IF EXISTS (SELECT 1 FROM public.perm_user_quadrants WHERE user_id=_uid AND public.perm_live(expires_at))
     OR EXISTS (SELECT 1 FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id WHERE m.user_id=_uid AND gq.can_edit) THEN
    RETURN NOT _edit;
  END IF;
  IF NOT _edit THEN RETURN true; END IF;
  RETURN public.has_role(_uid,'editor') AND (
    NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid)
    OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid AND quadrant=_q));
END $$;


--
-- Name: perm_can_service(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_can_service(_uid uuid, _svc text, _need text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT public.perm_level_rank(public.perm_service_level(_uid,_svc)) >= public.perm_level_rank(_need) $$;


--
-- Name: perm_can_technology(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_can_technology(_uid uuid, _item text, _edit boolean) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE d record; q text;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN false; END IF;
  IF public.is_active_admin(_uid) THEN RETURN true; END IF;
  SELECT can_view, can_edit INTO d FROM public.perm_user_technologies
   WHERE user_id=_uid AND item_id=_item AND public.perm_live(expires_at);
  IF FOUND THEN RETURN CASE WHEN _edit THEN d.can_edit ELSE (d.can_view OR d.can_edit) END; END IF;
  SELECT bool_or(gt.can_edit), bool_or(gt.can_view OR gt.can_edit) INTO d
    FROM public.perm_group_technologies gt JOIN public.perm_group_members m ON m.group_id=gt.group_id
   WHERE m.user_id=_uid AND gt.item_id=_item AND public.perm_live(gt.expires_at);
  IF d.bool_or IS NOT NULL AND (CASE WHEN _edit THEN d.bool_or ELSE true END) THEN RETURN true; END IF;
  SELECT data->>'quadrant' INTO q FROM public.radar_items WHERE id=_item;
  RETURN public.perm_can_quadrant(_uid, q, _edit);
END $$;


--
-- Name: perm_categories_sync_trigger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_categories_sync_trigger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.key = 'categories' THEN PERFORM public.perm_sync_quadrant_groups_core(); END IF;
  RETURN NEW;
END $$;


--
-- Name: perm_group_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_group_delete(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE g record; n int;
BEGIN
  PERFORM public.perm_require_admin();
  SELECT * INTO g FROM public.perm_groups WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF g.auto_created THEN RAISE EXCEPTION 'quadrant_group_protected'; END IF;
  IF g.grants_cyber_approval THEN RAISE EXCEPTION 'cyber_group_protected'; END IF;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE group_id=_id;
  DELETE FROM public.perm_service_grants WHERE subject_type='group' AND subject_id=_id;
  DELETE FROM public.perm_groups WHERE id=_id;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
  VALUES (auth.uid(), 'group_delete', 'group', _id, g.name, jsonb_build_object('members', n));
END $$;


--
-- Name: perm_group_save(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_group_save(_id uuid, _name text, _description text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE gid uuid; old record;
BEGIN
  PERFORM public.perm_require_admin();
  _name := btrim(COALESCE(_name,''));
  IF length(_name) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  _description := NULLIF(left(btrim(COALESCE(_description,'')), 500), '');
  IF EXISTS (SELECT 1 FROM public.perm_groups WHERE lower(name)=lower(_name) AND id IS DISTINCT FROM _id) THEN
    RAISE EXCEPTION 'duplicate_name';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.perm_groups(name, description, created_by) VALUES (_name, _description, auth.uid()) RETURNING id INTO gid;
    INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
      VALUES (auth.uid(), 'group_create', 'group', gid, _name, jsonb_build_object('description', _description));
  ELSE
    SELECT * INTO old FROM public.perm_groups WHERE id=_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    UPDATE public.perm_groups SET name=_name, description=_description,
      renamed_manually = renamed_manually OR (auto_created AND name <> _name)
     WHERE id=_id;
    gid := _id;
    INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
      VALUES (auth.uid(), 'group_update', 'group', gid, _name,
              jsonb_build_object('before', jsonb_build_object('name', old.name, 'description', old.description),
                                 'after', jsonb_build_object('name', _name, 'description', _description)));
  END IF;
  RETURN gid;
END $$;


--
-- Name: perm_group_set_members(uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_group_set_members(_group uuid, _users uuid[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE before uuid[]; n int;
BEGIN
  PERFORM public.perm_require_admin();
  IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_group) THEN RAISE EXCEPTION 'not_found'; END IF;
  _users := COALESCE(_users, '{}');
  IF EXISTS (SELECT 1 FROM unnest(_users) u WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=u)) THEN
    RAISE EXCEPTION 'invalid_user';
  END IF;
  SELECT COALESCE(array_agg(user_id ORDER BY user_id), '{}') INTO before FROM public.perm_group_members WHERE group_id=_group;
  DELETE FROM public.perm_group_members WHERE group_id=_group AND NOT (user_id = ANY(_users));
  INSERT INTO public.perm_group_members(group_id, user_id, added_by)
    SELECT _group, u, auth.uid() FROM (SELECT DISTINCT unnest(_users) u) s ON CONFLICT DO NOTHING;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE group_id=_group;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_group_members', 'group', _group, 'members',
            jsonb_build_object('before', to_jsonb(before), 'after', to_jsonb(_users)));
  RETURN n;
END $$;


--
-- Name: perm_level_rank(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_level_rank(_l text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE _l WHEN 'admin' THEN 3 WHEN 'write' THEN 2 WHEN 'read' THEN 1 ELSE 0 END $$;


--
-- Name: perm_live(timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_live(_exp timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT _exp IS NULL OR _exp > now() $$;


--
-- Name: perm_my_denied_services(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_my_denied_services() RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT s.key FROM public.perm_services s WHERE public.perm_service_denied(auth.uid(), s.key) ORDER BY s.sort $$;


--
-- Name: perm_my_locked_technologies(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_my_locked_technologies() RETURNS SETOF text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT DISTINCT t.item_id FROM (
    SELECT item_id FROM public.perm_user_technologies WHERE user_id=auth.uid()
    UNION SELECT gt.item_id FROM public.perm_group_technologies gt JOIN public.perm_group_members m ON m.group_id=gt.group_id WHERE m.user_id=auth.uid()
  ) t WHERE public.perm_technology_locked(auth.uid(), t.item_id) $$;


--
-- Name: perm_my_services(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_my_services() RETURNS TABLE(service_key text, level text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT s.key, public.perm_service_level(auth.uid(), s.key) FROM public.perm_services s WHERE auth.uid() IS NOT NULL ORDER BY s.sort $$;


--
-- Name: perm_radar_items_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_radar_items_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN coalesce(NEW, OLD); END IF;
  IF public.perm_service_denied(uid, 'technologies.edit') THEN
    RAISE EXCEPTION 'permission_denied:technologies.edit' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'INSERT' AND public.perm_technology_locked(uid, OLD.id) THEN
    RAISE EXCEPTION 'permission_denied:technology' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;


--
-- Name: perm_requests_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_requests_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF public.perm_service_denied(auth.uid(), 'requests.submit') THEN
    RAISE EXCEPTION 'permission_denied:requests.submit' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: perm_require_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_require_admin() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
END $$;


--
-- Name: perm_require_service(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_require_service(_svc text) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF public.perm_service_denied(auth.uid(), _svc) THEN
    RAISE EXCEPTION 'permission_denied:%', _svc USING ERRCODE = '42501';
  END IF;
END $$;


--
-- Name: perm_service_denied(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_service_denied(_uid uuid, _svc text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT _uid IS NOT NULL AND NOT public.is_active_admin(_uid)
    AND EXISTS (SELECT 1 FROM public.perm_service_grants g
       WHERE g.service_key = _svc AND public.perm_live(g.expires_at)
         AND ((g.subject_type='user' AND g.subject_id=_uid)
           OR (g.subject_type='group' AND g.subject_id IN (SELECT group_id FROM public.perm_group_members WHERE user_id=_uid))))
    AND public.perm_service_level(_uid, _svc) = 'none' $$;


--
-- Name: perm_service_level(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_service_level(_uid uuid, _svc text) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE lvls text[]; sec text;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN 'none'; END IF;
  IF public.is_active_admin(_uid) THEN RETURN 'admin'; END IF;
  SELECT array_agg(g.level) INTO lvls FROM public.perm_service_grants g
   WHERE g.service_key = _svc AND public.perm_live(g.expires_at)
     AND ((g.subject_type='user' AND g.subject_id=_uid)
       OR (g.subject_type='group' AND g.subject_id IN (SELECT group_id FROM public.perm_group_members WHERE user_id=_uid)));
  IF lvls IS NOT NULL THEN
    IF 'none' = ANY(lvls) THEN RETURN 'none'; END IF;
    RETURN (SELECT l FROM unnest(lvls) l ORDER BY public.perm_level_rank(l) DESC LIMIT 1);
  END IF;
  SELECT section INTO sec FROM public.perm_services WHERE key=_svc;
  IF public.has_role(_uid,'editor') THEN RETURN CASE WHEN sec='content' THEN 'write' ELSE 'read' END; END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_uid) THEN RETURN CASE WHEN sec='content' THEN 'read' ELSE 'none' END; END IF;
  RETURN 'none';
END $$;


--
-- Name: perm_set_quadrant_grant(text, uuid, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_set_quadrant_grant(_subject_type text, _subject uuid, _quadrant text, _level text, _expires timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE v boolean; e boolean;
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','view','edit') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF COALESCE(btrim(_quadrant),'') = '' OR NOT EXISTS (
     SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) c
      WHERE c->>'id' = _quadrant) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  v := _level IN ('view','edit'); e := _level = 'edit';
  IF _subject_type = 'group' THEN
    IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_group_quadrants WHERE group_id=_subject AND quadrant_id=_quadrant;
    ELSE INSERT INTO public.perm_group_quadrants(group_id, quadrant_id, can_view, can_edit) VALUES (_subject,_quadrant,v,e)
      ON CONFLICT (group_id, quadrant_id) DO UPDATE SET can_view=v, can_edit=e; END IF;
  ELSIF _subject_type = 'user' THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_user_quadrants WHERE user_id=_subject AND quadrant_id=_quadrant;
    ELSE INSERT INTO public.perm_user_quadrants(user_id, quadrant_id, can_view, can_edit, expires_at) VALUES (_subject,_quadrant,v,e,_expires)
      ON CONFLICT (user_id, quadrant_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSE RAISE EXCEPTION 'invalid_subject'; END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_quadrant_grant', _subject_type, _subject, _quadrant, jsonb_build_object('level', _level, 'expires_at', _expires));
END $$;


--
-- Name: perm_set_service_grant(text, uuid, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_set_service_grant(_subject_type text, _subject uuid, _service text, _level text, _expires timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','read','write','admin') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF _subject_type NOT IN ('user','group') THEN RAISE EXCEPTION 'invalid_subject'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perm_services WHERE key=_service) THEN RAISE EXCEPTION 'invalid_service'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  IF _subject_type='group' AND NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _subject_type='user' AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _level = 'inherit' THEN
    DELETE FROM public.perm_service_grants WHERE subject_type=_subject_type AND subject_id=_subject AND service_key=_service;
  ELSE
    INSERT INTO public.perm_service_grants(subject_type, subject_id, service_key, level, expires_at)
      VALUES (_subject_type,_subject,_service,_level,_expires)
      ON CONFLICT (subject_type, subject_id, service_key) DO UPDATE SET level=_level, expires_at=_expires;
  END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_service_grant', _subject_type, _subject, _service, jsonb_build_object('level', _level, 'expires_at', _expires));
END $$;


--
-- Name: perm_set_technology_grant(text, uuid, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_set_technology_grant(_subject_type text, _subject uuid, _item text, _level text, _expires timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE v boolean; e boolean;
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','view','edit') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'invalid_technology'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  v := _level IN ('view','edit'); e := _level = 'edit';
  IF _subject_type = 'group' THEN
    IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_group_technologies WHERE group_id=_subject AND item_id=_item;
    ELSE INSERT INTO public.perm_group_technologies(group_id, item_id, can_view, can_edit, expires_at) VALUES (_subject,_item,v,e,_expires)
      ON CONFLICT (group_id, item_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSIF _subject_type = 'user' THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_user_technologies WHERE user_id=_subject AND item_id=_item;
    ELSE INSERT INTO public.perm_user_technologies(user_id, item_id, can_view, can_edit, expires_at) VALUES (_subject,_item,v,e,_expires)
      ON CONFLICT (user_id, item_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSE RAISE EXCEPTION 'invalid_subject'; END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_technology_grant', _subject_type, _subject, _item, jsonb_build_object('level', _level, 'expires_at', _expires));
END $$;


--
-- Name: perm_set_user_groups(uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_set_user_groups(_user uuid, _groups uuid[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE before uuid[]; n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_user) THEN RAISE EXCEPTION 'not_found'; END IF;
  _groups := COALESCE(_groups, '{}');
  IF EXISTS (SELECT 1 FROM unnest(_groups) g WHERE NOT EXISTS (SELECT 1 FROM public.perm_groups p WHERE p.id=g)) THEN
    RAISE EXCEPTION 'invalid_group';
  END IF;
  SELECT COALESCE(array_agg(group_id ORDER BY group_id), '{}') INTO before FROM public.perm_group_members WHERE user_id=_user;
  DELETE FROM public.perm_group_members WHERE user_id=_user AND NOT (group_id = ANY(_groups));
  INSERT INTO public.perm_group_members(group_id, user_id, added_by)
    SELECT DISTINCT g, _user, auth.uid() FROM unnest(_groups) g ON CONFLICT DO NOTHING;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE user_id=_user;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_user_groups', 'user', _user, 'groups',
            jsonb_build_object('before', to_jsonb(before), 'after', to_jsonb(_groups)));
  RETURN n;
END $$;


--
-- Name: perm_sync_quadrant_groups(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_sync_quadrant_groups() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  n := public.perm_sync_quadrant_groups_core();
  INSERT INTO public.perm_audit(actor, action, target, details) VALUES (auth.uid(), 'sync_groups', 'quadrants', jsonb_build_object('created', n));
  RETURN n;
END $$;


--
-- Name: perm_sync_quadrant_groups_core(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_sync_quadrant_groups_core() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n integer := 0; cat jsonb; qname text;
BEGIN
  FOR cat IN SELECT jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) LOOP
    CONTINUE WHEN COALESCE(cat->>'id','') = '';
    qname := left(COALESCE(NULLIF(btrim(cat->>'name'),''), cat->>'id'), 80);
    IF EXISTS (SELECT 1 FROM public.perm_groups WHERE quadrant_id = cat->>'id' AND auto_created) THEN
      UPDATE public.perm_groups SET name = qname
       WHERE quadrant_id = cat->>'id' AND auto_created AND NOT renamed_manually AND name <> qname
         AND NOT EXISTS (SELECT 1 FROM public.perm_groups g2 WHERE g2.name = qname);
    ELSIF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE name = qname) THEN
      INSERT INTO public.perm_groups(name, quadrant_id, is_quadrant_group, auto_created)
        VALUES (qname, cat->>'id', true, true);
      n := n + 1;
    END IF;
  END LOOP;
  -- Quadrant removed: drop its auto group (grants cascade); manual groups are kept.
  DELETE FROM public.perm_groups g WHERE g.auto_created AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) c
    WHERE c->>'id' = g.quadrant_id);
  RETURN n;
END $$;


--
-- Name: perm_technology_locked(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.perm_technology_locked(_uid uuid, _item text) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE d record; g boolean;
BEGIN
  IF _uid IS NULL OR public.is_active_admin(_uid) THEN RETURN false; END IF;
  SELECT can_edit INTO d FROM public.perm_user_technologies WHERE user_id=_uid AND item_id=_item AND public.perm_live(expires_at);
  IF FOUND THEN RETURN NOT d.can_edit; END IF;
  SELECT bool_or(gt.can_edit) INTO g FROM public.perm_group_technologies gt
    JOIN public.perm_group_members m ON m.group_id=gt.group_id
   WHERE m.user_id=_uid AND gt.item_id=_item AND public.perm_live(gt.expires_at);
  RETURN g IS NOT NULL AND NOT g;
END $$;


--
-- Name: public_holiday_remove(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.public_holiday_remove(_day date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 DELETE FROM public.public_holidays WHERE day = _day;
 IF FOUND THEN
  PERFORM public.audit_record(auth.uid(),'public_holiday.remove','public_holidays','success', to_char(_day,'YYYY-MM-DD'));
 END IF;
 RETURN public.request_sla_get();
END $$;


--
-- Name: public_holiday_save(date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.public_holiday_save(_day date, _name text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _day IS NULL OR _day NOT BETWEEN DATE '2020-01-01' AND DATE '2100-12-31'
    OR _name IS NULL OR char_length(btrim(_name)) NOT BETWEEN 1 AND 80 THEN
  RAISE EXCEPTION 'invalid_holiday';
 END IF;
 INSERT INTO public.public_holidays(day, name, created_by) VALUES (_day, btrim(_name), auth.uid())
 ON CONFLICT (day) DO UPDATE SET name = excluded.name;
 PERFORM public.audit_record(auth.uid(),'public_holiday.save','public_holidays','success', to_char(_day,'YYYY-MM-DD')||' '||btrim(_name));
 RETURN public.request_sla_get();
END $$;


--
-- Name: quarterly_report_schedule_get(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.quarterly_report_schedule_get() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.quarterly_report_schedule;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.quarterly_report_schedule WHERE id;
  RETURN jsonb_build_object(
    'enabled', COALESCE(s.enabled, false),
    'recipients', to_jsonb(COALESCE(s.recipients, '{}'::text[])),
    'updated_at', s.updated_at);
END $$;


--
-- Name: quarterly_report_schedule_recipients(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.quarterly_report_schedule_recipients() RETURNS text[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT COALESCE((SELECT recipients FROM public.quarterly_report_schedule WHERE id AND enabled), '{}'::text[])
$$;


--
-- Name: quarterly_report_schedule_save(boolean, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.quarterly_report_schedule_save(_enabled boolean, _recipients text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE
  u uuid := auth.uid();
  clean text[];
  bad text;
BEGIN
  IF NOT public.is_active_admin(u) THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT e ORDER BY e), '{}'::text[]) INTO clean
    FROM (SELECT lower(btrim(x)) AS e FROM unnest(COALESCE(_recipients, '{}'::text[])) x) t
    WHERE e <> '';
  SELECT e INTO bad FROM unnest(clean) e
    WHERE length(e) > 254 OR e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Not a valid email address.' USING ERRCODE = '22023';
  END IF;
  IF cardinality(clean) > 25 THEN
    RAISE EXCEPTION 'At most 25 recipients.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(_enabled, false) AND cardinality(clean) = 0 THEN
    RAISE EXCEPTION 'Add at least one recipient before switching the schedule on.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.quarterly_report_schedule
     SET enabled = COALESCE(_enabled, false), recipients = clean, updated_at = now(), updated_by = u
   WHERE id;
  -- Audit the change without storing the addresses themselves.
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (u, 'quarterly_report.schedule', 'quarterly_report_schedule',
          format('enabled=%s recipients=%s', COALESCE(_enabled, false)::text, cardinality(clean)));
  RETURN public.quarterly_report_schedule_get();
END $_$;


--
-- Name: r11_may_inspect(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.r11_may_inspect(_target uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
BEGIN
  -- Service role, cron and direct database sessions are not end-user probes.
  IF c IS NULL OR coalesce(c->>'role', '') NOT IN ('authenticated', 'anon') THEN RETURN true; END IF;
  -- Triggers run fixed internal logic (e.g. notifying reviewers), never caller-chosen ids.
  IF pg_trigger_depth() > 0 THEN RETURN true; END IF;
  IF auth.uid() IS NOT NULL AND _target IS NOT DISTINCT FROM auth.uid() THEN RETURN true; END IF;
  RETURN auth.uid() IS NOT NULL AND public.is_active_admin(auth.uid());
END $$;


--
-- Name: radar_change_events_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_change_events_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN RAISE EXCEPTION 'radar_change_events is append-only'; END $$;


--
-- Name: radar_config_public(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_config_public() RETURNS TABLE(key text, value jsonb, updated_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
  SELECT c.key,
    CASE WHEN c.key = 'settings' AND jsonb_typeof(c.value) = 'object' THEN
      jsonb_strip_nulls(jsonb_build_object(
        'title', c.value->'title', 'titleAr', c.value->'titleAr',
        'logo', CASE WHEN public.radar_logo_valid(c.value->'logo') THEN c.value->'logo' END,
        'arabicEnabled', CASE WHEN jsonb_typeof(c.value->'arabicEnabled') = 'boolean' THEN c.value->'arabicEnabled' END,
        'designTheme', CASE WHEN c.value->>'designTheme' IN ('classic','quantum','circuit','holo','neural','orbit','strata','warp','mission','galactic','city','tobe','chronos','mosaic','reactor','fabric','doppler') THEN c.value->'designTheme' END,
        'loginStyle', CASE WHEN c.value->>'loginStyle' IN ('radar','split','glass','minimal','blueprint','orbit') THEN c.value->'loginStyle' END,
        'siteMode', CASE WHEN c.value->>'siteMode' IN ('auto','light','dark') THEN c.value->'siteMode' END,
        'size', c.value->'size', 'colorTheme', c.value->'colorTheme', 'fontTheme', c.value->'fontTheme',
        'footerFirst', c.value->'footerFirst', 'footerSecond', c.value->'footerSecond',
        'footerPrefix', CASE WHEN jsonb_typeof(c.value->'footerPrefix') = 'string'
                         AND char_length(c.value->>'footerPrefix') <= 80 THEN c.value->'footerPrefix' END,
        'footerFirstUrl', CASE WHEN jsonb_typeof(c.value->'footerFirstUrl') = 'string'
                         AND (c.value->>'footerFirstUrl' = '' OR c.value->>'footerFirstUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerFirstUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerFirstUrl' END,
        'footerSecondUrl', CASE WHEN jsonb_typeof(c.value->'footerSecondUrl') = 'string'
                         AND (c.value->>'footerSecondUrl' = '' OR c.value->>'footerSecondUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerSecondUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerSecondUrl' END,
        'about', CASE WHEN jsonb_typeof(c.value->'about') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'version', CASE WHEN jsonb_typeof(c.value->'about'->'version') = 'string'
              AND char_length(c.value->'about'->>'version') <= 40 THEN c.value->'about'->'version' END,
            'developers', CASE WHEN jsonb_typeof(c.value->'about'->'developers') = 'string'
              AND char_length(c.value->'about'->>'developers') <= 500 THEN c.value->'about'->'developers' END,
            'updates', CASE WHEN jsonb_typeof(c.value->'about'->'updates') = 'string'
              AND char_length(c.value->'about'->>'updates') <= 3000 THEN c.value->'about'->'updates' END)) END,
        'navMenu', c.value->'navMenu', 'guestEntryEnabled', c.value->'guestEntryEnabled',
        'ssoEnabled', to_jsonb(coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'ssoEnforced', to_jsonb(coalesce((c.value->>'ssoEnforced')::boolean, false)
                       AND coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'radarStyle', CASE WHEN c.value->>'radarStyle' IN ('pulse','neon','glass','constellation','blueprint')
                       THEN to_jsonb(c.value->>'radarStyle') END,
        'detailStyle', CASE WHEN c.value->>'detailStyle' IN ('classic','drawer','mission','glass','bento','brief','dossier','board')
                       THEN to_jsonb(c.value->>'detailStyle') END,
        'techPageLayout', CASE WHEN c.value->>'techPageLayout' IN ('classic','brief','dossier','board')
                       THEN to_jsonb(c.value->>'techPageLayout') END,
        'govcomLayout', CASE WHEN c.value->>'govcomLayout' IN ('classic','mission','boardroom')
                       THEN to_jsonb(c.value->>'govcomLayout') END,
        'radarIndicators', CASE WHEN jsonb_typeof(c.value->'radarIndicators') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'change', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'change') = 'boolean' THEN c.value->'radarIndicators'->'change' END,
            'review', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'review') = 'boolean' THEN c.value->'radarIndicators'->'review' END,
            'security', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'security') = 'boolean' THEN c.value->'radarIndicators'->'security' END,
            'licence', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'licence') = 'boolean' THEN c.value->'radarIndicators'->'licence' END))
          END))
    ELSE c.value END,
    c.updated_at
  FROM public.radar_config c
  WHERE c.key IN ('categories', 'settings')
  UNION ALL
  SELECT c.key, c.value->'published', c.updated_at FROM public.radar_config c
  WHERE c.key='homeLayout' AND public.home_layout_valid(c.value->'published');
$_$;


--
-- Name: radar_config_validate_logo(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_config_validate_logo() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.key = 'settings' AND jsonb_typeof(NEW.value) = 'object'
     AND NOT public.radar_logo_valid(NEW.value->'logo') THEN
    RAISE EXCEPTION 'invalid_logo' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: radar_create_draft(text, date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_create_draft(_title text, _release_date date, _changelog text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _id uuid; _n int; _cats jsonb; _settings jsonb;
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.has_role(auth.uid(), 'admin') OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _title IS NULL OR char_length(btrim(_title)) < 3 THEN RAISE EXCEPTION 'title_required' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_items_replace'));
  SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
  SELECT jsonb_object_agg(k, value->k) INTO _settings
    FROM public.radar_config CROSS JOIN unnest(ARRAY['colorTheme','fontTheme','title','titleAr']) AS k
    WHERE key = 'settings' AND value ? k;
  INSERT INTO public.radar_publications (title, release_date, changelog, categories, settings, created_by)
    VALUES (btrim(_title), coalesce(_release_date, current_date), coalesce(_changelog, ''), coalesce(_cats, '[]'::jsonb), _settings, auth.uid())
    RETURNING id INTO _id;
  INSERT INTO public.radar_publication_items (publication_id, item_id, name, ring, quadrant, data)
    SELECT _id, i.id, coalesce(i.data->>'name', i.id), i.data->>'ring', i.data->>'quadrant', public.sanitize_radar_item(i.data)
    FROM public.radar_items i;
  GET DIAGNOSTICS _n = ROW_COUNT;
  UPDATE public.radar_publications SET item_count = _n,
    checksum = encode(extensions.digest(coalesce((SELECT string_agg(item_id || ':' || data::text, '|' ORDER BY item_id) FROM public.radar_publication_items WHERE publication_id = _id), ''), 'sha256'), 'hex')
    WHERE id = _id;
  INSERT INTO public.admin_activity (user_id, action, target, details) VALUES (auth.uid(), 'edition_draft', _id::text, btrim(_title));
  RETURN _id;
END $$;


--
-- Name: radar_current_publication_refresh(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_current_publication_refresh() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if coalesce((select approved_only from public.radar_publish_policy where id = 1), false) then
    perform public.radar_refresh_public();
  end if;
  return new;
end $$;


--
-- Name: radar_discard_draft(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_discard_draft(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.radar_publications WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_a_draft' USING ERRCODE = '22023'; END IF;
END $$;


--
-- Name: radar_import_batch(text, jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_import_batch(_mode text, _items jsonb, _reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  it jsonb; cur public.radar_items; adds int := 0; updates int := 0; skipped int := 0;
  failures jsonb := '[]'::jsonb; snap uuid; n int := 0;
BEGIN
 PERFORM public.feature_require_operation('excel_import');
  IF auth.uid() IS NULL OR NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF _mode NOT IN ('add','update','merge') THEN RAISE EXCEPTION 'invalid_mode'; END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 OR jsonb_array_length(_items) > 1000 THEN
    RAISE EXCEPTION 'invalid_items'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_import'));

  -- Previous version kept as a restorable snapshot.
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items)
  SELECT auth.uid(), 'import_' || _mode, count(*), coalesce(jsonb_agg(data order by sort), '[]'::jsonb) FROM public.radar_items
  RETURNING id INTO snap;

  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    SELECT * INTO cur FROM public.radar_items WHERE id = it->>'id';
    IF (FOUND AND _mode = 'add') OR (NOT FOUND AND _mode = 'update') THEN skipped := skipped + 1; CONTINUE; END IF;
    BEGIN
      IF FOUND THEN
        PERFORM public.radar_mutate_item('update', it, cur.revision, _reason, 'import'); updates := updates + 1;
      ELSE
        PERFORM public.radar_mutate_item('create', it, NULL, _reason, 'import'); adds := adds + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      failures := failures || jsonb_build_object('row', n, 'id', it->>'id', 'name', it->>'name', 'error', SQLERRM);
    END;
  END LOOP;

  IF jsonb_array_length(failures) > 0 THEN
    RAISE EXCEPTION 'import_failed' USING DETAIL = jsonb_build_object('failed', failures, 'total', n)::text;
  END IF;
  RETURN jsonb_build_object('adds', adds, 'updates', updates, 'skipped', skipped, 'total', n, 'snapshot_id', snap);
end $$;


--
-- Name: radar_item_status_dates(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_item_status_dates() RETURNS TABLE(item_id text, first_seen_at timestamp with time zone, last_reviewed_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  RETURN QUERY
  SELECT p.id::text,
    least(
      (SELECT min(e.created_at) FROM public.radar_change_events e WHERE e.item_id = p.id),
      (SELECT a.created_on::timestamptz FROM public.technology_access_state a WHERE a.item_id = p.id)
    ),
    greatest(
      (SELECT max(r.completed_on)::timestamptz FROM public.technology_review_receipts r WHERE r.item_id = p.id),
      (SELECT max(v.created_at) FROM public.review_events v WHERE v.item_id = p.id AND v.kind = 'reviewed'),
      (SELECT s.last_reviewed::timestamptz FROM public.technology_stewardship s WHERE s.item_id = p.id)
    )
  FROM public.radar_items_public p;
END $$;


--
-- Name: radar_items_adopt_gate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_items_adopt_gate() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); clr uuid; req_id uuid;
BEGIN
  IF coalesce(NEW.data->>'ring','') <> 'adopt' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND coalesce(OLD.data->>'ring','') = 'adopt' THEN RETURN NEW; END IF;
  -- System jobs without a signed-in person (service role / migrations) are trusted as before.
  IF uid IS NULL AND (auth.role()='service_role' OR session_user='postgres') THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    -- Exact historical restore of this technology as it was.
    IF EXISTS(SELECT 1 FROM public.radar_change_events WHERE item_id=NEW.id AND "after"=NEW.data) THEN RETURN NEW; END IF;
    -- Import/replace re-inserting a technology that was in Adopt in the snapshot taken this transaction.
    IF EXISTS(SELECT 1 FROM public.radar_snapshots s, jsonb_array_elements(coalesce(s.items,'[]'::jsonb)) e
              WHERE s.created_at = now() AND e->>'id' = NEW.id AND e->>'ring' = 'adopt') THEN RETURN NEW; END IF;
  END IF;
  BEGIN
    req_id := nullif(current_setting('radar.request_id', true), '')::uuid;
  EXCEPTION WHEN others THEN req_id := NULL;
  END;
  SELECT id INTO clr FROM public.adopt_clearances
   WHERE used_at IS NULL AND approved_at > now() - interval '90 days'
     AND approved_by IS DISTINCT FROM uid
     AND public.is_cyber_approver(approved_by)
     AND (item_id = NEW.id OR (req_id IS NOT NULL AND request_id = req_id))
   ORDER BY approved_at DESC LIMIT 1;
  IF clr IS NULL THEN
    RAISE EXCEPTION 'adopt_clearance_required' USING ERRCODE='42501',
      HINT = 'A Cybersecurity approver must clear this technology for Adopt first.';
  END IF;
  UPDATE public.adopt_clearances SET used_at=now(), used_by=uid WHERE id=clr;
  NEW.data := NEW.data || jsonb_build_object('securityStatus','Approved');
  RETURN NEW;
END $$;


--
-- Name: radar_items_bump_revision(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_items_bump_revision() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN NEW.revision := OLD.revision + 1; RETURN NEW; END $$;


--
-- Name: radar_items_exit_plan_on_hold(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_items_exit_plan_on_hold() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NEW.data->>'ring' = 'hold'
    AND (TG_OP = 'INSERT' OR OLD.data->>'ring' IS DISTINCT FROM 'hold')
    AND public.feature_enabled('exit_plan_tracking') THEN
   PERFORM public.exit_plan_open_internal(NEW.id, auth.uid(), 'Moved to Hold');
 END IF;
 RETURN NEW;
END $$;


--
-- Name: radar_items_quadrant_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_items_quadrant_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN COALESCE(NEW, OLD); END IF; -- service jobs
  IF TG_OP IN ('UPDATE','DELETE') AND NOT public.can_edit_quadrant(uid, OLD.data->>'quadrant') THEN
    RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE = '42501', DETAIL = OLD.data->>'quadrant';
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') AND NOT public.can_edit_quadrant(uid, NEW.data->>'quadrant') THEN
    RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE = '42501', DETAIL = NEW.data->>'quadrant';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;


--
-- Name: radar_items_record_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_items_record_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _op text; _src text := COALESCE(NULLIF(current_setting('radar.source', true), ''), 'direct');
BEGIN
  IF TG_OP = 'INSERT' THEN _op := CASE WHEN _src LIKE 'restore%' THEN 'restore' ELSE 'create' END;
  ELSIF TG_OP = 'DELETE' THEN _op := 'delete';
  ELSIF OLD.data->>'ring' IS DISTINCT FROM NEW.data->>'ring' OR OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN _op := 'move';
  ELSE _op := 'update'; END IF;
  INSERT INTO public.radar_change_events(actor, item_id, operation, before, after, reason, source, request_id)
  VALUES (auth.uid(), COALESCE(NEW.id, OLD.id), _op,
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.data END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.data END,
    NULLIF(current_setting('radar.reason', true), ''), _src,
    NULLIF(current_setting('radar.request_id', true), '')::uuid);
  RETURN NULL;
END $$;


--
-- Name: radar_logo_valid(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_logo_valid(_logo jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
  SELECT _logo IS NULL OR jsonb_typeof(_logo) = 'null'
    OR (jsonb_typeof(_logo) = 'string' AND (
         _logo #>> '{}' = ''
      OR _logo #>> '{}' ~ '^/brand/logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$'
      OR _logo #>> '{}' ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$'));
$_$;


--
-- Name: radar_metrics(date, date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_metrics(_from date, _to date, _tz text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _start timestamptz; _end timestamptz; _r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 731 THEN RAISE EXCEPTION 'invalid_range' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = _tz) THEN RAISE EXCEPTION 'invalid_timezone' USING ERRCODE = '22023'; END IF;
  _start := (_from::timestamp) AT TIME ZONE _tz;
  _end := ((_to + 1)::timestamp) AT TIME ZONE _tz;
  SELECT jsonb_build_object(
    'hourly', (SELECT jsonb_build_object('views', coalesce(sum(views),0), 'searches', coalesce(sum(searches),0), 'tech_views', coalesce(sum(tech_views),0))
               FROM radar_event_hourly WHERE hour >= _start AND hour < _end),
    'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d, 'views', v, 'searches', s, 'tech_views', t) ORDER BY d), '[]'::jsonb) FROM (
                 SELECT g::date d,
                   coalesce(sum(h.views),0) v, coalesce(sum(h.searches),0) s, coalesce(sum(h.tech_views),0) t
                 FROM generate_series(_from, _to, interval '1 day') g
                 LEFT JOIN radar_event_hourly h ON (h.hour AT TIME ZONE _tz)::date = g::date
                 GROUP BY g) x),
    'daily_utc', (SELECT jsonb_build_object('views', coalesce(sum(views),0), 'searches', coalesce(sum(searches),0), 'tech_views', coalesce(sum(tech_views),0),
                    'unique_visitors_est', coalesce(sum(unique_visitors),0), 'duplicates', coalesce(sum(duplicates),0),
                    'throttled', coalesce(sum(throttled),0), 'rejected', coalesce(sum(rejected),0), 'estimated_days', count(*) FILTER (WHERE estimated), 'days_with_data', count(*))
                  FROM radar_event_daily WHERE day BETWEEN _from AND _to),
    'signed_in_users', (SELECT count(DISTINCT user_id) FROM admin_activity WHERE action = 'sign_in' AND created_at >= _start AND created_at < _end),
    'top_technologies', (SELECT coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'views', v) ORDER BY v DESC), '[]'::jsonb) FROM (
                 SELECT item_id, sum(views) v FROM radar_item_daily WHERE day BETWEEN _from AND _to GROUP BY item_id ORDER BY 2 DESC LIMIT 50) t),
    'tech_series', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'item_id', item_id, 'views', views)), '[]'::jsonb)
                 FROM radar_item_daily WHERE day BETWEEN _from AND _to),
    'retention', jsonb_build_object(
      'daily_since', (SELECT min(day) FROM radar_event_daily),
      'hourly_since', (SELECT min(hour) FROM radar_event_hourly),
      'raw_since', (SELECT min(created_at) FROM radar_events),
      'last_event', (SELECT max(hour) FROM radar_event_hourly))
  ) INTO _r;
  RETURN _r;
END $$;


--
-- Name: radar_mutate_item(text, jsonb, integer, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text DEFAULT 'manage'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r public.radar_items; patch jsonb;
BEGIN
 PERFORM public.feature_require_operation('tech_detail');
 IF _op='create' AND _source IN ('manage','modal') AND public.technology_explicit_quadrant(auth.uid(),_item->>'quadrant') THEN
   IF EXISTS(SELECT 1 FROM public.radar_items WHERE id=_item->>'id') THEN RAISE EXCEPTION 'already_exists'; END IF;
   -- Never overwrite a known identity's provenance after delete/re-add or restore.
   INSERT INTO public.technology_access_state(item_id,creator_id,owner_id,created_on)
   VALUES(_item->>'id',auth.uid(),auth.uid(),current_date) ON CONFLICT DO NOTHING;
 END IF;
 IF _op IN ('update','move') AND NOT public.can_edit_items(auth.uid()) THEN
   SELECT * INTO r FROM public.radar_items WHERE id=_item->>'id' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
   SELECT coalesce(jsonb_object_agg(key,value),'{}') INTO patch FROM jsonb_each(_item)
   WHERE key NOT IN ('id','status','history') AND value IS DISTINCT FROM r.data->key;
   RETURN public.technology_patch(r.id,patch,_expected_revision,_reason);
 END IF;
 RETURN public.technology_mutate_base(_op,_item,_expected_revision,_reason,_source);
END $$;


--
-- Name: radar_prepublish_check(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_prepublish_check() RETURNS TABLE(level text, code text, item_id text, message text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT 'error', 'missing_name', i.id, 'Item has no name'
    FROM radar_items i WHERE coalesce(btrim(i.data->>'name'),'') = ''
  UNION ALL
  SELECT 'error', 'invalid_ring', i.id, 'Ring "' || coalesce(i.data->>'ring','') || '" is not Adopt/Trial/Assess/Hold'
    FROM radar_items i WHERE coalesce(i.data->>'ring','') NOT IN ('adopt','trial','assess','hold')
  UNION ALL
  SELECT 'error', 'duplicate_name', min(i.id), 'Name used by ' || count(*) || ' items: ' || min(i.data->>'name')
    FROM radar_items i WHERE coalesce(btrim(i.data->>'name'),'') <> ''
    GROUP BY lower(btrim(i.data->>'name')) HAVING count(*) > 1
  UNION ALL
  SELECT 'error', 'public_leak', p.id, 'Public copy contains an internal ADR link'
    FROM radar_items_public p WHERE p.data ? 'adrUrl'
  UNION ALL
  SELECT 'warning', 'missing_description', i.id, 'No English or Arabic description'
    FROM radar_items i WHERE coalesce(btrim(i.data->>'description'),'') = '' AND coalesce(btrim(i.data->>'descriptionAr'),'') = ''
  UNION ALL
  SELECT 'warning', 'missing_rationale', i.id, 'Adopt/Hold item without a rationale'
    FROM radar_items i WHERE i.data->>'ring' IN ('adopt','hold')
      AND coalesce(btrim(i.data->>'rationale'),'') = '' AND coalesce(btrim(i.data->>'rationaleAr'),'') = ''
  UNION ALL
  SELECT 'warning', 'review_overdue', s.item_id, 'Review overdue since ' || s.next_review::date
    FROM technology_stewardship s WHERE s.next_review < now()
  UNION ALL
  SELECT 'warning', 'pending_request', r.id::text, 'Approved request not yet published'
    FROM technology_requests r WHERE r.status = 'approved' AND r.published_at IS NULL;
END $$;


--
-- Name: radar_publications_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_publications_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_TABLE_NAME = 'radar_publications' THEN
    IF OLD.status = 'published' THEN RAISE EXCEPTION 'published_edition_immutable' USING ERRCODE = '42501'; END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.radar_publications p WHERE p.id = OLD.publication_id AND p.status = 'published') THEN
    RAISE EXCEPTION 'published_edition_immutable' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;


--
-- Name: radar_publish(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_publish(_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _p public.radar_publications; _ed int;
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_publish'));
  SELECT * INTO _p FROM public.radar_publications WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF _p.status = 'published' THEN RETURN jsonb_build_object('id', _id, 'edition', _p.edition, 'replayed', true); END IF;
  SELECT coalesce(max(edition), 0) + 1 INTO _ed FROM public.radar_publications;
  UPDATE public.radar_publications SET status = 'published', edition = _ed, published_by = auth.uid(), published_at = now() WHERE id = _id;
  INSERT INTO public.radar_current_publication (id, publication_id, switched_by, reason) VALUES (1, _id, auth.uid(), 'publish')
    ON CONFLICT (id) DO UPDATE SET publication_id = EXCLUDED.publication_id, switched_by = EXCLUDED.switched_by, switched_at = now(), reason = 'publish';
  INSERT INTO public.admin_activity (user_id, action, target, details) VALUES (auth.uid(), 'edition_publish', _id::text, 'edition ' || _ed);
  RETURN jsonb_build_object('id', _id, 'edition', _ed, 'replayed', false);
END $$;


--
-- Name: radar_refresh_public(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_refresh_public() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare approved boolean; cur uuid; n integer;
begin
  select approved_only into approved from public.radar_publish_policy where id = 1;
  select publication_id into cur from public.radar_current_publication where id = 1;
  delete from public.radar_items_public where id is not null;
  if coalesce(approved, false) and cur is not null then
    insert into public.radar_items_public(id, data, sort, updated_at)
    select pi.item_id, public.sanitize_radar_item(pi.data), (row_number() over (order by pi.name))::int, now()
    from public.radar_publication_items pi where pi.publication_id = cur;
  else
    insert into public.radar_items_public(id, data, sort, updated_at)
    select i.id, public.sanitize_radar_item(i.data), i.sort, i.updated_at from public.radar_items i;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;


--
-- Name: radar_relations_public(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_relations_public() RETURNS TABLE(source text, target text, type text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  WITH edges AS (
    SELECT s.item_id AS source, r.value->>'target' AS target, r.value->>'type' AS type
    FROM public.technology_stewardship s
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(s.relations) = 'array' THEN s.relations ELSE '[]'::jsonb END) AS r(value)
    WHERE jsonb_typeof(r.value) = 'object'
    UNION
    SELECT s.item_id, d.target, 'depends_on'
    FROM public.technology_stewardship s
    CROSS JOIN LATERAL unnest(s.dependencies) AS d(target)
  )
  SELECT e.source, e.target, e.type
  FROM edges e
  WHERE public.feature_enabled('dependencies')
    AND e.type IN ('depends_on', 'replaces', 'integrates_with', 'alternative_to', 'part_of', 'built_on', 'conflicts_with')
    AND e.target IS NOT NULL
    AND e.source <> e.target
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.source)
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.target)
  ORDER BY e.source, e.target, e.type
  LIMIT 5000;
$$;


--
-- Name: radar_replace_all(text, jsonb, jsonb, jsonb, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_replace_all(_operation text, _items jsonb, _categories jsonb, _settings jsonb, _idempotency_key text, _simulate_failure boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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
END $$;


--
-- Name: radar_restore_snapshot(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_restore_snapshot(_snapshot_id uuid, _idempotency_key text, _simulate_failure boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _s public.radar_snapshots;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _s FROM public.radar_snapshots WHERE id = _snapshot_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'snapshot_not_found'; END IF;
  RETURN public.radar_replace_all('restore_snapshot', _s.items, _s.categories, _s.settings, _idempotency_key, _simulate_failure);
END $$;


--
-- Name: radar_scheduled_backup(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_scheduled_backup() RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _snap uuid;
BEGIN
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items, categories, settings)
  SELECT NULL, 'scheduled_backup', count(*), COALESCE(jsonb_agg(data ORDER BY sort, updated_at), '[]'::jsonb),
    (SELECT value FROM public.radar_config WHERE key = 'categories'),
    (SELECT value FROM public.radar_config WHERE key = 'settings')
  FROM public.radar_items RETURNING id INTO _snap;
  DELETE FROM public.radar_snapshots WHERE id IN (
    SELECT id FROM public.radar_snapshots WHERE operation = 'scheduled_backup'
    ORDER BY created_at DESC OFFSET 8);
  RETURN _snap;
END $$;


--
-- Name: radar_set_current_edition(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_set_current_edition(_id uuid, _reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _reason IS NULL OR char_length(btrim(_reason)) < 3 THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_publish'));
  IF NOT EXISTS (SELECT 1 FROM public.radar_publications WHERE id = _id AND status = 'published') THEN
    RAISE EXCEPTION 'not_published' USING ERRCODE = '22023'; END IF;
  UPDATE public.radar_current_publication SET publication_id = _id, switched_by = auth.uid(), switched_at = now(), reason = btrim(_reason) WHERE id = 1;
  INSERT INTO public.admin_activity (user_id, action, target, details) VALUES (auth.uid(), 'edition_rollback', _id::text, btrim(_reason));
END $$;


--
-- Name: radar_set_publish_policy(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_set_publish_policy(_approved_only boolean) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare n integer;
begin
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_publish'));
  IF _approved_only AND NOT EXISTS (
    SELECT 1 FROM public.radar_current_publication c JOIN public.radar_publications p ON p.id = c.publication_id
    WHERE c.id = 1 AND p.status = 'published') THEN
    RAISE EXCEPTION 'no_published_edition' USING ERRCODE = '22023';
  END IF;
  UPDATE public.radar_publish_policy SET approved_only = _approved_only, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  n := public.radar_refresh_public();
  INSERT INTO public.admin_activity (user_id, action, target, details)
  VALUES (auth.uid(), 'publish_policy', case when _approved_only then 'approved_only' else 'live' end, n::text || ' public items');
  RETURN n;
end $$;


--
-- Name: radar_sso_domain(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_sso_domain() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE WHEN coalesce((value->>'ssoEnabled')::boolean, false) THEN nullif(value->>'ssoDomain', '') END
  FROM public.radar_config WHERE key = 'settings';
$$;


--
-- Name: radar_sync_batch(jsonb, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_sync_batch(_items jsonb, _reason text, _ref text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  actor uuid; it jsonb; cur_rev int; conflicts jsonb := '[]'::jsonb; clean jsonb := '[]'::jsonb; res jsonb;
begin
  IF coalesce(length(trim(_reason)), 0) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  SELECT r.user_id INTO actor FROM public.user_roles r
   WHERE r.role::text = 'admin' AND public.can_edit_items(r.user_id)
   ORDER BY r.user_id LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'no_active_admin'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  PERFORM pg_advisory_xact_lock(hashtext('radar_import'));

  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'invalid_items'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    IF it ? 'revision' THEN
      SELECT revision INTO cur_rev FROM public.radar_items WHERE id = it->>'id';
      IF FOUND AND cur_rev IS DISTINCT FROM (it->>'revision')::int THEN
        conflicts := conflicts || jsonb_build_object('id', it->>'id', 'expected', (it->>'revision')::int, 'current', cur_rev);
      END IF;
    END IF;
    clean := clean || jsonb_build_array(it - 'revision');
  END LOOP;
  IF jsonb_array_length(conflicts) > 0 THEN
    RAISE EXCEPTION 'revision_conflict' USING DETAIL = jsonb_build_object('conflicts', conflicts)::text;
  END IF;

  res := public.radar_import_batch('merge', clean, left(_reason, 400));
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (actor, (SELECT email FROM auth.users WHERE id = actor), 'radar.git_sync', left(coalesce(_ref, ''), 200),
          left('source=Git CI/CD Pipeline; adds=' || (res->>'adds') || '; updates=' || (res->>'updates') || '; reason=' || _reason, 500),
          'server', 'success');
  RETURN res;
end $$;


--
-- Name: radar_sync_git(jsonb, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_sync_git(_items jsonb, _reason text, _ref text, _remove_missing boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  mode text; actor uuid; it jsonb; cur public.radar_items; direct jsonb := '[]'::jsonb;
  ids uuid[] := '{}'; rid uuid; res jsonb := '{}'::jsonb; conflicts jsonb := '[]'::jsonb; why text;
BEGIN
 PERFORM public.feature_require_operation('git_sync');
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


--
-- Name: radar_validate_item_fields(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_validate_item_fields(_data jsonb) RETURNS void
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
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
$_$;


--
-- Name: recovery_admin_eligible(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.recovery_admin_eligible(_uid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  WITH active AS (
    SELECT ur.user_id FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
    WHERE ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now())
  )
  SELECT EXISTS (SELECT 1 FROM active WHERE user_id = _uid)
      OR (EXISTS (SELECT 1 FROM public.admin_bootstrap b JOIN auth.users u ON u.id = b.user_id
                  WHERE b.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now()))
          AND NOT EXISTS (SELECT 1 FROM active))
$$;


--
-- Name: recovery_attempt_hit(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.recovery_attempt_hit(_client text, _scope text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _win timestamptz := to_timestamp(floor(extract(epoch FROM now()) / 900) * 900); _count integer; _ep text;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _scope NOT IN ('ip','email') THEN
    RETURN jsonb_build_object('allowed', false, 'count', 0);
  END IF;
  _ep := 'recovery:' || _scope;
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _ep, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > 5 THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _ep AND window_start = _win;
  END IF;
  RETURN jsonb_build_object('allowed', _count <= 5, 'count', _count, 'reset', extract(epoch FROM _win + interval '15 minutes')::bigint);
END $$;


--
-- Name: release_drift_facts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.release_drift_facts() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n bigint := 0; last_at bigint;
BEGIN
  -- The migration table lives in the drizzle schema, which local test databases do not have.
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
    EXECUTE 'SELECT count(*), max(created_at) FROM drizzle.__drizzle_migrations' INTO n, last_at;
  END IF;
  RETURN jsonb_build_object(
    'features', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', key, 'core', core, 'default_on', default_on,
                   'depends_on', to_jsonb(depends_on), 'depends_on_any', to_jsonb(depends_on_any)) ORDER BY key), '[]')
                 FROM public.feature_registry),
    'migrations', n,
    'last_migration_at', last_at);
END $$;


--
-- Name: reply_technology_request(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reply_technology_request(_id uuid, _message text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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
END $$;


--
-- Name: request_act(uuid, text, text, integer, uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_act(_id uuid, _action text, _reason text, _expected_revision integer DEFAULT NULL::integer, _assignee uuid DEFAULT NULL::uuid, _financial boolean DEFAULT NULL::boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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
END $$;


--
-- Name: request_assignment_cover(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_assignment_cover() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE b uuid;
BEGIN
  b := public.review_cover_for(NEW.reviewer_id);
  IF b IS NOT NULL THEN NEW.reviewer_id := b; END IF;
  RETURN NEW;
END $$;


--
-- Name: request_comment_access(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_comment_access(_request uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT auth.uid() IS NOT NULL
     AND public.feature_allowed('requests', auth.uid())
     AND public.feature_allowed('request_comments', auth.uid())
     AND EXISTS (
       SELECT 1 FROM public.technology_requests r
        WHERE r.id = _request
          AND (r.user_id = auth.uid()
               OR public.has_role(auth.uid(), 'admin'::public.app_role)
               OR public.can_edit_items(auth.uid())))
$$;


--
-- Name: request_comment_add(uuid, uuid, text, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_comment_add(_request uuid, _parent uuid, _body text, _mentions uuid[] DEFAULT '{}'::uuid[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  uid uuid := auth.uid();
  new_id uuid;
  body text := btrim(coalesce(_body, ''));
  allowed uuid[];
  key text;
  starter uuid;
BEGIN
  IF NOT public.request_comment_access(_request) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF length(body) < 1 OR length(body) > 4000 THEN
    RAISE EXCEPTION 'Comments are 1 to 4000 characters.' USING ERRCODE = '22023';
  END IF;
  IF _parent IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.request_comments c
     WHERE c.id = _parent AND c.request_id = _request AND c.parent_id IS NULL) THEN
    RAISE EXCEPTION 'Replies go to a comment on the same request.' USING ERRCODE = '22023';
  END IF;
  -- Only people who could be mentioned on this request, never the author, at most 10.
  SELECT coalesce(array_agg(DISTINCT m), '{}') INTO allowed
    FROM unnest(coalesce(_mentions, '{}')) m
   WHERE m <> uid
     AND m IN (SELECT p.user_id FROM public.request_comment_people(_request) p);
  allowed := allowed[1:10];
  INSERT INTO public.request_comments(request_id, parent_id, author_id, body, mentions)
  VALUES (_request, _parent, uid, body, allowed)
  RETURNING id INTO new_id;
  IF cardinality(allowed) > 0 THEN
    key := 'request-comment:' || new_id;
    PERFORM public.notify_users(allowed, key, 'request_stage', NULL,
      'You were mentioned in a comment on a request.', '');
    UPDATE public.notifications SET request_id = _request WHERE dedupe_key = key;
  END IF;
  -- A reply tells the thread starter, unless they wrote it, were just mentioned, or lost access.
  IF _parent IS NOT NULL THEN
    SELECT c.author_id INTO starter FROM public.request_comments c WHERE c.id = _parent;
    IF starter IS NOT NULL AND starter <> uid AND NOT (starter = ANY(allowed))
       AND public.feature_allowed('requests', starter)
       AND public.feature_allowed('request_comments', starter)
       AND (starter IN (SELECT p.user_id FROM public.request_comment_people(_request) p)
            OR public.can_edit_items(starter)) THEN
      key := 'request-comment-reply:' || new_id;
      PERFORM public.notify_users(ARRAY[starter], key, 'request_stage', NULL,
        'Someone replied to your comment on a request.', '');
      UPDATE public.notifications SET request_id = _request WHERE dedupe_key = key;
    END IF;
  END IF;
  RETURN new_id;
END $$;


--
-- Name: request_comment_people(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_comment_people(_request uuid) RETURNS TABLE(user_id uuid, display_name text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.request_comment_access(_request) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT u.id, split_part(u.email, '@', 1)
      FROM auth.users u
     WHERE u.id IN (SELECT r.user_id FROM public.technology_requests r WHERE r.id = _request)
        OR u.id IN (SELECT a FROM unnest(public.active_admin_ids()) a)
     ORDER BY 2
     LIMIT 50;
END $$;


--
-- Name: request_comment_resolve(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_comment_resolve(_comment uuid, _resolved boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE c public.request_comments;
BEGIN
  SELECT * INTO c FROM public.request_comments WHERE id = _comment;
  IF NOT FOUND OR c.parent_id IS NOT NULL OR NOT public.request_comment_access(c.request_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF c.author_id <> auth.uid() AND NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only the author or an admin can resolve a thread.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.request_comments
     SET resolved_at = CASE WHEN _resolved THEN now() END,
         resolved_by = CASE WHEN _resolved THEN auth.uid() END
   WHERE id = _comment;
END $$;


--
-- Name: request_decide(uuid, text, text, integer, jsonb, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_decide(_id uuid, _action text, _reason text, _expected_revision integer, _changes jsonb DEFAULT NULL::jsonb, _missing text[] DEFAULT NULL::text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  uid uuid := auth.uid();
  req public.technology_requests;
  np jsonb;
  allowed text[];
  k text;
  v jsonb;
  diff jsonb := '{}'::jsonb;
  clean text[] := '{}';
  m text;
  why text := trim(coalesce(_reason, ''));
  res jsonb;
  rev integer;
BEGIN
  PERFORM public.feature_require_operation('requests');
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'Only admins can decide requests'; END IF;
  IF _action IS NULL OR _action NOT IN ('approve_changes', 'needs_info') THEN
    RAISE EXCEPTION 'Invalid action';
  END IF;
  IF length(why) > 5000 THEN RAISE EXCEPTION 'Reason is too long'; END IF;
  SELECT * INTO req FROM public.technology_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF req.revision IS DISTINCT FROM _expected_revision THEN
    RAISE EXCEPTION 'This request was changed by another reviewer; reload and try again';
  END IF;

  IF _action = 'approve_changes' THEN
    IF req.status NOT IN ('pending', 'needs_info') OR req.stage = 'decided' THEN
      RAISE EXCEPTION 'Request is already decided';
    END IF;
    allowed := CASE req.kind
      WHEN 'add' THEN ARRAY['name', 'ring', 'quadrant', 'description']
      WHEN 'move' THEN ARRAY['ring']
      WHEN 'edit' THEN ARRAY['description', 'rationale', 'whenToUse', 'teamsUsing']
      ELSE ARRAY[]::text[] END;
    IF jsonb_typeof(_changes) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Describe at least one change';
    END IF;
    np := req.payload;
    FOR k, v IN SELECT * FROM jsonb_each(_changes) LOOP
      IF NOT (k = ANY (allowed)) OR jsonb_typeof(v) <> 'string'
         OR length(trim(v #>> '{}')) NOT BETWEEN 1 AND 5000 THEN
        RAISE EXCEPTION 'This change is not allowed for this request type';
      END IF;
      v := to_jsonb(trim(v #>> '{}'));
      IF req.kind = 'edit' THEN
        IF (np -> 'changes' ->> k) IS DISTINCT FROM (v #>> '{}') THEN
          diff := diff || jsonb_build_object(k, jsonb_build_object('from', np -> 'changes' -> k, 'to', v));
          np := jsonb_set(np, ARRAY['changes', k], v, true);
        END IF;
      ELSIF (np ->> k) IS DISTINCT FROM (v #>> '{}') THEN
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', np -> k, 'to', v));
        np := np || jsonb_build_object(k, v);
      END IF;
    END LOOP;
    IF diff = '{}'::jsonb THEN RAISE EXCEPTION 'Describe at least one change'; END IF;
    np := public.request_payload_check(req.kind, req.item_id, np);

    UPDATE public.technology_requests
       SET payload = np, updated_at = now(),
           conversation = conversation || jsonb_build_array(jsonb_build_object(
             'author', 'admin', 'userId', uid, 'action', 'changed_by_reviewer',
             'message', 'Reviewer adjusted the request before approval',
             'changes', diff, 'date', now()))
     WHERE id = req.id
     RETURNING revision INTO rev;
    INSERT INTO public.request_decisions(request_id, round, stage, action, actor_id, reason, details)
      VALUES (req.id, req.round, req.stage, 'edit', uid, 'Reviewer adjusted the request',
              jsonb_build_object('changes', diff));
    res := public.request_act(req.id, 'approve',
      coalesce(nullif(why, ''), 'Approved with changes'), rev, NULL, NULL);

  ELSE -- needs_info
    FOREACH m IN ARRAY coalesce(_missing, '{}') LOOP
      m := trim(m);
      IF length(m) BETWEEN 1 AND 150 AND NOT (m = ANY (clean)) THEN clean := clean || m; END IF;
    END LOOP;
    IF array_length(clean, 1) > 15 THEN RAISE EXCEPTION 'Too many missing items'; END IF;
    IF why = '' AND coalesce(array_length(clean, 1), 0) = 0 THEN
      RAISE EXCEPTION 'Say what information is missing';
    END IF;
    res := public.request_act(req.id, 'needs_info',
      coalesce(nullif(why, ''), 'Please add the missing information'), req.revision, NULL, NULL);
    IF coalesce(array_length(clean, 1), 0) > 0 THEN
      UPDATE public.technology_requests
         SET conversation = jsonb_set(conversation,
               ARRAY[(jsonb_array_length(conversation) - 1)::text, 'missing'], to_jsonb(clean), true)
       WHERE id = req.id;
    END IF;
  END IF;

  SELECT * INTO req FROM public.technology_requests WHERE id = _id;
  RETURN jsonb_build_object('id', req.id, 'status', req.status, 'stage', req.stage,
    'revision', req.revision, 'item_id', req.item_id);
END
$$;


--
-- Name: request_decisions_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_decisions_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN RAISE EXCEPTION 'Decision records are immutable'; END $$;


--
-- Name: request_escalate_overdue(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_escalate_overdue() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid(); r record; who uuid[]; k text; n int := 0;
BEGIN
  IF NOT ((uid IS NULL AND (auth.role() = 'service_role' OR session_user = 'postgres')) OR public.is_active_admin(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  FOR r IN SELECT * FROM public.technology_requests
           WHERE status = 'pending' AND stage_due_at IS NOT NULL AND stage_due_at < now() LOOP
    SELECT array_agg(DISTINCT coalesce(public.review_cover_for(a.reviewer_id), a.reviewer_id)) INTO who
      FROM public.request_assignments a WHERE a.request_id = r.id AND a.stage = r.stage;
    IF who IS NULL OR cardinality(who) = 0 THEN who := public.active_admin_ids(); END IF;
    k := 'request-overdue:' || r.id || ':' || to_char(r.stage_due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD');
    IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = k) THEN
      PERFORM public.notify_users(who, k, 'request_stage', r.item_id,
        'Overdue request needs a decision: ' || left(coalesce(r.payload->>'name', ''), 120), '');
      UPDATE public.notifications SET request_id = r.id WHERE dedupe_key = k AND request_id IS NULL;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;


--
-- Name: request_notify_mentions(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_notify_mentions() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE i int; e jsonb; who uuid[]; eligible uuid[]; author uuid;
BEGIN
  IF jsonb_array_length(coalesce(NEW.conversation,'[]')) <= jsonb_array_length(coalesce(OLD.conversation,'[]')) THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT x) INTO eligible FROM (
    SELECT NEW.user_id x
    UNION SELECT a.reviewer_id FROM request_assignments a WHERE a.request_id = NEW.id
    UNION SELECT unnest(public.active_admin_ids())
  ) s;
  FOR i IN jsonb_array_length(coalesce(OLD.conversation,'[]')) .. jsonb_array_length(NEW.conversation) - 1 LOOP
    e := NEW.conversation -> i;
    author := nullif(e->>'userId','')::uuid;
    who := public.mentioned_users(coalesce(e->>'message','') || ' ' || coalesce(e->>'reason',''), eligible);
    who := array_remove(who, author);
    IF cardinality(who) > 0 THEN
      PERFORM public.notify_users(who, 'request-mention:'||NEW.id||':'||i, 'request_stage', NEW.item_id,
        'You were mentioned on the request: '||left(coalesce(NEW.payload->>'name',''),120), '');
      UPDATE public.notifications SET request_id = NEW.id
       WHERE dedupe_key = 'request-mention:'||NEW.id||':'||i AND request_id IS NULL;
    END IF;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW; -- notifications never block a request change
END $$;


--
-- Name: request_owner_eligible(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_owner_eligible(_uid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT _uid IS NOT NULL AND public.r11_may_inspect(_uid)
     AND public.is_not_suspended(_uid)
     AND EXISTS (SELECT 1 FROM public.user_roles r
                 WHERE r.user_id = _uid AND public.session_policy_ok(_uid, r.role))
$$;


--
-- Name: request_payload_check(text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_payload_check(_kind text, _item_id text, _payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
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


--
-- Name: request_reply_authors(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_reply_authors(_request_id uuid) RETURNS TABLE(user_id uuid, display_name text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
BEGIN
 PERFORM public.feature_require_operation('requests');
  IF NOT public.can_access_request(auth.uid(), _request_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT u.id,
         COALESCE(NULLIF(u.raw_user_meta_data->>'full_name',''),
                  NULLIF(u.raw_user_meta_data->>'name',''),
                  NULLIF(u.raw_user_meta_data->>'display_name',''),
                  split_part(u.email::text,'@',1))::text
  FROM auth.users u
  WHERE u.id IN (
    SELECT DISTINCT (c->>'userId')::uuid
    FROM public.technology_requests t, jsonb_array_elements(t.conversation) c
    WHERE t.id = _request_id AND c->>'author' = 'admin'
      AND c->>'userId' ~* '^[0-9a-f-]{36}$'
  );
END $_$;


--
-- Name: request_review_mark(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_review_mark() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE req public.technology_requests; before_stage text; n integer;
BEGIN
 IF NEW.action <> 'comment' OR NEW.actor_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id = NEW.request_id;
 IF NOT FOUND OR req.status NOT IN ('pending','needs_info') THEN RETURN NEW; END IF;
 IF NOT (public.is_active_admin(NEW.actor_id) OR (public.can_edit_items(NEW.actor_id) AND NEW.actor_id <> req.user_id)) THEN RETURN NEW; END IF;
 before_stage := public.request_track_stage(req);
 INSERT INTO public.request_review_marks(request_id, round) VALUES (req.id, req.round) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n = 1 AND before_stage = 'submitted' AND public.request_track_stage(req) = 'in_review' THEN
  PERFORM public.request_track_announce(req, 'in_review');
 END IF;
 RETURN NEW;
END $$;


--
-- Name: request_review_started(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_review_started(_ids uuid[]) RETURNS TABLE(request_id uuid, round integer, started_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT m.request_id, m.round, m.started_at FROM public.request_review_marks m
 JOIN public.technology_requests r ON r.id = m.request_id AND r.round = m.round
 WHERE auth.uid() IS NOT NULL AND m.request_id = ANY(coalesce(_ids,'{}')) AND cardinality(coalesce(_ids,'{}')) <= 500
  AND public.can_access_request(auth.uid(), m.request_id)
$$;


--
-- Name: request_sla_get(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_sla_get() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.request_tracking_settings;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RETURN NULL; END IF;
 SELECT * INTO s FROM public.request_tracking_settings WHERE id;
 RETURN jsonb_build_object('submitted',s.sla_submitted,'inReview',s.sla_in_review,'committee',s.sla_committee,'dueSoon',s.due_soon_days,
  'holidays', coalesce((SELECT jsonb_agg(jsonb_build_object('day',to_char(h.day,'YYYY-MM-DD'),'name',h.name) ORDER BY h.day)
                        FROM public.public_holidays h), '[]'::jsonb));
END $$;


--
-- Name: request_sla_save(integer, integer, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_sla_save(_submitted integer, _in_review integer, _committee integer, _due_soon integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE before_v text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _submitted IS NULL OR _submitted NOT BETWEEN 1 AND 60 OR _in_review IS NULL OR _in_review NOT BETWEEN 1 AND 60
    OR _committee IS NULL OR _committee NOT BETWEEN 1 AND 90 OR _due_soon IS NULL OR _due_soon NOT BETWEEN 0 AND 10 THEN
  RAISE EXCEPTION 'invalid_targets';
 END IF;
 SELECT sla_submitted||'/'||sla_in_review||'/'||sla_committee||'/'||due_soon_days INTO before_v FROM public.request_tracking_settings WHERE id;
 UPDATE public.request_tracking_settings SET sla_submitted=_submitted, sla_in_review=_in_review, sla_committee=_committee,
  due_soon_days=_due_soon, updated_at=now(), updated_by=auth.uid() WHERE id;
 PERFORM public.audit_record(auth.uid(),'request_sla.save','request_tracking_settings','success',
  'before '||coalesce(before_v,'?')||' after '||_submitted||'/'||_in_review||'/'||_committee||'/'||_due_soon);
 RETURN public.request_sla_get();
END $$;


--
-- Name: request_stage_entered_at(public.technology_requests); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_stage_entered_at(_r public.technology_requests) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  WITH c AS (
    SELECT e, n, (e->>'date')::timestamptz AS d
    FROM jsonb_array_elements(coalesce(_r.conversation, '[]'::jsonb)) WITH ORDINALITY x(e, n)
    WHERE coalesce(e->>'date', '') <> ''
  ), last_info AS (
    SELECT d FROM c WHERE e->>'action' = 'needs_info' ORDER BY n DESC LIMIT 1
  ), mark AS (
    SELECT min(m.started_at) AS d FROM public.request_review_marks m WHERE m.request_id = _r.id AND m.round = _r.round
  )
  SELECT CASE public.request_track_stage(_r)
    WHEN 'submitted' THEN _r.created_at
    WHEN 'in_review' THEN coalesce(
      (SELECT coalesce((SELECT min(c.d) FROM c WHERE c.e->>'author' = 'requester' AND c.d > li.d
                          AND coalesce(c.e->>'action', '') <> 'withdrawn'), li.d) FROM last_info li),
      least((SELECT d FROM mark), (SELECT min(d) FROM c WHERE e->>'author' = 'admin')),
      _r.created_at)
    WHEN 'committee' THEN coalesce(
      (SELECT d FROM c WHERE coalesce(e->>'message', '') LIKE 'Sent to committee%' ORDER BY n LIMIT 1),
      greatest((SELECT d FROM mark), (SELECT min(d) FROM c WHERE e->>'author' = 'admin')),
      _r.updated_at)
  END
$$;


--
-- Name: request_track_announce(public.technology_requests, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_track_announce(_r public.technology_requests, _stage text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE nm text := left(coalesce(nullif(btrim(_r.payload->>'name'),''),'request'),120); occ integer; key text; en text; ar text;
BEGIN
 IF _stage = 'withdrawn' THEN RETURN; END IF;
 occ := (SELECT count(*) FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) e WHERE e->>'action'='needs_info');
 key := 'request-track:'||_r.id::text||':'||_r.round||':'||_stage||':'||occ;
 en := CASE _stage
  WHEN 'submitted' THEN 'Request received: “'||nm||'”'
  WHEN 'in_review' THEN 'Your request “'||nm||'” is in review'
  WHEN 'committee' THEN 'Your request “'||nm||'” was sent to the committee'
  WHEN 'changes_requested' THEN 'Changes requested on your request “'||nm||'”'
  WHEN 'approved' THEN 'Your request “'||nm||'” was approved'
  WHEN 'rejected' THEN 'Your request “'||nm||'” was rejected'
  ELSE 'Your request “'||nm||'” was applied to the radar' END;
 ar := CASE _stage
  WHEN 'submitted' THEN 'تم استلام طلبك: “'||nm||'”'
  WHEN 'in_review' THEN 'طلبك “'||nm||'” قيد المراجعة'
  WHEN 'committee' THEN 'أُحيل طلبك “'||nm||'” إلى اللجنة'
  WHEN 'changes_requested' THEN 'طُلبت تعديلات على طلبك “'||nm||'”'
  WHEN 'approved' THEN 'تمت الموافقة على طلبك “'||nm||'”'
  WHEN 'rejected' THEN 'رُفض طلبك “'||nm||'”'
  ELSE 'طُبّق طلبك “'||nm||'” على الرادار' END;
 IF NOT (coalesce(_r.conversation->-1->>'source','') = 'committee' AND _stage IN ('approved','rejected','changes_requested')) THEN
  PERFORM public.notify_request_owner(_r, key, en, ar);
 END IF;
 PERFORM public.request_update_email_enqueue(_r, _stage||':'||_r.round||':'||occ, en);
END $$;


--
-- Name: request_track_notify(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_track_notify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE new_stage text := public.request_track_stage(NEW);
BEGIN
 IF TG_OP = 'UPDATE' AND public.request_track_stage(OLD) = new_stage THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' AND new_stage = 'in_review' AND auth.uid() IS NOT DISTINCT FROM NEW.user_id THEN RETURN NEW; END IF;
 PERFORM public.request_track_announce(NEW, new_stage);
 RETURN NEW;
END $$;


--
-- Name: request_track_stage(public.technology_requests); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_track_stage(_r public.technology_requests) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT CASE
  WHEN _r.status='withdrawn' THEN 'withdrawn'
  WHEN _r.status='approved' AND _r.published_at IS NOT NULL THEN 'applied'
  WHEN _r.status='approved' THEN 'approved'
  WHEN _r.status='rejected' THEN 'rejected'
  WHEN _r.status='needs_info' THEN 'changes_requested'
  WHEN _r.committee_outcome IN ('pending','deferred') THEN 'committee'
  WHEN coalesce((SELECT e->>'message' FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) WITH ORDINALITY x(e,n)
        WHERE e->>'author'='admin' OR coalesce(e->>'message','') LIKE 'Sent to committee%' ORDER BY n DESC LIMIT 1),'') LIKE 'Sent to committee%' THEN 'committee'
  WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) e WHERE e->>'author'='admin')
    OR EXISTS (SELECT 1 FROM public.request_review_marks m WHERE m.request_id=_r.id AND m.round=_r.round) THEN 'in_review'
  ELSE 'submitted' END
$$;


--
-- Name: request_update(uuid, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_update(_id uuid, _payload jsonb, _expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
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


--
-- Name: request_update_email_claim(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_update_email_claim(_limit integer DEFAULT 25) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.feature_enabled('request_update_email') THEN RETURN '[]'::jsonb; END IF;
 IF NOT coalesce((SELECT email_delivery_released FROM public.request_tracking_settings WHERE id),false) THEN RETURN '[]'::jsonb; END IF;
 WITH picked AS (
  SELECT s.request_id, s.stage_key, s.user_id FROM public.request_update_email_sends s
  JOIN auth.users u ON u.id = s.user_id
  JOIN public.notification_preferences p ON p.user_id = s.user_id
  WHERE s.code IS NULL AND (s.claimed_at IS NULL OR s.claimed_at < now() - interval '15 minutes')
   AND p.request_email AND NOT coalesce(p.unsubscribed_all,false)
   AND (u.banned_until IS NULL OR u.banned_until <= now()) AND u.email IS NOT NULL
  ORDER BY s.created_at LIMIT greatest(1, least(coalesce(_limit,25),100))
  FOR UPDATE OF s SKIP LOCKED
 ), claimed AS (
  UPDATE public.request_update_email_sends s SET claimed_at = now()
  FROM picked WHERE s.request_id=picked.request_id AND s.stage_key=picked.stage_key AND s.user_id=picked.user_id
  RETURNING s.*
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('requestId',c.request_id,'stageKey',c.stage_key,'userId',c.user_id,
   'email',u.email,'title',c.title)), '[]'::jsonb) INTO result
 FROM claimed c JOIN auth.users u ON u.id=c.user_id;
 RETURN result;
END $$;


--
-- Name: request_update_email_enqueue(public.technology_requests, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_update_email_enqueue(_r public.technology_requests, _stage_key text, _title text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.feature_enabled('request_update_email') THEN RETURN; END IF;
 IF NOT coalesce((SELECT email_delivery_released FROM public.request_tracking_settings WHERE id),false) THEN RETURN; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.notification_preferences p WHERE p.user_id=_r.user_id AND p.request_email AND NOT coalesce(p.unsubscribed_all,false)) THEN RETURN; END IF;
 INSERT INTO public.request_update_email_sends(request_id,stage_key,user_id,title)
 VALUES (_r.id, _stage_key, _r.user_id, left(_title,300)) ON CONFLICT DO NOTHING;
END $$;


--
-- Name: request_withdraw(uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_withdraw(_id uuid, _reason text, _expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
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


--
-- Name: retention_prune(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.retention_prune(_dry_run boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  r jsonb := '{}'::jsonb;
  n bigint;
BEGIN
  -- Visitor activity: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_events WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM radar_events WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_activity', n);

  -- Temporary visitor fingerprints: 30 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_event_visitors WHERE day < current_date - 30;
  ELSE DELETE FROM radar_event_visitors WHERE day < current_date - 30; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_fingerprints', n);

  -- Rate-limit records: 7 days
  -- Windows that recorded a blocked request (limited_count > 0) are security evidence and are kept.
  IF _dry_run THEN
    SELECT (SELECT count(*) FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0)
         + (SELECT count(*) FROM radar_event_limits WHERE window_start < now() - interval '7 days') INTO n;
  ELSE
    DELETE FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0; GET DIAGNOSTICS n = ROW_COUNT;
    WITH d AS (DELETE FROM radar_event_limits WHERE window_start < now() - interval '7 days' RETURNING 1)
      SELECT n + count(*) INTO n FROM d;
  END IF;
  r := r || jsonb_build_object('rate_limits', n);

  -- User notifications: 180 days (before the outbox, which they reference)
  IF _dry_run THEN SELECT count(*) INTO n FROM notifications WHERE created_at < now() - interval '180 days';
  ELSE DELETE FROM notifications WHERE created_at < now() - interval '180 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('user_notifications', n);

  -- Notification queue: processed more than 90 days ago and no longer referenced
  IF _dry_run THEN
    SELECT count(*) INTO n FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
  ELSE
    -- Same predicate as the dry run, so the preview counts exactly what this deletes.
    DELETE FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('notification_queue', n);

  -- AI usage: 12 months
  IF _dry_run THEN SELECT count(*) INTO n FROM ai_usage WHERE started_at < now() - interval '12 months';
  ELSE DELETE FROM ai_usage WHERE started_at < now() - interval '12 months'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('ai_usage', n);

  -- Assistant question logs: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM assistant_logs WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM assistant_logs WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('assistant_logs', n);

  -- Technology page feedback: 12 months
  IF _dry_run THEN SELECT count(*) INTO n FROM tech_feedback WHERE created_at < now() - interval '12 months';
  ELSE DELETE FROM tech_feedback WHERE created_at < now() - interval '12 months'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('tech_feedback', n);

  -- Zero-result searches: 90 days (same period as visitor activity)
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_search_misses WHERE day < current_date - 90;
  ELSE DELETE FROM radar_search_misses WHERE day < current_date - 90; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('unmet_searches', n);

  -- Radar backups: keep the newest 20
  IF _dry_run THEN
    SELECT count(*) INTO n FROM (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20) s;
  ELSE
    DELETE FROM radar_snapshots WHERE id IN (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20);
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('radar_backups', n);

  RETURN r || jsonb_build_object('dry_run', _dry_run);
END $$;


--
-- Name: review_complete(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_complete(_item text, _note text) RETURNS date
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r text; crit text; days integer; old_d date; nxt date;
BEGIN
 PERFORM public.feature_require_operation('reviews');
 SELECT data->>'ring' INTO r FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF r IS NULL THEN RAISE EXCEPTION 'unknown technology'; END IF;
 IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 INSERT INTO public.technology_stewardship(item_id,updated_by) VALUES(_item,auth.uid()) ON CONFLICT DO NOTHING;
 SELECT criticality,next_review INTO crit,old_d FROM public.technology_stewardship WHERE item_id=_item FOR UPDATE;
 SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring=r AND criticality=crit;
 IF days IS NULL THEN SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring=r AND criticality='normal'; END IF;
 days:=coalesce(days,CASE WHEN r='assess' THEN 90 ELSE 180 END);
 IF crit='critical' THEN days:=least(days,90); END IF;
 nxt:=least(current_date+days,(current_date+interval '6 months')::date);
 INSERT INTO public.technology_review_receipts(item_id,actor,completed_on,transaction_id) VALUES(_item,auth.uid(),current_date,txid_current());
 UPDATE public.technology_stewardship SET last_reviewed=current_date,next_review=nxt,revision=revision+1,updated_at=now(),updated_by=auth.uid() WHERE item_id=_item;
 INSERT INTO public.review_events(item_id,kind,old_date,new_date,reason,actor) VALUES(_item,'reviewed',old_d,nxt,coalesce(_note,''),auth.uid());
 RETURN nxt;
END $$;


--
-- Name: review_cover_for(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_cover_for(_uid uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT c.backup_id FROM public.request_review_cover c
      WHERE public.feature_enabled('review_cover') AND c.admin_id = _uid
        AND current_date BETWEEN c.starts_on AND c.ends_on
        AND public.is_active_admin(c.backup_id) $$;


--
-- Name: review_cover_set(uuid, date, date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_cover_set(_backup uuid, _starts date, _ends date, _note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _backup IS NULL THEN
    DELETE FROM public.request_review_cover WHERE admin_id = uid;
    INSERT INTO public.admin_activity(user_id, email, action, target, details)
    VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'requests.review_cover_cleared', uid::text, NULL);
    RETURN;
  END IF;
  IF NOT public.feature_enabled('review_cover') THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
  IF NOT public.is_active_admin(_backup) OR _backup = uid THEN RAISE EXCEPTION 'backup_must_be_another_admin'; END IF;
  IF _ends < _starts OR _ends > _starts + 120 OR _ends < current_date THEN RAISE EXCEPTION 'invalid_dates'; END IF;
  INSERT INTO public.request_review_cover(admin_id, backup_id, starts_on, ends_on, note)
  VALUES (uid, _backup, _starts, _ends, left(coalesce(_note,''),300))
  ON CONFLICT (admin_id) DO UPDATE SET backup_id=EXCLUDED.backup_id, starts_on=EXCLUDED.starts_on,
    ends_on=EXCLUDED.ends_on, note=EXCLUDED.note, updated_at=now();
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'requests.review_cover_set', _backup::text,
          _starts::text || ' → ' || _ends::text);
  IF current_date BETWEEN _starts AND _ends THEN
    UPDATE public.request_assignments a SET reviewer_id = _backup
     FROM public.technology_requests r
     WHERE a.request_id = r.id AND a.reviewer_id = uid AND r.status IN ('pending','needs_info');
  END IF;
END $$;


--
-- Name: review_cycle_set(text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM public.feature_require_operation('reviews');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.review_cycle_policy(ring, criticality, cycle_days, updated_by)
  VALUES (_ring, _criticality, _days, auth.uid())
  ON CONFLICT (ring, criticality) DO UPDATE SET cycle_days = excluded.cycle_days, updated_at = now(), updated_by = auth.uid();
END $$;


--
-- Name: review_date_from_assessment(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_date_from_assessment() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 -- An unscheduled new assessment has no date to propose; an explicit update can clear it.
 IF TG_OP='INSERT' AND NEW.next_review_date IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.next_review_date IS NOT DISTINCT FROM OLD.next_review_date THEN RETURN NEW; END IF;
 UPDATE public.radar_items SET data=CASE WHEN NEW.next_review_date IS NULL THEN data-'nextReviewDate'
   ELSE jsonb_set(data,'{nextReviewDate}',to_jsonb(NEW.next_review_date::text)) END,updated_at=now()
 WHERE id=NEW.item_id AND nullif(data->>'nextReviewDate','') IS DISTINCT FROM NEW.next_review_date::text;
 RETURN NEW;
END $$;


--
-- Name: review_date_from_item(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_date_from_item() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE due date:=nullif(NEW.data->>'nextReviewDate','')::date;
BEGIN
 IF TG_OP='UPDATE' AND NEW.data->>'nextReviewDate' IS NOT DISTINCT FROM OLD.data->>'nextReviewDate' THEN RETURN NEW; END IF;
 INSERT INTO public.technology_stewardship(item_id,next_review) VALUES(NEW.id,due)
 ON CONFLICT(item_id) DO UPDATE SET next_review=excluded.next_review,revision=technology_stewardship.revision+1,updated_at=now()
 WHERE technology_stewardship.next_review IS DISTINCT FROM excluded.next_review;
 RETURN NEW;
END $$;


--
-- Name: review_date_from_stewardship(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_date_from_stewardship() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE stored text;
BEGIN
 SELECT nullif(data->>'nextReviewDate','') INTO stored FROM public.radar_items WHERE id=NEW.item_id FOR UPDATE;
 -- A metadata-only first save must not erase the already scheduled technology review.
 IF TG_WHEN='BEFORE' THEN
   IF TG_OP='INSERT' AND NEW.next_review IS NULL THEN NEW.next_review:=stored::date; END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND NEW.next_review IS NOT DISTINCT FROM OLD.next_review THEN RETURN NEW; END IF;
 IF stored IS DISTINCT FROM NEW.next_review::text THEN
   UPDATE public.radar_items SET data=CASE WHEN NEW.next_review IS NULL THEN data-'nextReviewDate'
     ELSE jsonb_set(data,'{nextReviewDate}',to_jsonb(NEW.next_review::text)) END,updated_at=now()
   WHERE id=NEW.item_id;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: review_events_append_only(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_events_append_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN RAISE EXCEPTION 'review_events is append-only'; END $$;


--
-- Name: review_extend(text, date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_extend(_item text, _new date, _reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE old_d date;
BEGIN
 PERFORM public.feature_require_operation('reviews');
  IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(_reason,''))) < 5 THEN RAISE EXCEPTION 'a documented reason is required'; END IF;
  IF _new IS NULL OR _new <= current_date THEN RAISE EXCEPTION 'new date must be in the future'; END IF;
  SELECT next_review INTO old_d FROM public.technology_stewardship WHERE item_id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'set an owner and review date first'; END IF;
  UPDATE public.technology_stewardship SET next_review = _new, revision = revision + 1, updated_at = now(), updated_by = auth.uid() WHERE item_id = _item;
  INSERT INTO public.review_events(item_id, kind, old_date, new_date, reason, actor) VALUES (_item, 'extend', old_d, _new, _reason, auth.uid());
END $$;


--
-- Name: review_notify_overdue(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_notify_overdue() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s record; oid bigint; n integer := 0; nm text; nm_ar text; k text;
BEGIN
 PERFORM public.feature_require_operation('reviews');
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  FOR s IN SELECT t.* FROM public.technology_stewardship t WHERE t.next_review < current_date AND t.owner_user_id IS NOT NULL LOOP
    SELECT coalesce(data->>'name', s.item_id), coalesce(nullif(data->>'nameAr',''), data->>'name', s.item_id) INTO nm, nm_ar FROM public.radar_items_public WHERE id = s.item_id;
    k := 'review:' || s.item_id || ':' || s.next_review::text;
    INSERT INTO public.notification_outbox(event_key, kind, item_id, payload, processed_at) VALUES (k, 'review', s.item_id, '{}'::jsonb, now())
      ON CONFLICT (event_key) DO NOTHING RETURNING id INTO oid;
    IF oid IS NULL THEN SELECT id INTO oid FROM public.notification_outbox WHERE event_key = k; END IF;
    INSERT INTO public.notifications(user_id, outbox_id, dedupe_key, kind, item_id, title_en, title_ar)
    VALUES (s.owner_user_id, oid, k, 'review', s.item_id, 'Review overdue: ' || coalesce(nm, s.item_id), 'مراجعة متأخرة: ' || coalesce(nm_ar, s.item_id))
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    IF FOUND THEN n := n + 1;
      INSERT INTO public.review_events(item_id, kind, new_date, actor) VALUES (s.item_id, 'notified', s.next_review, auth.uid());
    END IF;
  END LOOP;
  RETURN n;
END $$;


--
-- Name: review_technology_request(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_technology_request(_id uuid, _decision text, _note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE rev integer;
BEGIN
 IF _decision='approved' THEN RAISE EXCEPTION 'Approval now goes through the governance committee'; END IF;
 IF _decision NOT IN ('rejected','needs_info') OR _decision IS NULL THEN RAISE EXCEPTION 'Invalid decision'; END IF;
 SELECT revision INTO rev FROM public.technology_requests WHERE id=_id;
 PERFORM public.request_act(_id, CASE WHEN _decision='rejected' THEN 'reject' ELSE 'needs_info' END, _note, rev);
END $$;


--
-- Name: revoke_user_sessions(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.revoke_user_sessions(_user_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare n integer;
begin
  delete from auth.sessions where user_id = _user_id;
  get diagnostics n = row_count;
  return n;
end $$;


--
-- Name: ring_rank(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ring_rank(_ring text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT array_position(ARRAY['adopt','trial','assess','hold'], _ring) $$;


--
-- Name: sanitize_radar_item(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sanitize_radar_item(_data jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', case when jsonb_typeof(_data->'id') = 'string' then _data->'id' end,
    'name', case when jsonb_typeof(_data->'name') = 'string' then _data->'name' end,
    'nameAr', case when jsonb_typeof(_data->'nameAr') = 'string' then _data->'nameAr' end,
    'quadrant', case when jsonb_typeof(_data->'quadrant') = 'string' then _data->'quadrant' end,
    'ring', case when _data->>'ring' in ('adopt','trial','assess','hold') then _data->'ring' end,
    'status', case when _data->>'status' in ('new','moved-in','moved-out','no-change') then _data->'status' end,
    'badge', case when jsonb_typeof(_data->'badge') = 'string' then _data->'badge' end,
    'badgeAr', case when jsonb_typeof(_data->'badgeAr') = 'string' then _data->'badgeAr' end,
    'description', case when jsonb_typeof(_data->'description') = 'string' then _data->'description' end,
    'descriptionAr', case when jsonb_typeof(_data->'descriptionAr') = 'string' then _data->'descriptionAr' end,
    'rationale', case when jsonb_typeof(_data->'rationale') = 'string' then _data->'rationale' end,
    'rationaleAr', case when jsonb_typeof(_data->'rationaleAr') = 'string' then _data->'rationaleAr' end,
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


--
-- Name: saved_views_audit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.saved_views_audit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF (TG_OP = 'DELETE' AND OLD.shared) OR (TG_OP <> 'DELETE' AND (NEW.shared OR (TG_OP = 'UPDATE' AND OLD.shared))) THEN
    INSERT INTO public.admin_activity(user_id, action, target, details, source, outcome, trusted)
    VALUES (auth.uid(), 'shared_view.' || lower(TG_OP), COALESCE(NEW.name, OLD.name), COALESCE(NEW.team, OLD.team), 'database', 'success', true);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;


--
-- Name: saved_views_touch(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.saved_views_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN NEW.updated_at := now(); NEW.owner_id := OLD.owner_id; RETURN NEW; END $$;


--
-- Name: search_query_normalize(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.search_query_normalize(_q text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT nullif(btrim(left(btrim(regexp_replace(translate(regexp_replace(lower(coalesce(_q,'')),
 '[\u064B-\u065F\u0670\u0640]','','g'),'أإآٱىةؤئ','اااايهوي'),'\s+',' ','g')),120)),'')
$$;


--
-- Name: search_query_storable(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.search_query_storable(_q text) RETURNS boolean
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT _q IS NOT NULL AND length(_q) BETWEEN 2 AND 120 AND _q !~ '@' AND _q !~ '[0-9٠-٩]{6,}'
$$;


--
-- Name: security_access(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_access() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('security_audit', auth.uid())
    AND public.security_is_viewer(auth.uid())
$$;


--
-- Name: security_compliance_overview(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_compliance_overview() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object(
    'admins', (SELECT count(*) FROM user_roles WHERE role='admin'),
    'admins_active', (SELECT count(*) FROM user_roles WHERE role='admin' AND public.is_not_suspended(user_id)),
    'admins_without_mfa', (SELECT count(*) FROM user_roles ur WHERE ur.role='admin' AND NOT EXISTS
        (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = ur.user_id AND f.status = 'verified')),
    'editors', (SELECT count(*) FROM user_roles WHERE role='editor'),
    'viewers', (SELECT count(*) FROM user_roles WHERE role='viewer'),
    'suspended', (SELECT count(*) FROM auth.users WHERE banned_until > now()),
    'tables_without_rls', (SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]') FROM pg_class c
        WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND NOT c.relrowsecurity),
    'anon_writable_tables', (SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]') FROM pg_class c
        WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
          AND (has_table_privilege('anon', c.oid, 'INSERT') OR has_table_privilege('anon', c.oid, 'UPDATE')
               OR has_table_privilege('anon', c.oid, 'DELETE'))),
    'anon_executable_definer_functions', (SELECT count(*) FROM pg_proc p
        WHERE p.pronamespace='public'::regnamespace AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')),
    'approved_only', (SELECT coalesce(bool_or(approved_only), false) FROM radar_publish_policy),
    'public_adr_leaks', (SELECT count(*) FROM radar_items_public WHERE data ? 'adrUrl'),
    'unreviewed_sensitive_changes', (SELECT count(*) FROM public.admin_change_queue('pending', 200)),
    'untrusted_admin_events_7d', (SELECT count(*) FROM admin_activity WHERE NOT coalesce(trusted, true) AND created_at > now() - interval '7 days')
  ) INTO r;
  RETURN r;
END $$;


--
-- Name: security_event_record(text, text, text, text, text, uuid, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_event_record(_category text, _severity text, _action text, _resource text, _request_id text, _user uuid, _ip_hash text, _trust text, _details text, _source text DEFAULT 'server'::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE _id uuid;
BEGIN
  INSERT INTO public.security_events(category, severity, action, resource, request_id, user_id,
    ip_hash, source, trust, details)
  VALUES (_category, _severity, left(coalesce(nullif(btrim(_action), ''), 'event'), 80),
    left(coalesce(_resource, ''), 200),
    CASE WHEN _request_id ~ '^[A-Za-z0-9._:-]{1,100}$' THEN _request_id END,
    _user,
    CASE WHEN _ip_hash ~ '^[0-9a-f]{16}$' THEN _ip_hash END,
    left(coalesce(nullif(btrim(_source), ''), 'server'), 40), _trust,
    left(regexp_replace(coalesce(_details, ''),
      '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 500))
  RETURNING id INTO _id;
  RETURN _id;
END $_$;


--
-- Name: security_event_source(timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_event_source(_from timestamp with time zone, _to timestamp with time zone) RETURNS TABLE(event_id text, occurred_at timestamp with time zone, category text, severity text, action text, resource text, request_id text, user_id uuid, actor_email text, ip_hash text, source text, trust text, details text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE _auth_rows bigint := 0;
BEGIN
  RETURN QUERY
  SELECT 'se:' || e.id::text, e.occurred_at, e.category, e.severity, e.action, e.resource,
    e.request_id, e.user_id, u.email::text, e.ip_hash, e.source, e.trust, e.details
  FROM public.security_events e LEFT JOIN auth.users u ON u.id = e.user_id
  WHERE e.occurred_at >= _from AND e.occurred_at < _to;

  RETURN QUERY
  SELECT 'aa:' || a.id::text, a.created_at,
    CASE
      WHEN a.action = 'admin.denied' THEN 'unauthorized'
      WHEN a.action = 'auth.recovery_alert' THEN 'suspicious'
      WHEN a.outcome = 'denied' THEN 'permission_denied'
      ELSE 'admin_change' END,
    CASE
      WHEN a.action IN ('admin.denied', 'auth.recovery_alert') THEN 'high'
      WHEN a.action ~ '^(role_|demote|suspend|security\.viewer)' THEN 'high'
      ELSE 'medium' END,
    a.action, coalesce(a.target, ''), a.request_id, a.user_id, a.email, NULL::text,
    'admin_activity'::text, CASE WHEN a.trusted THEN 'server' ELSE 'client_reported' END,
    coalesce(left(a.details, 300), '')
  FROM public.admin_activity a
  WHERE a.created_at >= _from AND a.created_at < _to
    AND (a.outcome = 'denied'
      OR a.action IN ('admin.denied', 'auth.recovery_alert', 'auth.recovery_signin', 'feature.toggle',
                      'editor_quadrants_set', 'demote', 'suspend')
      OR a.action ~ '^(role_|governance\.|committee\.manager_|security\.viewer_|ai\.block|ai\.release)');

  RETURN QUERY
  SELECT 'rl:' || md5(r.client_hash || '|' || r.endpoint || '|' || r.window_start::text),
    r.window_start, 'rate_limit'::text,
    CASE WHEN r.limited_count >= 100 THEN 'high' WHEN r.limited_count >= 10 THEN 'medium' ELSE 'low' END,
    'rate_limited'::text, r.endpoint, NULL::text, NULL::uuid, NULL::text, left(r.client_hash, 16),
    'api_rate_limits'::text, 'server'::text,
    r.limited_count::text || ' of ' || r.request_count::text || ' requests refused'
  FROM public.api_rate_limits r
  WHERE r.limited_count > 0 AND r.window_start >= _from AND r.window_start < _to;

  RETURN QUERY
  SELECT 'ai:' || s.id::text, s.occurred_at, 'ai_security'::text,
    CASE WHEN s.confidence = 'high' THEN 'high' ELSE 'low' END,
    left(s.code, 80), 'ai'::text, NULL::text, s.user_id, u.email::text, NULL::text,
    'ai_security_events'::text, 'server'::text, 'confidence ' || s.confidence
  FROM public.ai_security_events s LEFT JOIN auth.users u ON u.id = s.user_id
  WHERE s.occurred_at >= _from AND s.occurred_at < _to;

  BEGIN
    RETURN QUERY
    SELECT 'au:' || l.id::text, l.created_at, 'auth'::text,
      CASE WHEN l.payload->>'action' IN ('user_deleted', 'token_revoked', 'user_repeated_signup')
        THEN 'medium' ELSE 'info' END,
      left(l.payload->>'action', 80), 'auth'::text, NULL::text,
      CASE WHEN (l.payload->>'actor_id') ~ '^[0-9a-f-]{36}$' THEN (l.payload->>'actor_id')::uuid END,
      left(l.payload->>'actor_username', 254), NULL::text, 'auth_audit'::text, 'server'::text, ''::text
    FROM auth.audit_log_entries l
    WHERE l.created_at >= _from AND l.created_at < _to
      AND l.payload->>'action' IN ('login', 'logout', 'user_signedup', 'user_deleted', 'token_revoked',
        'user_recovery_requested', 'user_repeated_signup', 'user_updated_password', 'user_modified');
    GET DIAGNOSTICS _auth_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column THEN _auth_rows := -1;
  END;
  IF _auth_rows = -1 THEN
    RETURN QUERY
    SELECT 'ls:' || u.id::text, u.last_sign_in_at, 'auth'::text, 'info'::text, 'last_sign_in'::text,
      'auth'::text, NULL::text, u.id, u.email::text, NULL::text, 'auth_users'::text,
      'derived'::text, 'latest sign-in only'::text
    FROM auth.users u
    WHERE u.last_sign_in_at >= _from AND u.last_sign_in_at < _to;
  END IF;
END $_$;


--
-- Name: security_events_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_events_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_TABLE_NAME = 'security_events' AND TG_OP = 'DELETE'
     AND current_setting('app.security_prune', true) = 'on'
     AND OLD.occurred_at < now() - interval '180 days'
     AND EXISTS (SELECT 1 FROM public.security_events_archive a WHERE a.id = OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'security events are append-only' USING ERRCODE = '42501';
END $$;


--
-- Name: security_events_prune(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_events_prune(_dry_run boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _cutoff timestamptz := now() - interval '180 days';
  _eligible bigint;
  _archived bigint := 0;
  _deleted bigint := 0;
BEGIN
  SELECT count(*) INTO _eligible FROM public.security_events WHERE occurred_at < _cutoff;
  IF coalesce(_dry_run, true) THEN
    RETURN jsonb_build_object('dryRun', true, 'cutoff', _cutoff, 'eligible', _eligible,
      'archived', 0, 'deleted', 0);
  END IF;
  INSERT INTO public.security_events_archive(id, occurred_at, category, severity, action, resource,
    request_id, user_id, ip_hash, source, trust, details)
  SELECT id, occurred_at, category, severity, action, resource, request_id, user_id, ip_hash,
    source, trust, details
  FROM public.security_events WHERE occurred_at < _cutoff
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS _archived = ROW_COUNT;
  PERFORM set_config('app.security_prune', 'on', true);
  DELETE FROM public.security_events e WHERE e.occurred_at < _cutoff
    AND EXISTS (SELECT 1 FROM public.security_events_archive a WHERE a.id = e.id);
  GET DIAGNOSTICS _deleted = ROW_COUNT;
  PERFORM set_config('app.security_prune', 'off', true);
  RETURN jsonb_build_object('dryRun', false, 'cutoff', _cutoff, 'eligible', _eligible,
    'archived', _archived, 'deleted', _deleted);
END $$;


--
-- Name: security_events_search(timestamp with time zone, timestamp with time zone, text[], text[], uuid, text, text, text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_events_search(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone, _categories text[] DEFAULT NULL::text[], _severities text[] DEFAULT NULL::text[], _user uuid DEFAULT NULL::uuid, _resource text DEFAULT NULL::text, _q text DEFAULT NULL::text, _event_id text DEFAULT NULL::text, _limit integer DEFAULT 50, _offset integer DEFAULT 0) RETURNS TABLE(event_id text, occurred_at timestamp with time zone, category text, severity text, action text, resource text, request_id text, user_id uuid, actor text, ip_hash text, source text, trust text, details text, total bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _admin boolean := public.security_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '30 days'), _t - interval '366 days');
  _lim integer := least(greatest(coalesce(_limit, 50), 1), 100);
  _off integer := least(greatest(coalesce(_offset, 0), 0), 10000);
  _qq text := nullif(left(btrim(coalesce(_q, '')), 100), '');
  _res text := nullif(left(btrim(coalesce(_resource, '')), 200), '');
BEGIN
  RETURN QUERY
  WITH s AS (
    SELECT x.* FROM public.security_event_source(_f, _t) x
    WHERE (_categories IS NULL OR cardinality(_categories) = 0 OR x.category = ANY(_categories))
      AND (_severities IS NULL OR cardinality(_severities) = 0 OR x.severity = ANY(_severities))
      AND (_user IS NULL OR x.user_id = _user)
      AND (_res IS NULL OR x.resource ILIKE '%' || replace(replace(replace(_res, '\', '\\'), '%', '\%'), '_', '\_') || '%')
      AND (_event_id IS NULL OR x.event_id = left(_event_id, 120))
      AND (_qq IS NULL OR concat_ws(' ', x.action, x.resource, x.details, x.request_id, x.category,
            CASE WHEN _admin THEN x.actor_email END)
          ILIKE '%' || replace(replace(replace(_qq, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  )
  SELECT s.event_id, s.occurred_at, s.category, s.severity, s.action, s.resource, s.request_id,
    s.user_id, CASE WHEN _admin THEN s.actor_email ELSE public.security_mask_email(s.actor_email) END,
    s.ip_hash, s.source, s.trust, s.details, count(*) OVER ()
  FROM s ORDER BY s.occurred_at DESC, s.event_id LIMIT _lim OFFSET _off;
END $$;


--
-- Name: security_is_viewer(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_is_viewer(_uid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT _uid IS NOT NULL AND (public.is_active_admin(_uid) OR EXISTS (
    SELECT 1 FROM public.security_viewers v JOIN auth.users u ON u.id = v.user_id
    WHERE v.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now())))
$$;


--
-- Name: security_mask_email(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_mask_email(_email text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE WHEN _email IS NULL OR _email = '' THEN NULL
    WHEN position('@' IN _email) < 2 THEN '***'
    ELSE left(_email, 1) || '***@' || split_part(_email, '@', 2) END
$$;


--
-- Name: security_require(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_require() RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  IF NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN public.is_active_admin(auth.uid());
END $$;


--
-- Name: security_setting_keys(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_setting_keys() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT ARRAY['ssoEnabled','ssoDomain','allowedDomains','ssoEnforced','requireAdminMfa','signupMode']
$$;


--
-- Name: security_settings_actor(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_actor(_reason text) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key = 'settings'), false)
     AND coalesce(auth.jwt()->>'aal', '') <> 'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  RETURN uid;
END $$;


--
-- Name: security_settings_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.key = 'settings' THEN
    -- Database-issued version; clients read it back from the returned row.
    NEW.updated_at := clock_timestamp();
    IF public.security_settings_projection(NEW.value)
       IS DISTINCT FROM public.security_settings_projection(CASE WHEN TG_OP = 'UPDATE' THEN OLD.value ELSE '{}'::jsonb END)
       AND (current_setting('app.security_settings', true) IS DISTINCT FROM 'on'
            OR current_user IN ('authenticated', 'anon')) THEN
      RAISE EXCEPTION 'security_settings_protected' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: security_settings_pending(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_pending() RETURNS TABLE(id uuid, mine boolean, changes jsonb, reason text, status text, base_version timestamp with time zone, expires_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT r.id, r.requested_by = uid, r.changes, r.reason, r.status, r.base_version, r.expires_at
    FROM public.security_setting_reviews r
   WHERE r.expires_at > now()
     AND (r.status = 'pending' OR (r.status = 'approved' AND r.requested_by = uid))
   ORDER BY r.created_at;
END $$;


--
-- Name: security_settings_projection(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_projection(_v jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce(jsonb_object_agg(k, _v->k) FILTER (WHERE _v ? k), '{}'::jsonb)
  FROM unnest(public.security_setting_keys()) k
$$;


--
-- Name: security_settings_request(jsonb, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_request(_changes jsonb, _reason text, _expected timestamp with time zone) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.security_settings_actor(_reason); id uuid;
BEGIN
  PERFORM public.security_settings_validate(_changes);
  IF _expected IS NULL THEN RAISE EXCEPTION 'version_conflict' USING ERRCODE = '40001'; END IF;
  INSERT INTO public.security_setting_reviews(requested_by, changes, reason, base_version)
  VALUES (uid, _changes, btrim(_reason), _expected) RETURNING security_setting_reviews.id INTO id;
  RETURN id;
END $$;


--
-- Name: security_settings_restore_preserve(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_restore_preserve() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE src text := coalesce(current_setting('radar.source', true), ''); k text; cur jsonb;
BEGIN
  IF NEW.key = 'settings' AND current_user NOT IN ('authenticated', 'anon')
     AND (src LIKE 'restore%' OR src = 'import')
     AND current_setting('app.security_settings', true) IS DISTINCT FROM 'on' THEN
    cur := CASE WHEN TG_OP = 'UPDATE' THEN OLD.value ELSE '{}'::jsonb END;
    IF jsonb_typeof(NEW.value) = 'object' THEN
      FOREACH k IN ARRAY public.security_setting_keys() LOOP
        NEW.value := CASE WHEN cur ? k THEN jsonb_set(NEW.value, ARRAY[k], cur->k) ELSE NEW.value - k END;
      END LOOP;
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: security_settings_review(uuid, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_review(_id uuid, _approve boolean, _reason text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.security_settings_actor(_reason); r record;
BEGIN
  IF _approve IS NULL THEN RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.security_setting_reviews WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'pending' OR r.expires_at <= now() THEN RAISE EXCEPTION 'review_unavailable' USING ERRCODE = '22023'; END IF;
  IF r.requested_by = uid THEN RAISE EXCEPTION 'self_review_forbidden' USING ERRCODE = '42501'; END IF;
  UPDATE public.security_setting_reviews
     SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = uid, decided_at = now()
   WHERE id = _id;
  RETURN CASE WHEN _approve THEN 'approved' ELSE 'rejected' END;
END $$;


--
-- Name: security_settings_update(jsonb, text, timestamp with time zone, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_update(_changes jsonb, _reason text, _expected timestamp with time zone, _review uuid DEFAULT NULL::uuid) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.security_settings_actor(_reason); cur record; nv jsonb; r record; out_ts timestamptz;
BEGIN
  PERFORM public.security_settings_validate(_changes);
  SELECT value, updated_at INTO cur FROM public.radar_config WHERE key = 'settings' FOR UPDATE;
  IF NOT FOUND OR _expected IS NULL OR cur.updated_at IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'version_conflict' USING ERRCODE = '40001'; END IF;
  nv := cur.value || _changes;
  IF coalesce((nv->>'ssoEnforced')::boolean, false) AND NOT (
       coalesce((nv->>'ssoEnabled')::boolean, false) AND coalesce(nv->>'ssoDomain', '') <> ''
       AND EXISTS (SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
                   WHERE ur.role = 'admin' AND public.is_active_admin(ur.user_id) AND u.encrypted_password IS NOT NULL))
  THEN RAISE EXCEPTION 'sso_not_ready' USING ERRCODE = '22023'; END IF;
  IF public.security_settings_weakens(cur.value, nv) THEN
    SELECT * INTO r FROM public.security_setting_reviews WHERE id = _review FOR UPDATE;
    IF NOT FOUND OR r.status <> 'approved' OR r.expires_at <= now() OR r.requested_by <> uid
       OR r.decided_by IS NULL OR r.decided_by = uid OR NOT public.is_active_admin(r.decided_by)
       OR r.changes IS DISTINCT FROM _changes OR r.base_version IS DISTINCT FROM _expected
    THEN RAISE EXCEPTION 'independent_review_required' USING ERRCODE = '42501'; END IF;
    UPDATE public.security_setting_reviews SET status = 'applied', applied_at = now() WHERE id = r.id;
  END IF;
  PERFORM set_config('app.security_settings', 'on', true);
  UPDATE public.radar_config SET value = nv WHERE key = 'settings' RETURNING updated_at INTO out_ts;
  PERFORM set_config('app.security_settings', 'off', true);
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'security_settings.update', 'settings',
          jsonb_build_object('changes', _changes, 'reason', btrim(_reason), 'review', _review)::text);
  RETURN out_ts;
END $$;


--
-- Name: security_settings_validate(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_validate(_changes jsonb) RETURNS void
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
DECLARE k text;
BEGIN
  IF jsonb_typeof(_changes) IS DISTINCT FROM 'object' OR _changes = '{}'::jsonb THEN RAISE EXCEPTION 'invalid_changes' USING ERRCODE = '22023'; END IF;
  FOR k IN SELECT jsonb_object_keys(_changes) LOOP
    IF NOT k = ANY(public.security_setting_keys()) THEN RAISE EXCEPTION 'invalid_changes' USING ERRCODE = '22023'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['ssoEnabled','ssoEnforced','requireAdminMfa']) b
             WHERE _changes ? b AND jsonb_typeof(_changes->b) <> 'boolean')
     OR (_changes ? 'ssoDomain' AND (jsonb_typeof(_changes->'ssoDomain') <> 'string'
         OR (_changes->>'ssoDomain' <> '' AND _changes->>'ssoDomain' !~ '^([a-z0-9-]+\.)+[a-z]{2,}$')))
     OR (_changes ? 'signupMode' AND _changes->>'signupMode' IS DISTINCT FROM 'open'
         AND _changes->>'signupMode' IS DISTINCT FROM 'allowed_domains' AND _changes->>'signupMode' IS DISTINCT FROM 'invite_only')
     OR (_changes ? 'allowedDomains' AND (jsonb_typeof(_changes->'allowedDomains') <> 'array' OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(_changes->'allowedDomains') d
         WHERE jsonb_typeof(d) <> 'string' OR d #>> '{}' !~ '^([a-z0-9-]+\.)+[a-z]{2,}$')))
  THEN RAISE EXCEPTION 'invalid_changes' USING ERRCODE = '22023'; END IF;
END $_$;


--
-- Name: security_settings_weakens(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_settings_weakens(_old jsonb, _new jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce((_old->>'requireAdminMfa')::boolean, false) AND NOT coalesce((_new->>'requireAdminMfa')::boolean, false)
    OR public.security_signup_rank(_new) > public.security_signup_rank(_old)
    OR (public.security_signup_rank(_new) = 1 AND EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(coalesce(_new->'allowedDomains','[]')) d
         WHERE NOT coalesce(_old->'allowedDomains','[]') ? d))
$$;


--
-- Name: security_signup_rank(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_signup_rank(_v jsonb) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT CASE
    WHEN _v->>'signupMode' = 'open' THEN 2
    WHEN _v->>'signupMode' = 'invite_only' THEN 0
    WHEN _v->>'signupMode' = 'allowed_domains' THEN 1
    WHEN _v ? 'signupMode' THEN 0
    WHEN jsonb_typeof(_v->'allowedDomains') = 'array' AND jsonb_array_length(_v->'allowedDomains') > 0 THEN 1
    ELSE 0 END
$$;


--
-- Name: security_summary(timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_summary(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  _admin boolean := public.security_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '30 days'), _t - interval '366 days');
  _out jsonb;
BEGIN
  WITH src AS MATERIALIZED (SELECT * FROM public.security_event_source(_f, _t))
  SELECT jsonb_build_object(
    'from', _f, 'to', _t,
    'total', (SELECT count(*) FROM src),
    'byCategory', coalesce((SELECT jsonb_object_agg(c.category, c.n) FROM
        (SELECT x.category, count(*) n FROM src x GROUP BY 1) c), '{}'::jsonb),
    'bySeverity', coalesce((SELECT jsonb_object_agg(c.severity, c.n) FROM
        (SELECT x.severity, count(*) n FROM src x GROUP BY 1) c), '{}'::jsonb),
    'unauthorized', (SELECT count(*) FROM src x WHERE x.category IN ('unauthorized','permission_denied')),
    'suspicious', (SELECT count(*) FROM src x
        WHERE x.category IN ('suspicious','ai_security','origin_rejected') OR x.severity IN ('high','critical')),
    'failedLogins', NULL,
    'authSource', coalesce((SELECT max(x.source) FROM src x WHERE x.category = 'auth'), 'none'),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', d.d, 'count', d.n) ORDER BY d.d) FROM
        (SELECT date_trunc('day', x.occurred_at)::date d, count(*) n FROM src x GROUP BY 1) d), '[]'::jsonb),
    'topResources', coalesce((SELECT jsonb_agg(jsonb_build_object('resource', t.resource, 'count', t.n) ORDER BY t.n DESC, t.resource) FROM
        (SELECT x.resource, count(*) n FROM src x
          WHERE x.resource <> '' AND x.category IN ('unauthorized','permission_denied','rate_limit','origin_rejected')
          GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10) t), '[]'::jsonb),
    'recentCritical', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'eventId', r.event_id, 'occurredAt', r.occurred_at, 'category', r.category, 'severity', r.severity,
          'action', r.action, 'resource', r.resource, 'requestId', r.request_id,
          'actor', CASE WHEN _admin THEN r.actor_email ELSE public.security_mask_email(r.actor_email) END)
          ORDER BY r.occurred_at DESC) FROM
        (SELECT * FROM src x WHERE x.severity IN ('high','critical')
          ORDER BY x.occurred_at DESC LIMIT 10) r), '[]'::jsonb)
  ) INTO _out;
  RETURN _out;
END $$;


--
-- Name: security_viewer_set(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_viewer_set(_user uuid, _grant boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) THEN
    RAISE EXCEPTION 'unknown_user' USING ERRCODE = '22023';
  END IF;
  IF _grant THEN
    INSERT INTO public.security_viewers(user_id, granted_by) VALUES (_user, auth.uid())
      ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.security_viewers WHERE user_id = _user;
  END IF;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    CASE WHEN _grant THEN 'security.viewer_granted' ELSE 'security.viewer_revoked' END,
    _user::text, NULL, 'database', 'success');
END $$;


--
-- Name: security_viewers_list(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.security_viewers_list() RETURNS TABLE(user_id uuid, email text, granted_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  RETURN QUERY SELECT v.user_id, u.email::text, v.granted_at
    FROM public.security_viewers v LEFT JOIN auth.users u ON u.id = v.user_id
    ORDER BY v.granted_at DESC LIMIT 500;
END $$;


--
-- Name: session_policy_ok(uuid, public.app_role); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.session_policy_ok(_user_id uuid, _role public.app_role) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  s jsonb;
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  is_sso boolean;
begin
  -- Only the signed-in caller's own session is judged; service-role/internal checks are unaffected.
  if claims is null or auth.uid() is null or _user_id is distinct from auth.uid() then return true; end if;
  select value into s from public.radar_config where key = 'settings';
  if s is null then return true; end if;
  if _role = 'admin' and coalesce((s->>'requireAdminMfa')::boolean, false)
     and coalesce(claims->>'aal', 'aal1') <> 'aal2' then
    return false;
  end if;
  if coalesce((s->>'ssoEnforced')::boolean, false) and coalesce((s->>'ssoEnabled')::boolean, false)
     and _role <> 'admin' then
    -- password sessions stay allowed only for admins (break-glass); others must come through SSO
    select exists (select 1 from jsonb_array_elements(coalesce(claims->'amr','[]'::jsonb)) a
                   where a->>'method' like 'sso%') into is_sso;
    if not is_sso then return false; end if;
  end if;
  return true;
end $$;


--
-- Name: set_user_role(uuid, public.app_role); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_user_role(_target uuid, _role public.app_role) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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


--
-- Name: signup_email_allowed(text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.signup_email_allowed(_email text, _confirmed boolean) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
declare
  doms jsonb;
  e text := lower(trim(coalesce(_email,'')));
  d text;
begin
  select value->'allowedDomains' into doms from public.radar_config where key = 'settings';
  if doms is null or jsonb_typeof(doms) <> 'array' or jsonb_array_length(doms) = 0 then
    return true; -- no list configured: same rule as the app (any valid email)
  end if;
  if not _confirmed then return false; end if; -- domain claims count only for verified mailboxes
  if e !~ '^[^@\s]+@[^@\s]+$' then return false; end if;
  d := split_part(e, '@', 2);
  return exists (select 1 from jsonb_array_elements_text(doms) x where lower(x) = d);
end $_$;


--
-- Name: stewardship_upsert(text, jsonb, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.stewardship_upsert(_item text, _p jsonb, _expected_revision integer, _reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE cur public.technology_stewardship; nxt date; rev integer; rel jsonb; rels jsonb; deps text[]; existed boolean;
BEGIN
 IF NOT (public.feature_allowed('reviews',auth.uid()) OR public.feature_allowed('dependencies',auth.uid())) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
  IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item) THEN RAISE EXCEPTION 'unknown technology'; END IF;
  PERFORM 1 FROM public.radar_items WHERE id = _item FOR UPDATE;
  SELECT * INTO cur FROM public.technology_stewardship WHERE item_id = _item FOR UPDATE;
  existed := FOUND;
  IF NOT existed AND coalesce(_expected_revision, 0) <> 0 THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001'; END IF;
  IF existed AND cur.revision <> coalesce(_expected_revision, -1) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001'; END IF;
  IF _p ? 'relations' THEN
    rels := _p->'relations';
  ELSE
    SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO rels
      FROM jsonb_array_elements(coalesce(cur.relations, '[]'::jsonb)) r WHERE r->>'type' <> 'depends_on';
    SELECT rels || coalesce(jsonb_agg(jsonb_build_object('target', d, 'type', 'depends_on', 'note', '')), '[]'::jsonb)
      INTO rels FROM jsonb_array_elements_text(coalesce(_p->'dependencies', '[]'::jsonb)) d;
  END IF;
  IF jsonb_typeof(rels) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'relations must be an array'; END IF;
  IF jsonb_array_length(rels) > 50 THEN RAISE EXCEPTION 'at most 50 relations'; END IF;
  FOR rel IN SELECT value FROM jsonb_array_elements(rels) LOOP
    IF jsonb_typeof(rel) IS DISTINCT FROM 'object'
       OR jsonb_typeof(rel->'target') IS DISTINCT FROM 'string'
       OR coalesce(rel->>'type', '') NOT IN ('depends_on','replaces','integrates_with','alternative_to','part_of','built_on','conflicts_with')
       OR jsonb_typeof(rel->'note') IS DISTINCT FROM 'string'
       OR length(rel->>'note') > 280
       OR NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = rel->>'target') THEN
      RAISE EXCEPTION 'invalid relation';
    END IF;
  END LOOP;
  -- Relation changes no longer need a reason (owner decision 2026-11-20); every change is still logged in review_events.
  SELECT coalesce(array_agg(DISTINCT r->>'target'), '{}') INTO deps FROM jsonb_array_elements(rels) r WHERE r->>'type' = 'depends_on';
  nxt := nullif(_p->>'next_review', '')::date;
  IF existed AND nxt IS DISTINCT FROM cur.next_review AND length(trim(coalesce(_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'a reason is required to change the review date';
  END IF;
  INSERT INTO public.technology_stewardship AS t(item_id, owner_user_id, owner_team, criticality, next_review, plan_kind,
    replacement_id, migration_milestone, sunset_date, dependencies, relations, adr_links, updated_by)
  VALUES (_item, nullif(_p->>'owner_user_id','')::uuid, coalesce(_p->>'owner_team',''), coalesce(_p->>'criticality','normal'), nxt,
    coalesce(_p->>'plan_kind','none'), nullif(_p->>'replacement_id',''), coalesce(_p->>'migration_milestone',''),
    nullif(_p->>'sunset_date','')::date,
    deps, rels,
    coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(_p->'adr_links','[]'::jsonb))), '{}'), auth.uid())
  ON CONFLICT (item_id) DO UPDATE SET owner_user_id = excluded.owner_user_id, owner_team = excluded.owner_team,
    criticality = excluded.criticality, next_review = excluded.next_review, plan_kind = excluded.plan_kind,
    replacement_id = excluded.replacement_id, migration_milestone = excluded.migration_milestone, sunset_date = excluded.sunset_date,
    dependencies = excluded.dependencies, relations = excluded.relations, adr_links = excluded.adr_links, revision = t.revision + 1, updated_at = now(), updated_by = auth.uid()
  RETURNING revision INTO rev;
  IF EXISTS (SELECT 1 FROM unnest(coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(_p->'adr_links','[]'::jsonb))), '{}')) u WHERE u !~ '^https://') THEN
    RAISE EXCEPTION 'ADR links must be https URLs';
  END IF;
  IF NOT existed OR nxt IS DISTINCT FROM cur.next_review THEN
    INSERT INTO public.review_events(item_id, kind, old_date, new_date, reason, actor) VALUES (_item, 'set', cur.next_review, nxt, coalesce(_reason,''), auth.uid());
  END IF;
  INSERT INTO public.review_events(item_id, kind, reason, detail, actor)
  VALUES (_item, 'plan', coalesce(_reason,''), _p - 'next_review', auth.uid());
  RETURN rev;
END $$;


--
-- Name: submit_technology_request(text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.submit_technology_request(_kind text, _item_id text, _payload jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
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


--
-- Name: sync_radar_item_public(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_radar_item_public() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if coalesce((select approved_only from public.radar_publish_policy where id = 1), false) then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    delete from public.radar_items_public where id = old.id;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.id <> new.id then
    delete from public.radar_items_public where id = old.id;
  end if;
  insert into public.radar_items_public(id, data, sort, updated_at)
  values (new.id, public.sanitize_radar_item(new.data), new.sort, new.updated_at)
  on conflict (id) do update set data = excluded.data, sort = excluded.sort, updated_at = excluded.updated_at;
  return new;
end $$;


--
-- Name: team_owners_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.team_owners_admin() RETURNS TABLE(team_id uuid, owner_user_id uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  BEGIN
    IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
    RETURN QUERY SELECT t.id, t.owner_user_id FROM public.teams t;
  END $$;


--
-- Name: team_upsert(uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.team_upsert(_id uuid, _name text, _owner uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _uid uuid := auth.uid(); _out uuid;
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
  IF _owner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id=_owner) THEN
    RAISE EXCEPTION 'unknown owner' USING ERRCODE='22023';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.teams(name, owner_user_id) VALUES (btrim(_name), _owner) RETURNING id INTO _out;
  ELSE
    UPDATE public.teams SET name=btrim(_name), owner_user_id=_owner WHERE id=_id RETURNING id INTO _out;
    IF _out IS NULL THEN RAISE EXCEPTION 'unknown team' USING ERRCODE='22023'; END IF;
  END IF;
  INSERT INTO public.team_usage_events(actor, action, team_id, detail)
  VALUES (_uid, CASE WHEN _id IS NULL THEN 'team.create' ELSE 'team.update' END, _out,
          jsonb_build_object('name', btrim(_name), 'owner', _owner));
  RETURN _out;
END $$;


--
-- Name: team_usage_hold_notify(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.team_usage_hold_notify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _owners uuid[];
BEGIN
  IF lower(coalesce(NEW.data->>'ring','')) = 'hold'
     AND lower(coalesce(OLD.data->>'ring','')) IS DISTINCT FROM 'hold' THEN
    SELECT array_agg(DISTINCT t.owner_user_id) INTO _owners
    FROM public.team_usage u JOIN public.teams t ON t.id=u.team_id
    WHERE u.item_id=NEW.id AND u.status IN ('evaluating','using') AND t.owner_user_id IS NOT NULL;
    IF _owners IS NOT NULL THEN
      PERFORM public.notify_users(_owners, 'team-hold:'||NEW.id||':'||extract(epoch from now())::bigint,
        'team_hold', NEW.id,
        coalesce(NEW.data->>'name',NEW.id)||' moved to Hold — your team uses it',
        '');
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: team_usage_set(uuid, text, text, date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.team_usage_set(_team uuid, _item text, _status text, _since date DEFAULT NULL::date, _note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _uid uuid := auth.uid(); _owner uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE='42501'; END IF;
  SELECT owner_user_id INTO _owner FROM public.teams WHERE id=_team;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown team' USING ERRCODE='22023'; END IF;
  IF NOT (public.is_active_admin(_uid) OR _owner = _uid) THEN
    RAISE EXCEPTION 'only admins or the team owner' USING ERRCODE='42501';
  END IF;
  IF _status IS NULL THEN
    DELETE FROM public.team_usage WHERE team_id=_team AND item_id=_item;
  ELSE
    IF _status NOT IN ('evaluating','using','retiring') THEN RAISE EXCEPTION 'invalid status' USING ERRCODE='22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'unknown technology' USING ERRCODE='22023'; END IF;
    INSERT INTO public.team_usage(team_id,item_id,status,since,note,updated_by,updated_at)
    VALUES (_team,_item,_status,coalesce(_since,current_date),nullif(btrim(coalesce(_note,'')),''),_uid,now())
    ON CONFLICT (team_id,item_id) DO UPDATE SET status=EXCLUDED.status, since=EXCLUDED.since,
      note=EXCLUDED.note, updated_by=EXCLUDED.updated_by, updated_at=now();
  END IF;
  INSERT INTO public.team_usage_events(actor, action, team_id, item_id, detail)
  VALUES (_uid, CASE WHEN _status IS NULL THEN 'usage.remove' ELSE 'usage.set' END, _team, _item,
          jsonb_build_object('status', _status, 'since', _since, 'note', _note));
END $$;


--
-- Name: team_usage_suggestions(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.team_usage_suggestions() RETURNS TABLE(item_id text, legacy_name text, team_id uuid, team_name text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
  RETURN QUERY
  SELECT r.id, btrim(part), t.id, t.name
  FROM public.radar_items r
  CROSS JOIN LATERAL regexp_split_to_table(coalesce(r.data->>'teamsUsing',''), '[,،;|\n]+') AS part
  JOIN public.teams t ON lower(btrim(t.name)) = lower(btrim(part))
  WHERE btrim(part) <> ''
    AND NOT EXISTS (SELECT 1 FROM public.team_usage u WHERE u.team_id=t.id AND u.item_id=r.id);
END $$;


--
-- Name: team_webhook_enqueue(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.team_webhook_enqueue() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE ev text; snapshot jsonb;
BEGIN
  IF NOT public.feature_enabled('webhooks') OR NOT EXISTS (SELECT 1 FROM public.webhook_channels WHERE enabled) THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) THEN RETURN NEW; END IF;
  IF NEW.before IS NULL AND NEW.after IS NOT NULL THEN ev := 'added';
  ELSIF NEW.after IS NULL AND NEW.before IS NOT NULL THEN ev := 'removed';
  ELSIF NEW.after->>'ring' IS DISTINCT FROM NEW.before->>'ring' THEN ev := 'ring_move';
  ELSE RETURN NEW; END IF;
  snapshot := coalesce(NEW.after, NEW.before);
  INSERT INTO public.team_webhook_queue(change_event_id,item_id,from_ring,to_ring,reason,event,item_snapshot)
  VALUES(NEW.id,NEW.item_id,NEW.before->>'ring',coalesce(snapshot->>'ring','unknown'),left(NEW.reason,500),ev,snapshot)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;


--
-- Name: tech_feedback_report(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tech_feedback_report(_days integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE result jsonb;
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('tech_feedback', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _days IS NULL OR _days NOT IN (7,30,90,365) THEN RAISE EXCEPTION 'invalid_period'; END IF;
 WITH f AS (SELECT * FROM public.tech_feedback WHERE created_at > now() - make_interval(days => _days)),
 per AS (SELECT item_id, count(*)::int AS votes, count(*) FILTER (WHERE helpful)::int AS yes, max(created_at) AS last_at FROM f GROUP BY item_id)
 SELECT jsonb_build_object(
  'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'itemId', p.item_id, 'name', coalesce(pub.data->>'name', p.item_id), 'nameAr', coalesce(pub.data->>'nameAr',''),
    'votes', p.votes, 'helpful', p.yes, 'notHelpful', p.votes - p.yes, 'helpfulPct', round(100.0 * p.yes / p.votes)::int,
    'lastAt', p.last_at,
    'reasons', coalesce((SELECT jsonb_object_agg(x.reason, x.n) FROM (SELECT unnest(reasons) AS reason, count(*) AS n FROM f WHERE f.item_id=p.item_id GROUP BY 1) x), '{}'::jsonb),
    'comments', coalesce((SELECT jsonb_agg(jsonb_build_object('text', y.comment, 'at', y.created_at) ORDER BY y.created_at DESC)
       FROM (SELECT comment, created_at FROM f WHERE f.item_id=p.item_id AND comment IS NOT NULL ORDER BY created_at DESC LIMIT 5) y), '[]'::jsonb)
   ) ORDER BY (p.yes::numeric / p.votes), p.votes DESC, p.item_id)
   FROM per p LEFT JOIN public.radar_items_public pub ON pub.id = p.item_id), '[]'::jsonb),
  'totals', jsonb_build_object('votes', (SELECT count(*) FROM f), 'helpful', (SELECT count(*) FROM f WHERE helpful),
    'comments', (SELECT count(*) FROM f WHERE comment IS NOT NULL))) INTO result;
 RETURN result;
END $$;


--
-- Name: tech_feedback_submit(text, boolean, text[], text, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tech_feedback_submit(_item text, _helpful boolean, _reasons text[], _comment text, _browser text, _user uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions', 'pg_temp'
    AS $_$
DECLARE r text[] := coalesce(_reasons,'{}'); c text := nullif(btrim(coalesce(_comment,'')),''); s text; v text; k text;
BEGIN
 IF NOT public.feature_enabled('tech_feedback') THEN RETURN 'disabled'; END IF;
 IF _item IS NULL OR length(_item) > 120 OR _helpful IS NULL
    OR NOT EXISTS (SELECT 1 FROM public.radar_items_public WHERE id=_item) THEN RETURN 'rejected'; END IF;
 IF array_position(r, NULL) IS NOT NULL OR cardinality(r) > 4
    OR NOT (r <@ ARRAY['outdated','missing_info','unclear','wrong_ring']::text[])
    OR (SELECT count(DISTINCT x) FROM unnest(r) x) <> cardinality(r) THEN RETURN 'rejected'; END IF;
 IF c IS NOT NULL AND (length(c) > 500 OR c ~ '[<>]') THEN RETURN 'rejected'; END IF;
 IF _helpful AND (cardinality(r) > 0 OR c IS NOT NULL) THEN RETURN 'rejected'; END IF;
 IF _user IS NULL AND (_browser IS NULL OR _browser !~ '^[A-Za-z0-9_-]{22,64}$') THEN RETURN 'rejected'; END IF;
 IF _user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=_user AND (u.banned_until IS NULL OR u.banned_until <= now())) THEN RETURN 'rejected'; END IF;
 SELECT salt INTO s FROM public.tech_feedback_salt WHERE id;
 k := CASE WHEN _user IS NULL THEN 'browser' ELSE 'account' END;
 v := encode(sha256(convert_to(s||'|'||k||'|'||coalesce(_user::text,_browser),'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtext('feedback:'||v||':'||_item));
 IF EXISTS (SELECT 1 FROM public.tech_feedback WHERE voter=v AND item_id=_item AND created_at > now() - interval '30 days') THEN RETURN 'duplicate'; END IF;
 INSERT INTO public.tech_feedback(item_id,helpful,reasons,comment,voter,voter_kind) VALUES (_item,_helpful,r,c,v,k);
 RETURN 'accepted';
END $_$;


--
-- Name: tech_feedback_summary_plan(timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tech_feedback_summary_plan(_from timestamp with time zone, _to timestamp with time zone) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 WITH f AS (SELECT * FROM public.tech_feedback WHERE created_at >= _from AND created_at < _to),
 per AS (SELECT item_id, count(*)::int AS votes, count(*) FILTER (WHERE helpful)::int AS yes FROM f GROUP BY item_id HAVING count(*) FILTER (WHERE NOT helpful) > 0),
 top AS (SELECT * FROM per ORDER BY (yes::numeric / votes), votes DESC, item_id LIMIT 5)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.item_id, 'name', coalesce(p.data->>'name', t.item_id), 'nameAr', coalesce(p.data->>'nameAr',''),
   'votes', t.votes, 'helpfulPct', round(100.0 * t.yes / t.votes)::int,
   'reasons', coalesce((SELECT jsonb_agg(jsonb_build_object('reason', x.reason, 'count', x.n) ORDER BY x.n DESC, x.reason)
     FROM (SELECT unnest(reasons) AS reason, count(*)::int AS n FROM f WHERE f.item_id=t.item_id GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 3) x), '[]'::jsonb))
   ORDER BY (t.yes::numeric / t.votes), t.votes DESC, t.item_id), '[]'::jsonb)
 FROM top t LEFT JOIN public.radar_items_public p ON p.id = t.item_id
$$;


--
-- Name: tech_feedback_summary_preview(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tech_feedback_summary_preview() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE m timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
BEGIN
 PERFORM public.insights_require_admin();
 RETURN jsonb_build_object(
  'enabled', public.feature_enabled('tech_feedback_summary'),
  'deliveryReleased', (SELECT summary_delivery_released FROM public.tech_feedback_settings WHERE id),
  'lastRun', (SELECT jsonb_build_object('at', ran_at, 'result', result) FROM public.tech_feedback_summary_runs ORDER BY ran_at DESC LIMIT 1),
  'items', public.tech_feedback_summary_plan(m, now()));
END $$;


--
-- Name: tech_feedback_summary_run(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tech_feedback_summary_run() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text := to_char(today,'YYYY-MM');
 period_to timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
 items jsonb; admins uuid[]; key text; result jsonb; n integer;
BEGIN
 IF NOT public.feature_enabled('tech_feedback_summary') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 IF NOT coalesce((SELECT summary_delivery_released FROM public.tech_feedback_settings WHERE id),false) THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day := date_trunc('month', today)::date;
 WHILE NOT public.is_working_day(first_day) LOOP first_day := first_day + 1; END LOOP;
 IF today <> first_day THEN RETURN jsonb_build_object('skipped','not_first_working_day'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('feedback-summary:'||month_key));
 IF EXISTS (SELECT 1 FROM public.tech_feedback_summary_runs WHERE month=month_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 items := public.tech_feedback_summary_plan(period_to - interval '1 month', period_to);
 n := jsonb_array_length(items);
 SELECT array_agg(u.id ORDER BY u.id) INTO admins FROM auth.users u
  WHERE (u.banned_until IS NULL OR u.banned_until <= now()) AND public.is_active_admin(u.id) AND public.feature_allowed('follows', u.id);
 IF n > 0 AND cardinality(coalesce(admins,'{}')) > 0 THEN
  key := 'feedback-summary:'||month_key;
  PERFORM public.notify_users(admins, key, 'ops_alert', NULL,
   'Feedback this month: '||n||' technologies were rated least helpful.', '');
  UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('feedback_items', items) WHERE event_key = key;
  UPDATE public.notifications SET feedback_items = items,
   title_ar = 'ملاحظات هذا الشهر: '||n||' تقنيات حصلت على أدنى تقييم للفائدة.'
  WHERE dedupe_key = key;
 END IF;
 result := jsonb_build_object('month', month_key, 'items', n, 'recipients', CASE WHEN n > 0 THEN cardinality(coalesce(admins,'{}')) ELSE 0 END);
 INSERT INTO public.tech_feedback_summary_runs(month, result) VALUES (month_key, result);
 RETURN result;
END $$;


--
-- Name: technology_access_state_on_item(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_access_state_on_item() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 INSERT INTO public.technology_access_state(item_id,created_on)
 VALUES(NEW.id, public.technology_baseline_date(NEW.id))
 ON CONFLICT(item_id) DO UPDATE SET created_on=excluded.created_on
 WHERE technology_access_state.created_on IS NULL;
 RETURN NEW;
END $$;


--
-- Name: technology_baseline_date(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_baseline_date(_item text) RETURNS date
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT least(coalesce(
   (SELECT min(e.created_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_change_events e WHERE e.item_id=_item),
   (SELECT (i.updated_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_items i WHERE i.id=_item),
   current_date), current_date)
$$;


--
-- Name: technology_cybersecurity_set(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_cybersecurity_set(_user uuid, _grant boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 IF _user IS NULL OR _grant IS NULL OR NOT public.is_role_holder(_user) THEN RAISE EXCEPTION 'invalid_user'; END IF;
 IF _grant THEN INSERT INTO public.technology_cybersecurity_grants(user_id,granted_by) VALUES(_user,auth.uid()) ON CONFLICT(user_id) DO NOTHING;
 ELSE DELETE FROM public.technology_cybersecurity_grants WHERE user_id=_user; END IF;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'technology.cybersecurity_grant',_user::text,_grant::text);
END $$;


--
-- Name: technology_cycle_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_cycle_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NEW.cycle_days IS DISTINCT FROM (CASE WHEN TG_OP='UPDATE' THEN OLD.cycle_days ELSE NULL END) AND (NEW.cycle_days<1 OR NEW.cycle_days>181) THEN
   RAISE EXCEPTION 'review_cycle_exceeds_six_months';
 END IF;
 RETURN NEW;
END $$;


--
-- Name: technology_explicit_quadrant(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_explicit_quadrant(_uid uuid, _quadrant text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR
 (public.has_role(_uid,'editor') AND EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid AND quadrant=_quadrant))
 OR ((EXISTS (SELECT 1 FROM public.perm_user_quadrants WHERE user_id=_uid AND quadrant_id=_quadrant AND public.perm_live(expires_at))
      OR EXISTS (SELECT 1 FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id
                 WHERE m.user_id=_uid AND gq.quadrant_id=_quadrant))
     AND public.perm_can_quadrant(_uid,_quadrant,true)))
$$;


--
-- Name: technology_item_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_item_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid:=auth.uid(); old_data jsonb; k text; staff boolean; owner boolean; secured boolean; restored boolean:=false;
BEGIN
 IF uid IS NULL THEN
   IF auth.role()='service_role' OR session_user='postgres' THEN RETURN coalesce(NEW,OLD); END IF;
   RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501';
 END IF;
 IF NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF TG_OP='DELETE' THEN
   IF NOT public.technology_explicit_quadrant(uid,OLD.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE='42501'; END IF;
   RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'identity_locked'; END IF;
 IF NEW.data->>'id' IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'identity_locked'; END IF;
 PERFORM public.radar_validate_item_fields(NEW.data);
 old_data:=CASE WHEN TG_OP='UPDATE' THEN OLD.data ELSE '{}' END;
 -- Exact historical restores only; no source flag alone can authorize new legacy values.
 IF TG_OP='INSERT' AND public.is_active_admin(uid) AND current_setting('radar.source',true) LIKE 'restore%' THEN
   SELECT EXISTS(SELECT 1 FROM public.radar_change_events WHERE item_id=NEW.id AND "after"=NEW.data) INTO restored;
 END IF;
 secured:=public.technology_security_allowed(uid);
 IF TG_OP='INSERT' THEN
   IF NOT public.technology_explicit_quadrant(uid,NEW.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE='42501'; END IF;
 ELSE
   staff:=public.technology_explicit_quadrant(uid,OLD.data->>'quadrant') AND public.technology_explicit_quadrant(uid,NEW.data->>'quadrant');
   owner:=EXISTS(SELECT 1 FROM public.technology_access_state WHERE item_id=NEW.id AND owner_id=uid);
   IF NOT staff THEN
     IF NEW.sort IS DISTINCT FROM OLD.sort OR NEW.revision IS DISTINCT FROM OLD.revision THEN RAISE EXCEPTION 'metadata_only' USING ERRCODE='42501'; END IF;
     FOR k IN SELECT key FROM (SELECT jsonb_object_keys(old_data) key UNION SELECT jsonb_object_keys(NEW.data) key) keys
       WHERE old_data->key IS DISTINCT FROM NEW.data->key LOOP
       IF k='securityStatus' AND secured THEN CONTINUE; END IF;
       IF owner AND k=ANY(ARRAY['name','nameAr','tags','badge','badgeAr','description','descriptionAr','rationale','rationaleAr','recommendedAlternative','whenToUse','whenNotToUse','techChampion','teamsUsing','license','nextReviewDate','documentationUrl','adrUrl']) THEN CONTINUE; END IF;
       RAISE EXCEPTION 'technology_field_not_allowed: %',k USING ERRCODE='42501';
     END LOOP;
   END IF;
 END IF;
 IF NOT restored AND coalesce(NEW.data->>'securityStatus','') IS DISTINCT FROM coalesce(old_data->>'securityStatus','') AND NOT secured
 AND NOT (TG_OP='INSERT' AND coalesce(NEW.data->>'securityStatus','') IN ('','Pending review')) THEN
   RAISE EXCEPTION 'cybersecurity_approver_required' USING ERRCODE='42501';
 END IF;
 IF NOT restored AND (TG_OP='INSERT' OR coalesce(NEW.data->>'license','') IS DISTINCT FROM coalesce(old_data->>'license',''))
    AND coalesce(NEW.data->>'license','') NOT IN ('Commercial','Opensource') THEN RAISE EXCEPTION 'license_choice_required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
   -- Direct additions through the new patch/create wrapper record provenance; imports and restores never claim ownership.
   INSERT INTO public.technology_access_state(item_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
 END IF;
 IF NOT restored AND NEW.data->>'nextReviewDate' IS DISTINCT FROM old_data->>'nextReviewDate' THEN
   PERFORM public.technology_validate_review(NEW.id,nullif(NEW.data->>'nextReviewDate','')::date);
 END IF;
 RETURN NEW;
END $$;


--
-- Name: technology_metadata_allowed(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_metadata_allowed(_uid uuid, _id text, _quadrant text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT public.is_role_holder(_uid) AND (public.technology_explicit_quadrant(_uid,_quadrant) OR
 EXISTS(SELECT 1 FROM public.technology_access_state WHERE item_id=_id AND owner_id=_uid))
$$;


--
-- Name: technology_mutate_base(text, jsonb, integer, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_mutate_base(_op text, _item jsonb, _expected_revision integer, _reason text, _source text DEFAULT 'manage'::text) RETURNS jsonb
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

  -- History is derived below and never taken from the client, so its length is not the client's
  -- to break: validate the other fields here; the row guard checks the stored result.
  PERFORM public.radar_validate_item_fields(_item - 'history');

  SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
  IF COALESCE(_item->>'name', '') = '' OR length(_item->>'name') > 120 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF public.ring_rank(_item->>'ring') IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(_cats, '[]')) c WHERE c->>'id' = _item->>'quadrant') THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;

  IF _op = 'create' THEN
    _new := _item || jsonb_build_object('status', 'new', 'history', jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)));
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
  _new := _item || jsonb_build_object('status', _status, 'history', public.history_keep_latest(
    COALESCE(_cur.data->'history', '[]'::jsonb) || CASE WHEN _moved THEN jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)) ELSE '[]'::jsonb END));
  UPDATE public.radar_items SET data = _new, updated_at = now() WHERE id = _id RETURNING revision INTO _rev;
  RETURN jsonb_build_object('id', _id, 'operation', _op, 'revision', _rev, 'item', _new);
END $$;


--
-- Name: technology_owner_set(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_owner_set(_item text, _owner uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _owner IS NOT NULL AND NOT public.is_role_holder(_owner) THEN RAISE EXCEPTION 'invalid_user'; END IF;
 INSERT INTO public.technology_access_state(item_id,owner_id,assigned_by,assigned_at) VALUES(_item,_owner,auth.uid(),now())
 ON CONFLICT(item_id) DO UPDATE SET owner_id=excluded.owner_id,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at;
 UPDATE public.technology_stewardship SET owner_user_id=_owner WHERE item_id=_item;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'technology.owner_set',_item,coalesce(_owner::text,'unassigned'));
END $$;


--
-- Name: technology_patch(text, jsonb, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_patch(_item text, _patch jsonb, _revision integer, _reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r public.radar_items; d jsonb; k text; moved boolean; note text:=left(trim(coalesce(_reason,'')),300);
BEGIN
 IF NOT public.is_role_holder(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 PERFORM public.feature_require_operation('tech_detail');
 IF jsonb_typeof(_patch) IS DISTINCT FROM 'object' OR octet_length(_patch::text)>65536 THEN RAISE EXCEPTION 'invalid_patch'; END IF;
 SELECT * INTO r FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _revision IS NULL OR _revision<>r.revision THEN RAISE EXCEPTION 'stale_revision'; END IF;
 FOR k IN SELECT jsonb_object_keys(_patch) LOOP
   IF k=ANY(ARRAY['id','status','history']) THEN RAISE EXCEPTION 'protected_field'; END IF;
 END LOOP;
 d:=r.data||_patch;
 moved:=d->>'ring' IS DISTINCT FROM r.data->>'ring' OR d->>'quadrant' IS DISTINCT FROM r.data->>'quadrant';
 IF moved THEN
   IF length(note)<3 THEN RAISE EXCEPTION 'reason_required'; END IF;
   d:=d-'pos';
   d:=d||jsonb_build_object('status',CASE WHEN d->>'ring' IS DISTINCT FROM r.data->>'ring' THEN CASE WHEN public.ring_rank(d->>'ring')<public.ring_rank(r.data->>'ring') THEN 'moved-in' ELSE 'moved-out' END ELSE r.data->>'status' END,
   'history',coalesce(r.data->'history','[]')||jsonb_build_array(jsonb_build_object('date',current_date,'ring',d->>'ring','note',note,'noteAr',note)));
 END IF;
 IF public.ring_rank(d->>'ring') IS NULL OR coalesce(d->>'name','')='' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements((SELECT value FROM public.radar_config WHERE key='categories')) c WHERE c->>'id'=d->>'quadrant') THEN RAISE EXCEPTION 'invalid_item'; END IF;
 PERFORM set_config('radar.source','modal',true); PERFORM set_config('radar.reason',note,true);
 UPDATE public.radar_items SET data=d,updated_at=now() WHERE id=_item RETURNING * INTO r;
 RETURN jsonb_build_object('revision',r.revision,'item',r.data);
END $$;


--
-- Name: technology_policy_status(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_policy_status() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid:=auth.uid(); q text[]; entries jsonb;
BEGIN
 IF uid IS NULL OR NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 SELECT coalesce(array_agg(c->>'id'),'{}') INTO q FROM jsonb_array_elements(coalesce((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c
 WHERE public.technology_explicit_quadrant(uid,c->>'id');
 SELECT coalesce(jsonb_agg(jsonb_build_object('itemId',r.id,
 'metadata',public.technology_metadata_allowed(uid,r.id,r.data->>'quadrant'),
 'cybersecurity',public.technology_security_allowed(uid),
 'move',public.technology_explicit_quadrant(uid,r.data->>'quadrant'),
 'delete',public.technology_explicit_quadrant(uid,r.data->>'quadrant'),
 'quadrants',q,'baseline',public.technology_review_baseline(r.id),
 'reviewLimit',(public.technology_review_baseline(r.id)+interval '6 months')::date,
 'ownerId',CASE WHEN public.is_active_admin(uid) OR s.owner_id=uid THEN s.owner_id ELSE NULL END)),'[]') INTO entries
 FROM public.radar_items r LEFT JOIN public.technology_access_state s ON s.item_id=r.id;
 RETURN jsonb_build_object('installed',true,'items',entries,'createQuadrants',q);
END $$;


--
-- Name: technology_request_apply(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_request_apply(_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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
END $$;


--
-- Name: technology_requests_defaults(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_requests_defaults() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE p public.governance_policy;
BEGIN
 SELECT * INTO p FROM public.governance_policy WHERE id;
 IF TG_OP='INSERT' THEN
  NEW.stage:='triage'; NEW.revision:=1; NEW.round:=1; NEW.published_at:=NULL; NEW.published_by:=NULL; NEW.decided_at:=NULL;
  NEW.financial_required:=coalesce(p.financial_default,false);
  NEW.stage_due_at:=now()+make_interval(days=>coalesce((p.sla_days->>'triage')::int,2));
 ELSE
  NEW.revision:=OLD.revision+1;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: technology_requests_move_reason(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_requests_move_reason() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.kind <> 'move' THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL AND (auth.role() = 'service_role' OR session_user = 'postgres') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.payload->>'reason') IS NOT DISTINCT FROM (OLD.payload->>'reason') THEN RETURN NEW; END IF;
  IF NOT public.move_reason_ok(NEW.payload->>'reason') THEN
    RAISE EXCEPTION 'move_reason_too_short' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: technology_requests_notify_cyber(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_requests_notify_cyber() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE who uuid[]; k text;
BEGIN
  IF NEW.kind NOT IN ('add', 'move') OR NEW.payload->>'ring' IS DISTINCT FROM 'adopt'
     OR NEW.status NOT IN ('pending', 'needs_info', 'approved') OR NEW.published_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.payload->>'ring' IS NOT DISTINCT FROM 'adopt' THEN RETURN NEW; END IF;
  SELECT array_agg(u) INTO who FROM unnest(public.cyber_approver_ids()) u WHERE u IS DISTINCT FROM NEW.user_id;
  IF who IS NULL OR cardinality(who) = 0 THEN RETURN NEW; END IF;
  k := 'adopt-request:' || NEW.id;
  PERFORM public.notify_users(who, k, 'request_stage', NEW.item_id,
    'Cybersecurity clearance needed for Adopt: ' || left(coalesce(NEW.payload->>'name', ''), 120), '');
  UPDATE public.notifications SET request_id = NEW.id WHERE dedupe_key = k AND request_id IS NULL;
  RETURN NEW;
END $$;


--
-- Name: technology_requests_sla_freeze(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_requests_sla_freeze() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s text := public.request_track_stage(NEW); t public.request_tracking_settings;
BEGIN
 -- Freeze only on a real stage change. An edit inside the same stage keeps what was stored,
 -- including nothing for requests that predate this migration (their dates stay computed).
 IF TG_OP = 'UPDATE' AND s IS NOT DISTINCT FROM public.request_track_stage(OLD) THEN
  NEW.sla_stage := OLD.sla_stage; NEW.sla_entered_at := OLD.sla_entered_at;
  NEW.sla_due_at := OLD.sla_due_at; NEW.sla_decision_due_at := OLD.sla_decision_due_at;
  RETURN NEW;
 END IF;
 SELECT * INTO t FROM public.request_tracking_settings WHERE id;
 NEW.sla_stage := s;
 NEW.sla_entered_at := now();
 NEW.sla_due_at := CASE s
   WHEN 'submitted' THEN public.add_working_days(now(), coalesce(t.sla_submitted, 5))
   WHEN 'in_review' THEN public.add_working_days(now(), coalesce(t.sla_in_review, 10))
   WHEN 'committee' THEN public.add_working_days(now(), coalesce(t.sla_committee, 10)) END;
 NEW.sla_decision_due_at := CASE s
   WHEN 'submitted' THEN public.add_working_days(now(), coalesce(t.sla_submitted, 5) + coalesce(t.sla_in_review, 10))
   ELSE NEW.sla_due_at END;
 RETURN NEW;
END $$;


--
-- Name: technology_review_baseline(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_review_baseline(_item text) RETURNS date
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT coalesce((SELECT last_reviewed FROM public.technology_stewardship WHERE item_id=_item),
 (SELECT created_on FROM public.technology_access_state WHERE item_id=_item))
$$;


--
-- Name: technology_review_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_review_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE changed boolean; previous_owner uuid;
BEGIN
 IF auth.uid() IS NOT NULL AND NOT public.technology_metadata_allowed(auth.uid(),NEW.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=NEW.item_id)) THEN
   RAISE EXCEPTION 'technology_not_authorized' USING ERRCODE='42501';
 END IF;
 IF TG_TABLE_NAME='technology_stewardship' THEN
   previous_owner:=CASE WHEN TG_OP='UPDATE' THEN OLD.owner_user_id ELSE NULL END;
   IF NEW.owner_user_id IS DISTINCT FROM previous_owner AND auth.uid() IS NOT NULL AND NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'owner_assignment_admin_only' USING ERRCODE='42501'; END IF;
   IF NEW.owner_user_id IS DISTINCT FROM previous_owner AND NEW.owner_user_id IS DISTINCT FROM (SELECT owner_id FROM public.technology_access_state WHERE item_id=NEW.item_id) THEN RAISE EXCEPTION 'use_technology_owner_assignment'; END IF;
   IF NEW.last_reviewed IS DISTINCT FROM (CASE WHEN TG_OP='UPDATE' THEN OLD.last_reviewed ELSE NULL END) THEN
     IF NOT EXISTS(SELECT 1 FROM public.technology_review_receipts WHERE item_id=NEW.item_id AND actor=auth.uid() AND transaction_id=txid_current() AND completed_on=NEW.last_reviewed) THEN RAISE EXCEPTION 'invalid_review_completion'; END IF;
   END IF;
   changed:=TG_OP='INSERT';
   IF TG_OP='UPDATE' THEN changed:=NEW.next_review IS DISTINCT FROM OLD.next_review OR NEW.last_reviewed IS DISTINCT FROM OLD.last_reviewed; END IF;
   IF changed AND NOT (TG_OP='INSERT' AND NEW.last_reviewed IS NULL AND NEW.next_review::text IS NOT DISTINCT FROM (SELECT nullif(data->>'nextReviewDate','') FROM public.radar_items WHERE id=NEW.item_id)) THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review,NEW.last_reviewed); END IF;
 ELSE
   changed:=TG_OP='INSERT';
   IF TG_OP='UPDATE' THEN changed:=NEW.next_review_date IS DISTINCT FROM OLD.next_review_date OR NEW.item_id IS DISTINCT FROM OLD.item_id; END IF;
   IF changed THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review_date); END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: technology_security_allowed(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_security_allowed(_uid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR public.is_cyber_approver(_uid)) $$;


--
-- Name: technology_validate_review(text, date, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_validate_review(_item text, _date date, _completed date DEFAULT NULL::date) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE base date:=coalesce(_completed,public.technology_review_baseline(_item));
BEGIN
 IF _date IS NULL THEN RETURN; END IF;
 IF base > current_date THEN RAISE EXCEPTION 'invalid_review_baseline'; END IF;
 IF base IS NULL THEN RAISE EXCEPTION 'review_baseline_missing' USING ERRCODE='23514'; END IF;
 IF _date > (base+interval '6 months')::date THEN RAISE EXCEPTION 'review_exceeds_six_months' USING ERRCODE='23514'; END IF;
END $$;


--
-- Name: ticket_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ticket_queue (
    id bigint NOT NULL,
    event text NOT NULL,
    source_ref text NOT NULL,
    item_id text,
    summary jsonb NOT NULL,
    provider text,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone,
    claimed_until timestamp with time zone,
    last_error text,
    ticket_key text,
    ticket_url text,
    ticket_status text,
    status_checked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    CONSTRAINT ticket_queue_attempts_check CHECK (((attempts >= 0) AND (attempts <= 5))),
    CONSTRAINT ticket_queue_event_check CHECK ((event = ANY (ARRAY['committee_approved'::text, 'committee_rejected'::text, 'committee_changes_requested'::text, 'ring_hold'::text]))),
    CONSTRAINT ticket_queue_item_id_check CHECK ((char_length(item_id) <= 200)),
    CONSTRAINT ticket_queue_last_error_check CHECK ((char_length(last_error) <= 200)),
    CONSTRAINT ticket_queue_provider_check CHECK ((provider = ANY (ARRAY['jira'::text, 'azure_devops'::text]))),
    CONSTRAINT ticket_queue_source_ref_check CHECK (((char_length(source_ref) >= 1) AND (char_length(source_ref) <= 80))),
    CONSTRAINT ticket_queue_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'failed'::text, 'sent'::text, 'dead'::text, 'discarded'::text]))),
    CONSTRAINT ticket_queue_summary_check CHECK (((jsonb_typeof(summary) = 'object'::text) AND (pg_column_size(summary) < 8000))),
    CONSTRAINT ticket_queue_ticket_key_check CHECK ((char_length(ticket_key) <= 100)),
    CONSTRAINT ticket_queue_ticket_status_check CHECK ((char_length(ticket_status) <= 60)),
    CONSTRAINT ticket_queue_ticket_url_check CHECK (((ticket_url ~ '^https://'::text) AND (char_length(ticket_url) <= 500)))
);


--
-- Name: ticket_claim_batch(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_claim_batch(_limit integer DEFAULT 10) RETURNS SETOF public.ticket_queue
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE c public.ticket_connector;
BEGIN
  SELECT * INTO c FROM public.ticket_connector WHERE id = 1;
  IF NOT FOUND OR NOT (c.enabled AND c.delivery_released AND c.test_status = 'ok')
     OR NOT public.feature_allowed('ticketing', NULL::uuid) THEN
    RETURN;
  END IF;
  RETURN QUERY
  UPDATE public.ticket_queue q SET claimed_until = now() + interval '2 minutes', provider = c.provider
  FROM (SELECT t.id FROM public.ticket_queue t
        WHERE t.status IN ('pending', 'failed') AND t.attempts < 5
          AND coalesce(t.next_attempt_at, '-infinity') <= now()
          AND coalesce(t.claimed_until, '-infinity') < now()
        ORDER BY t.id LIMIT least(greatest(coalesce(_limit, 10), 1), 50)
        FOR UPDATE SKIP LOCKED) s
  WHERE q.id = s.id
  RETURNING q.*;
END $$;


--
-- Name: ticket_connector_save(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_connector_save(_p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE c public.ticket_connector; n public.ticket_connector; ev text[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key = 'settings'), false)
     AND coalesce(auth.jwt()->>'aal', '') <> 'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_allowed('ticketing', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(_p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_settings'; END IF;
  SELECT * INTO c FROM public.ticket_connector WHERE id = 1 FOR UPDATE;
  n := c;
  n.provider := nullif(_p->>'provider', '');
  n.jira_site := lower(nullif(btrim(coalesce(_p->>'jira_site', '')), ''));
  n.jira_project := upper(nullif(btrim(coalesce(_p->>'jira_project', '')), ''));
  n.jira_issue_type := nullif(btrim(coalesce(_p->>'jira_issue_type', '')), '');
  n.azdo_org := nullif(btrim(coalesce(_p->>'azdo_org', '')), '');
  n.azdo_project := nullif(btrim(coalesce(_p->>'azdo_project', '')), '');
  n.azdo_work_item_type := nullif(btrim(coalesce(_p->>'azdo_work_item_type', '')), '');
  IF jsonb_typeof(_p->'events') = 'array' THEN
    SELECT coalesce(array_agg(DISTINCT e ORDER BY e), '{}') INTO ev FROM jsonb_array_elements_text(_p->'events') e;
    n.events := ev;
  END IF;
  IF (n.provider, n.jira_site, n.jira_project, n.jira_issue_type, n.azdo_org, n.azdo_project, n.azdo_work_item_type)
     IS DISTINCT FROM (c.provider, c.jira_site, c.jira_project, c.jira_issue_type, c.azdo_org, c.azdo_project, c.azdo_work_item_type) THEN
    n.test_status := 'untested'; n.last_test_at := NULL; n.last_error := NULL;
  END IF;
  n.enabled := coalesce((_p->>'enabled')::boolean, false);
  IF n.enabled AND n.test_status <> 'ok' THEN RAISE EXCEPTION 'test_required'; END IF;
  UPDATE public.ticket_connector SET provider = n.provider, jira_site = n.jira_site, jira_project = n.jira_project,
    jira_issue_type = n.jira_issue_type, azdo_org = n.azdo_org, azdo_project = n.azdo_project,
    azdo_work_item_type = n.azdo_work_item_type, events = n.events, enabled = n.enabled,
    test_status = n.test_status, last_test_at = n.last_test_at, last_error = n.last_error,
    updated_at = now(), updated_by = auth.uid()
  WHERE id = 1;
  PERFORM public.audit_record(auth.uid(), 'ticket.connector_save', 'ticket_connector', 'success',
    coalesce(n.provider, 'none') || ' enabled=' || n.enabled || ' events=' || array_to_string(n.events, ','));
  RETURN (SELECT to_jsonb(t) - 'updated_by' FROM public.ticket_connector t WHERE id = 1);
END $$;


--
-- Name: ticket_connector_test_result(uuid, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_connector_test_result(_actor uuid, _ok boolean, _error text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE err text := left(nullif(regexp_replace(coalesce(_error, ''), '[^A-Za-z0-9_:.-]', '', 'g'), ''), 200);
BEGIN
  IF _actor IS NULL OR NOT public.is_active_admin(_actor) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  UPDATE public.ticket_connector SET test_status = CASE WHEN _ok THEN 'ok' ELSE 'failed' END,
    -- A failing test switches the connector off: it may only run after a passing test.
    enabled = enabled AND _ok,
    last_test_at = now(), last_error = CASE WHEN _ok THEN NULL ELSE coalesce(err, 'error') END,
    updated_at = now(), updated_by = _actor
  WHERE id = 1;
  PERFORM public.audit_record(_actor, 'ticket.connector_test', 'ticket_connector', CASE WHEN _ok THEN 'success' ELSE 'failed' END,
    coalesce(err, 'ok'));
  RETURN CASE WHEN _ok THEN 'ok' ELSE 'failed' END;
END $$;


--
-- Name: ticket_discard(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_discard(_id bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_allowed('ticketing', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
  UPDATE public.ticket_queue SET status = 'discarded', claimed_until = NULL, next_attempt_at = NULL
  WHERE id = _id AND status IN ('pending', 'failed', 'dead');
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM public.audit_record(auth.uid(), 'ticket.discard', 'ticket_queue:' || _id, 'success', 'rows=' || n);
  RETURN n > 0;
END $$;


--
-- Name: ticket_on_gov_decision(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_on_gov_decision() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE ev text; it public.gov_items; nm text;
BEGIN
  ev := CASE NEW.outcome
    WHEN 'approved' THEN 'committee_approved'
    WHEN 'approved_with_conditions' THEN 'committee_approved'
    WHEN 'rejected' THEN 'committee_rejected'
    WHEN 'changes_requested' THEN 'committee_changes_requested' END;
  IF ev IS NULL OR NOT public.ticket_wants(ev) THEN RETURN NULL; END IF;
  BEGIN
    SELECT * INTO it FROM public.gov_items WHERE id = NEW.item_id;
    SELECT left(coalesce(r.data->>'name', it.title), 150) INTO nm
      FROM (SELECT 1) one LEFT JOIN public.radar_items r ON r.id = it.technology_id;
    -- Decision text only when the committee marked it public; never votes or people.
    INSERT INTO public.ticket_queue (event, source_ref, item_id, summary)
    VALUES (ev, 'gov_decision:' || NEW.id, nullif(it.technology_id, ''), jsonb_strip_nulls(jsonb_build_object(
      'name', nm,
      'outcome', NEW.outcome,
      'ref', it.ref,
      'proposedRing', nullif(it.proposed_ring, ''),
      'decision', CASE WHEN NEW.is_public THEN left(NEW.decision, 2000) END,
      'conditions', CASE WHEN NEW.is_public AND NEW.outcome = 'approved_with_conditions' THEN left(NEW.conditions, 1000) END,
      'conditionExpires', CASE WHEN NEW.is_public THEN NEW.condition_expires END,
      'decidedAt', NEW.decided_at)))
    ON CONFLICT ON CONSTRAINT ticket_queue_once DO NOTHING;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'ticket enqueue skipped (%)', SQLSTATE;
  END;
  RETURN NULL;
END $$;


--
-- Name: ticket_on_ring_hold(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_on_ring_hold() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.after->>'ring' IS DISTINCT FROM 'hold' OR coalesce(NEW.before->>'ring', '') = 'hold'
     OR NEW.operation = 'delete' OR NOT public.ticket_wants('ring_hold') THEN
    RETURN NULL;
  END IF;
  BEGIN
    INSERT INTO public.ticket_queue (event, source_ref, item_id, summary)
    VALUES ('ring_hold', 'change_event:' || NEW.id, NEW.item_id, jsonb_strip_nulls(jsonb_build_object(
      'name', left(coalesce(NEW.after->>'name', NEW.item_id), 150),
      'fromRing', CASE WHEN NEW.before->>'ring' IN ('adopt', 'trial', 'assess') THEN NEW.before->>'ring' END,
      'toRing', 'hold',
      'reason', left(nullif(btrim(coalesce(NEW.reason, '')), ''), 1000),
      'decidedAt', NEW.created_at)))
    ON CONFLICT ON CONSTRAINT ticket_queue_once DO NOTHING;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'ticket enqueue skipped (%)', SQLSTATE;
  END;
  RETURN NULL;
END $$;


--
-- Name: ticket_record_result(bigint, boolean, text, text, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_record_result(_id bigint, _ok boolean, _error text, _key text, _url text, _status text, _retry_seconds integer DEFAULT NULL::integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE q public.ticket_queue; st text; err text;
BEGIN
  SELECT * INTO q FROM public.ticket_queue WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF q.status IN ('sent', 'dead', 'discarded') THEN RETURN q.status; END IF;
  IF _ok THEN
    st := 'sent';
    UPDATE public.ticket_queue SET status = st, attempts = least(attempts + 1, 5),
      ticket_key = left(nullif(btrim(coalesce(_key, '')), ''), 100),
      ticket_url = CASE WHEN _url ~ '^https://' AND char_length(_url) <= 500 THEN _url END,
      ticket_status = left(nullif(btrim(coalesce(_status, '')), ''), 60),
      sent_at = now(), status_checked_at = now(), last_error = NULL, claimed_until = NULL, next_attempt_at = NULL
    WHERE id = _id;
  ELSE
    err := left(nullif(regexp_replace(coalesce(_error, ''), '[^A-Za-z0-9_:.-]', '', 'g'), ''), 200);
    st := CASE WHEN q.attempts + 1 >= 5 THEN 'dead' ELSE 'failed' END;
    UPDATE public.ticket_queue SET status = st, attempts = q.attempts + 1, last_error = coalesce(err, 'error'),
      claimed_until = NULL,
      next_attempt_at = CASE WHEN st = 'failed' THEN now() + make_interval(secs =>
        greatest(60, least(coalesce(_retry_seconds, (60 * power(2, q.attempts))::int), 86400))) END
    WHERE id = _id;
  END IF;
  PERFORM public.audit_record(NULL, 'ticket.' || st, 'ticket_queue:' || _id,
    CASE WHEN _ok THEN 'success' ELSE 'failed' END,
    q.event || ' ' || coalesce(q.provider, '-') || ' ' || coalesce(left(_key, 100), err, 'error'));
  RETURN st;
END $$;


--
-- Name: ticket_retry(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_retry(_id bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_allowed('ticketing', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
  UPDATE public.ticket_queue SET status = 'pending', attempts = 0, next_attempt_at = NULL, claimed_until = NULL, last_error = NULL
  WHERE id = _id AND status IN ('dead', 'failed');
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM public.audit_record(auth.uid(), 'ticket.retry', 'ticket_queue:' || _id, 'success', 'rows=' || n);
  RETURN n > 0;
END $$;


--
-- Name: ticket_set_status(bigint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_set_status(_id bigint, _status text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  UPDATE public.ticket_queue SET ticket_status = coalesce(left(nullif(btrim(coalesce(_status, '')), ''), 60), ticket_status),
    status_checked_at = now()
  WHERE id = _id AND status = 'sent'
$$;


--
-- Name: ticket_status_due(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_status_due(_limit integer DEFAULT 20) RETURNS TABLE(id bigint, provider text, ticket_key text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT q.id, q.provider, q.ticket_key FROM public.ticket_queue q
  WHERE q.status = 'sent' AND q.ticket_key IS NOT NULL AND q.sent_at > now() - interval '90 days'
    AND coalesce(q.status_checked_at, '-infinity') < now() - interval '1 hour'
    AND EXISTS (SELECT 1 FROM public.ticket_connector c WHERE c.id = 1 AND c.enabled AND c.delivery_released AND c.provider = q.provider)
  ORDER BY q.status_checked_at NULLS FIRST LIMIT least(greatest(coalesce(_limit, 20), 1), 50)
$$;


--
-- Name: ticket_wants(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_wants(_event text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT coalesce((SELECT c.enabled AND _event = ANY (c.events) FROM public.ticket_connector c WHERE c.id = 1), false)
     AND public.feature_allowed('ticketing', NULL::uuid)
$$;


--
-- Name: unmet_search_dismiss(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.unmet_search_dismiss(_query text, _reason text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE q text := public.search_query_normalize(_query); why text := nullif(btrim(coalesce(_reason,'')),'');
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF q IS NULL THEN RAISE EXCEPTION 'invalid_query'; END IF;
 IF why IS NOT NULL AND length(why) > 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 INSERT INTO public.radar_search_miss_dismissals(query_norm,dismissed_by,reason) VALUES (q,auth.uid(),why)
 ON CONFLICT (query_norm) DO NOTHING;
 PERFORM public.audit_record(auth.uid(),'search.dismiss','unmet_searches','success',left('query: '||q||coalesce(' — '||why,''),1000));
END $$;


--
-- Name: unmet_search_restore(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.unmet_search_restore(_query text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE q text := public.search_query_normalize(_query);
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF q IS NULL THEN RAISE EXCEPTION 'invalid_query'; END IF;
 DELETE FROM public.radar_search_miss_dismissals WHERE query_norm=q;
 PERFORM public.audit_record(auth.uid(),'search.restore','unmet_searches','success',left('query: '||q,1000));
END $$;


--
-- Name: unmet_searches_report(integer, boolean, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.unmet_searches_report(_days integer, _show_all boolean DEFAULT false, _include_dismissed boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE result jsonb; min_visitors integer := CASE WHEN coalesce(_show_all,false) THEN 1 ELSE 2 END;
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _days IS NULL OR _days NOT IN (7,30,90) THEN RAISE EXCEPTION 'invalid_period'; END IF;
 WITH agg AS (
  SELECT m.query_norm AS q, sum(m.hits)::int AS searches, count(DISTINCT (m.day, m.visitor))::int AS visitors,
   max(m.last_at) AS last_at, (d.query_norm IS NOT NULL) AS dismissed
  FROM public.radar_search_misses m LEFT JOIN public.radar_search_miss_dismissals d ON d.query_norm=m.query_norm
  WHERE m.day > (now() AT TIME ZONE 'utc')::date - _days
  GROUP BY m.query_norm, d.query_norm
 ), shown AS (
  SELECT * FROM agg WHERE visitors >= min_visitors AND (coalesce(_include_dismissed,false) OR NOT dismissed)
  ORDER BY visitors DESC, searches DESC, q LIMIT 500
 )
 SELECT jsonb_build_object(
  'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('query',q,'searches',searches,'visitors',visitors,'lastSearched',last_at,'dismissed',dismissed) ORDER BY visitors DESC, searches DESC, q) FROM shown),'[]'::jsonb),
  'total', (SELECT count(*) FROM agg WHERE visitors >= 2 AND NOT dismissed),
  'suppressed', (SELECT count(*) FROM agg WHERE visitors < min_visitors AND NOT dismissed),
  'dismissed', (SELECT count(*) FROM agg WHERE dismissed)) INTO result;
 RETURN result;
END $$;


--
-- Name: usage_alias_remove(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_alias_remove(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.usage_require(false); _a text;
BEGIN
  DELETE FROM public.usage_aliases WHERE id = _id RETURNING ecosystem || ':' || alias INTO _a;
  IF _a IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.alias_removed', _id::text, left(_a, 240));
END $$;


--
-- Name: usage_alias_save(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_alias_save(_item_id text, _ecosystem text, _alias text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.usage_require(false); _id uuid; _a text := lower(btrim(coalesce(_alias, '')));
BEGIN
  IF _item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item_id) THEN
    RAISE EXCEPTION 'unknown_technology' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.usage_aliases(item_id, ecosystem, alias, created_by)
  VALUES (_item_id, coalesce(nullif(_ecosystem, ''), 'any'), _a, uid)
  ON CONFLICT (ecosystem, alias) DO UPDATE SET item_id = EXCLUDED.item_id
  RETURNING id INTO _id;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.alias_saved', coalesce(_item_id, '(ignored)'), left(coalesce(nullif(_ecosystem, ''), 'any') || ':' || _a, 240));
  RETURN _id;
END $$;


--
-- Name: usage_lease_check(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_lease_check(_org_id uuid, _lease uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- The fence: only the current, unexpired lease holder may write. FOR UPDATE serialises writers.
  PERFORM 1 FROM public.usage_orgs
   WHERE id = _org_id AND lease_token = _lease AND lease_until > now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lease_lost' USING ERRCODE = '55P03'; END IF;
END $$;


--
-- Name: usage_norm(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_norm(_s text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT regexp_replace(lower(coalesce(_s, '')), '[^a-z0-9]+', '', 'g') $$;


--
-- Name: usage_org_remove(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_org_remove(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.usage_require(true); _org text;
BEGIN
  DELETE FROM public.usage_orgs WHERE id = _id RETURNING org INTO _org;
  IF _org IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.org_removed', _org, 'repositories and findings deleted');
END $$;


--
-- Name: usage_org_save(text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_org_save(_org text, _token_secret text, _enabled boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.usage_require(true); _id uuid;
BEGIN
  INSERT INTO public.usage_orgs(org, token_secret, enabled, created_by, scan_requested)
  VALUES (_org, coalesce(nullif(_token_secret, ''), 'USAGE_GITHUB_TOKEN'), coalesce(_enabled, true), uid, true)
  ON CONFLICT ((lower(org))) DO UPDATE
    SET token_secret = EXCLUDED.token_secret, enabled = EXCLUDED.enabled
  RETURNING id INTO _id;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.org_saved', _org, format('secret=%s enabled=%s', coalesce(nullif(_token_secret, ''), 'USAGE_GITHUB_TOKEN'), coalesce(_enabled, true)));
  RETURN _id;
END $$;


--
-- Name: usage_report(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_report() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.usage_require(false); _admin boolean; _out jsonb;
BEGIN
  _admin := public.is_active_admin(uid);
  WITH pk AS (
    SELECT f.ecosystem, f.package, r.id AS repo_id, o.org || '/' || r.name AS repo
    FROM public.usage_findings f
    JOIN public.usage_repos r ON r.id = f.repo_id
    JOIN public.usage_orgs o ON o.id = r.org_id
    GROUP BY 1, 2, 3, 4
  ), items AS (
    SELECT i.id, i.data->>'name' AS name, i.data->>'ring' AS ring, i.data->>'quadrant' AS quadrant,
           public.usage_norm(i.data->>'name') AS norm
    FROM public.radar_items i
  ), alias_hit AS (
    -- Longest matching alias wins; exact beats prefix of equal length.
    SELECT DISTINCT ON (pk.ecosystem, pk.package, pk.repo_id)
           pk.ecosystem, pk.package, pk.repo_id, pk.repo, a.item_id, true AS via_alias
    FROM pk JOIN public.usage_aliases a
      ON (a.ecosystem = 'any' OR a.ecosystem = pk.ecosystem)
     AND (a.alias = pk.package
          OR (right(a.alias, 1) = '*' AND starts_with(pk.package, left(a.alias, -1))))
    ORDER BY pk.ecosystem, pk.package, pk.repo_id, (right(a.alias, 1) = '*'), length(a.alias) DESC
  ), name_hit AS (
    SELECT pk.ecosystem, pk.package, pk.repo_id, pk.repo, it.id AS item_id, false AS via_alias
    FROM pk JOIN items it ON it.norm <> '' AND it.norm = public.usage_norm(pk.package)
    WHERE NOT EXISTS (SELECT 1 FROM alias_hit h
                      WHERE h.ecosystem = pk.ecosystem AND h.package = pk.package AND h.repo_id = pk.repo_id)
  ), hits AS (
    SELECT * FROM alias_hit UNION ALL SELECT * FROM name_hit
  ), per_item AS (
    SELECT h.item_id, count(DISTINCT h.repo_id) AS repo_count,
           jsonb_agg(DISTINCT jsonb_build_object('repo', h.repo, 'ecosystem', h.ecosystem, 'package', h.package)) AS uses
    FROM hits h WHERE h.item_id IS NOT NULL GROUP BY h.item_id
  ), unmatched AS (
    SELECT pk.ecosystem, pk.package, count(DISTINCT pk.repo_id) AS repo_count,
           (array_agg(DISTINCT pk.repo ORDER BY pk.repo))[1:5] AS sample
    FROM pk
    WHERE NOT EXISTS (SELECT 1 FROM hits h
                      WHERE h.ecosystem = pk.ecosystem AND h.package = pk.package AND h.repo_id = pk.repo_id)
    GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'technologies', coalesce((
      SELECT jsonb_agg(jsonb_build_object('item_id', it.id, 'name', it.name, 'ring', it.ring,
               'quadrant', it.quadrant, 'repo_count', coalesce(p.repo_count, 0), 'uses', coalesce(p.uses, '[]'::jsonb))
             ORDER BY coalesce(p.repo_count, 0) DESC, it.name)
      FROM items it LEFT JOIN per_item p ON p.item_id = it.id), '[]'::jsonb),
    'missing', coalesce((
      SELECT jsonb_agg(jsonb_build_object('ecosystem', u.ecosystem, 'package', u.package,
               'repo_count', u.repo_count, 'sample', to_jsonb(u.sample)) ORDER BY u.repo_count DESC, u.package)
      FROM (SELECT * FROM unmatched ORDER BY repo_count DESC, package LIMIT 300) u), '[]'::jsonb),
    'missing_total', (SELECT count(*) FROM unmatched),
    'aliases', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'item_id', a.item_id, 'ecosystem', a.ecosystem,
               'alias', a.alias, 'created_at', a.created_at) ORDER BY a.alias)
      FROM public.usage_aliases a), '[]'::jsonb),
    'orgs', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'org', o.org,
               'token_secret', CASE WHEN _admin THEN o.token_secret END,
               'enabled', o.enabled, 'last_scan_at', o.last_scan_at, 'last_status', o.last_status,
               'last_error', CASE WHEN _admin THEN o.last_error END, 'scan_requested', o.scan_requested,
               'scanning', coalesce(o.lease_until > now(), false),
               'repo_count', (SELECT count(*) FROM public.usage_repos r WHERE r.org_id = o.id)) ORDER BY o.org)
      FROM public.usage_orgs o), '[]'::jsonb),
    'is_admin', _admin
  ) INTO _out;
  RETURN _out;
END $$;


--
-- Name: usage_require(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_require(_admin boolean) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.feature_allowed('usage_discovery', uid) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF (_admin AND NOT public.is_active_admin(uid)) OR (NOT _admin AND NOT public.can_edit_items(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN uid;
END $$;


--
-- Name: usage_scan_claim(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_scan_claim(_lease_seconds integer DEFAULT 300) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE o public.usage_orgs;
BEGIN
  IF NOT public.feature_enabled('usage_discovery') THEN RETURN NULL; END IF;
  UPDATE public.usage_orgs u
     SET lease_token = gen_random_uuid(),
         lease_until = now() + make_interval(secs => greatest(30, least(coalesce(_lease_seconds, 300), 900)))
   WHERE u.id = (
     SELECT id FROM public.usage_orgs
      WHERE enabled AND (lease_until IS NULL OR lease_until < now())
        AND (scan_requested OR last_status IS DISTINCT FROM 'complete'
             OR last_scan_at < now() - interval '20 hours')
        -- A failed org (bad token, missing org) waits an hour unless an admin asks again.
        AND (scan_requested OR last_status IS DISTINCT FROM 'failed'
             OR last_attempt_at < now() - interval '1 hour')
      ORDER BY scan_requested DESC, last_scan_at NULLS FIRST, org
      LIMIT 1 FOR UPDATE SKIP LOCKED)
  RETURNING u.* INTO o;
  IF o.id IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('org_id', o.id, 'org', o.org, 'token_secret', o.token_secret,
    'lease', o.lease_token,
    'known', coalesce((SELECT jsonb_object_agg(r.name, r.pushed_at) FROM public.usage_repos r WHERE r.org_id = o.id), '{}'::jsonb));
END $$;


--
-- Name: usage_scan_finish(uuid, uuid, text, text, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_scan_finish(_org_id uuid, _lease uuid, _status text, _error text, _seen text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _removed int := 0;
BEGIN
  PERFORM public.usage_lease_check(_org_id, _lease);
  IF _status NOT IN ('complete', 'partial', 'failed') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF _status = 'complete' THEN
    DELETE FROM public.usage_repos WHERE org_id = _org_id AND NOT (name = ANY (coalesce(_seen, '{}')));
    GET DIAGNOSTICS _removed = ROW_COUNT;
  END IF;
  UPDATE public.usage_orgs
     SET lease_token = NULL, lease_until = NULL, last_status = _status,
         last_error = CASE WHEN _status = 'complete' THEN NULL ELSE left(_error, 200) END,
         last_scan_at = CASE WHEN _status = 'complete' THEN now() ELSE last_scan_at END,
         last_attempt_at = now(),
         scan_requested = CASE WHEN _status = 'partial' THEN scan_requested ELSE false END
   WHERE id = _org_id;
  RETURN jsonb_build_object('removed', _removed);
END $$;


--
-- Name: usage_scan_request(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_scan_request(_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid := public.usage_require(true); _org text;
BEGIN
  UPDATE public.usage_orgs SET scan_requested = true WHERE id = _id RETURNING org INTO _org;
  IF _org IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.scan_requested', _org, NULL);
END $$;


--
-- Name: usage_scan_store_repo(uuid, uuid, jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usage_scan_store_repo(_org_id uuid, _lease uuid, _repo jsonb, _findings jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _rid bigint; _n int;
BEGIN
  PERFORM public.usage_lease_check(_org_id, _lease);
  IF jsonb_typeof(_findings) <> 'array' OR jsonb_array_length(_findings) > 2000
     OR pg_column_size(_findings) > 524288 THEN
    RAISE EXCEPTION 'invalid_findings' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.usage_repos(org_id, name, pushed_at, scanned_at, manifests, truncated)
  VALUES (_org_id, _repo->>'name', (_repo->>'pushed_at')::timestamptz, now(),
          coalesce((_repo->>'manifests')::int, 0), coalesce((_repo->>'truncated')::boolean, false))
  ON CONFLICT (org_id, name) DO UPDATE
    SET pushed_at = EXCLUDED.pushed_at, scanned_at = now(), manifests = EXCLUDED.manifests,
        truncated = EXCLUDED.truncated
  RETURNING id INTO _rid;
  DELETE FROM public.usage_findings WHERE repo_id = _rid;
  INSERT INTO public.usage_findings(repo_id, ecosystem, package, version, manifest)
  SELECT DISTINCT ON (f->>'ecosystem', lower(f->>'package'), f->>'manifest')
         _rid, f->>'ecosystem', lower(f->>'package'), nullif(left(f->>'version', 100), ''), f->>'manifest'
  FROM jsonb_array_elements(_findings) f;
  GET DIAGNOSTICS _n = ROW_COUNT;
  UPDATE public.usage_orgs SET lease_until = greatest(lease_until, now() + interval '2 minutes') WHERE id = _org_id;
  RETURN _n;
END $$;


--
-- Name: webhook_assessment_enqueue(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.webhook_assessment_enqueue() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE snapshot jsonb;
BEGIN
  IF NOT public.feature_enabled('webhooks') OR NOT EXISTS (SELECT 1 FROM public.webhook_channels WHERE enabled) THEN RETURN NEW; END IF;
  IF NEW.status <> 'approved' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  SELECT data INTO snapshot FROM public.radar_items WHERE id = NEW.item_id;
  INSERT INTO public.team_webhook_queue(item_id,to_ring,event,item_snapshot)
  VALUES(NEW.item_id,coalesce(snapshot->>'ring','unknown'),'assessment_approved',snapshot);
  RETURN NEW;
END $$;


--
-- Name: team_webhook_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_webhook_queue (
    id bigint NOT NULL,
    change_event_id bigint,
    item_id text NOT NULL,
    from_ring text,
    to_ring text NOT NULL,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    event text DEFAULT 'ring_move'::text NOT NULL,
    item_snapshot jsonb,
    claimed_until timestamp with time zone,
    request_id uuid,
    summary jsonb,
    CONSTRAINT team_webhook_queue_event_check CHECK ((event = ANY (ARRAY['ring_move'::text, 'added'::text, 'removed'::text, 'assessment_approved'::text, 'committee_decision'::text, 'request_submitted'::text, 'request_decided'::text, 'evaluation_summary'::text])))
);


--
-- Name: webhook_claim_batch(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.webhook_claim_batch(_limit integer DEFAULT 20) RETURNS SETOF public.team_webhook_queue
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  RETURN QUERY
  UPDATE public.team_webhook_queue q SET claimed_until = now() + interval '5 minutes'
  WHERE q.id IN (
    SELECT id FROM public.team_webhook_queue
    WHERE sent_at IS NULL AND (claimed_until IS NULL OR claimed_until < now())
      AND coalesce(last_error, '') NOT IN ('dead', 'discarded')
    ORDER BY id LIMIT greatest(1, least(coalesce(_limit, 20), 100))
    FOR UPDATE SKIP LOCKED)
  RETURNING q.*;
END $$;


--
-- Name: webhook_evaluation_enqueue(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.webhook_evaluation_enqueue() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n integer;
BEGIN
 IF coalesce((NEW.result->>'recipients')::int,0) = 0 OR NOT public.webhook_wants('evaluation_summary') THEN RETURN NEW; END IF;
 SELECT count(DISTINCT i->>'id') INTO n FROM public.notification_outbox o, jsonb_array_elements(coalesce(o.payload->'evaluation_items','[]'::jsonb)) i
  WHERE o.event_key LIKE 'evaluation:'||NEW.month||':%';
 INSERT INTO public.team_webhook_queue(item_id,to_ring,event,summary)
 VALUES ('', '', 'evaluation_summary', jsonb_build_object('month', NEW.month, 'items', coalesce(n,0)));
 RETURN NEW;
END $$;


--
-- Name: webhook_request_enqueue(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.webhook_request_enqueue() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE ev text; outcome text;
BEGIN
 IF TG_OP = 'INSERT' THEN ev := 'request_submitted';
 ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved','rejected','needs_info') AND OLD.status IN ('pending','needs_info') THEN
  ev := 'request_decided'; outcome := CASE NEW.status WHEN 'needs_info' THEN 'changes_requested' ELSE NEW.status END;
 ELSE RETURN NEW; END IF;
 IF NOT public.webhook_wants(ev) THEN RETURN NEW; END IF;
 INSERT INTO public.team_webhook_queue(item_id,from_ring,to_ring,event,request_id,summary)
 VALUES (coalesce(NEW.item_id,''), NEW.payload->>'fromRing', coalesce(NEW.payload->>'ring',''), ev, NEW.id,
  jsonb_strip_nulls(jsonb_build_object('name', left(coalesce(NEW.payload->>'name',''),150), 'kind', NEW.kind,
   'quadrant', left(NEW.payload->>'quadrant',150), 'outcome', outcome,
   'decidedBy', CASE WHEN ev='request_decided' THEN CASE WHEN coalesce(NEW.conversation->-1->>'source','')='committee' THEN 'committee' ELSE 'admin' END END)));
 RETURN NEW;
END $$;


--
-- Name: webhook_retry_dead(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.webhook_retry_dead(_queue_id bigint) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n integer;
BEGIN
 PERFORM public.feature_require_operation('webhooks');
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  UPDATE public.webhook_deliveries SET status='failed', attempts=0, next_attempt_at=NULL WHERE queue_id=_queue_id AND status='dead';
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.team_webhook_queue SET last_error=NULL, claimed_until=NULL WHERE id=_queue_id AND sent_at IS NULL;
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'webhook.retry_dead', _queue_id::text, 'deliveries=' || n);
  RETURN n;
END $$;


--
-- Name: webhook_wants(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.webhook_wants(_event text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
 SELECT public.feature_enabled('webhooks') AND EXISTS (
  SELECT 1 FROM public.webhook_channels c WHERE c.enabled AND _event = ANY(c.events)
   AND (c.kind <> 'teams' OR (c.test_status = 'ok' AND public.feature_enabled('teams_notifications'))))
$$;


--
-- Name: weekly_preference_feature_gate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.weekly_preference_feature_gate() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN IF NEW.weekly_digest AND (TG_OP='INSERT' OR NEW.weekly_digest IS DISTINCT FROM OLD.weekly_digest) THEN PERFORM public.feature_require_operation('weekly_digest'); END IF; RETURN NEW; END $$;


--
-- Name: admin_account_action_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_account_action_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_user uuid NOT NULL,
    requested_by uuid NOT NULL,
    action text NOT NULL,
    new_role public.app_role,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    CONSTRAINT admin_account_action_requests_action_check CHECK ((action = ANY (ARRAY['demote'::text, 'suspend'::text, 'delete'::text]))),
    CONSTRAINT admin_account_action_requests_check CHECK ((target_user <> requested_by)),
    CONSTRAINT admin_account_action_requests_check1 CHECK ((((action = 'demote'::text) AND (new_role IS NOT NULL) AND (new_role = ANY (ARRAY['editor'::public.app_role, 'viewer'::public.app_role]))) OR ((action <> 'demote'::text) AND (new_role IS NULL)))),
    CONSTRAINT admin_account_action_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'applying'::text, 'completed'::text, 'failed'::text])))
);


--
-- Name: admin_activity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_activity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    email text,
    action text NOT NULL,
    target text,
    details text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source text DEFAULT 'database'::text NOT NULL,
    outcome text DEFAULT 'success'::text NOT NULL,
    trusted boolean DEFAULT true NOT NULL,
    tx_id bigint DEFAULT txid_current(),
    request_id text DEFAULT "left"(((NULLIF(current_setting('request.headers'::text, true), ''::text))::jsonb ->> 'x-request-id'::text), 100),
    CONSTRAINT admin_activity_client_untrusted_chk CHECK (((source <> 'client'::text) OR (trusted = false))),
    CONSTRAINT admin_activity_outcome_chk CHECK ((outcome = ANY (ARRAY['success'::text, 'denied'::text, 'failed'::text]))),
    CONSTRAINT admin_activity_source_chk CHECK ((source = ANY (ARRAY['database'::text, 'server'::text, 'client'::text])))
);


--
-- Name: admin_bootstrap; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_bootstrap (
    id smallint DEFAULT 1 NOT NULL,
    user_id uuid NOT NULL,
    performed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT admin_bootstrap_id_check CHECK ((id = 1))
);


--
-- Name: admin_change_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_change_reviews (
    activity_id uuid NOT NULL,
    reviewer uuid NOT NULL,
    verdict text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT admin_change_reviews_note_check CHECK (((note IS NULL) OR (length(note) <= 500))),
    CONSTRAINT admin_change_reviews_verdict_check CHECK ((verdict = ANY (ARRAY['approved'::text, 'flagged'::text])))
);


--
-- Name: admin_identity_executions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_identity_executions (
    request_id uuid NOT NULL,
    kind text NOT NULL,
    target_user uuid NOT NULL,
    actor uuid NOT NULL,
    token uuid DEFAULT gen_random_uuid() NOT NULL,
    state text DEFAULT 'applying'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    attempts integer DEFAULT 1 NOT NULL,
    dispatched_at timestamp with time zone,
    reconciliation_hold boolean DEFAULT false NOT NULL,
    failure_code text,
    CONSTRAINT admin_identity_executions_failure_code_check CHECK (((failure_code IS NULL) OR (failure_code = ANY (ARRAY['apply_failed'::text, 'sessions_failed'::text, 'email_failed'::text, 'uncertain'::text])))),
    CONSTRAINT admin_identity_executions_kind_check CHECK ((kind = ANY (ARRAY['account'::text, 'credential'::text]))),
    CONSTRAINT admin_identity_executions_state_check CHECK ((state = ANY (ARRAY['applying'::text, 'failed'::text, 'completed'::text])))
);


--
-- Name: admin_identity_reconciliations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_identity_reconciliations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    execution_token uuid NOT NULL,
    operator_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    evidence_ref text NOT NULL,
    resolution text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT admin_identity_reconciliations_check CHECK ((operator_id <> reviewer_id)),
    CONSTRAINT admin_identity_reconciliations_resolution_check CHECK ((resolution = ANY (ARRAY['hold'::text, 'completed'::text])))
);


--
-- Name: admin_identity_rollout; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_identity_rollout (
    id boolean DEFAULT true NOT NULL,
    execution_enabled boolean DEFAULT false NOT NULL,
    CONSTRAINT admin_identity_rollout_id_check CHECK (id)
);


--
-- Name: adopt_clearances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adopt_clearances (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text,
    request_id uuid,
    approved_by uuid NOT NULL,
    approved_at timestamp with time zone DEFAULT now() NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    used_at timestamp with time zone,
    used_by uuid,
    CONSTRAINT adopt_clearances_check CHECK (((item_id IS NOT NULL) OR (request_id IS NOT NULL))),
    CONSTRAINT adopt_clearances_note_check CHECK ((length(note) <= 1000))
);


--
-- Name: adopt_security_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.adopt_security_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text NOT NULL,
    reviewed_by uuid NOT NULL,
    reviewed_at timestamp with time zone DEFAULT now() NOT NULL,
    outcome text NOT NULL,
    note text NOT NULL,
    CONSTRAINT adopt_security_reviews_note_check CHECK (((length(btrim(note)) >= 10) AND (length(btrim(note)) <= 2000))),
    CONSTRAINT adopt_security_reviews_outcome_check CHECK ((outcome = ANY (ARRAY['still_approved'::text, 'concern'::text])))
);


--
-- Name: ai_account_blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_account_blocks (
    user_id uuid NOT NULL,
    blocked_until timestamp with time zone NOT NULL,
    reason text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_block_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_block_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    reason text NOT NULL,
    blocked_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    released_at timestamp with time zone,
    released_by uuid
);


--
-- Name: ai_dashboard_panel_pins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_dashboard_panel_pins (
    panel_id uuid NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    pinned boolean NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_dashboard_panels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_dashboard_panels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid DEFAULT auth.uid() NOT NULL,
    title text NOT NULL,
    spec jsonb NOT NULL,
    pinned boolean DEFAULT true NOT NULL,
    shared boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_dashboard_panels_position_check CHECK ((("position" >= 0) AND ("position" <= 1000))),
    CONSTRAINT ai_dashboard_panels_spec_check CHECK (public.ai_view_spec_ok(spec)),
    CONSTRAINT ai_dashboard_panels_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 120)))
);


--
-- Name: ai_provider_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_provider_settings (
    id integer DEFAULT 1 NOT NULL,
    base_url text DEFAULT 'https://openrouter.ai/api/v1'::text NOT NULL,
    model text DEFAULT 'meta-llama/llama-3.3-70b-instruct:free'::text NOT NULL,
    api_key text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    speed text DEFAULT 'balanced'::text NOT NULL,
    key_last4 text DEFAULT ''::text NOT NULL,
    key_updated_at timestamp with time zone,
    updated_by uuid,
    key_base_url text DEFAULT ''::text NOT NULL,
    CONSTRAINT ai_provider_settings_id_check CHECK ((id = 1)),
    CONSTRAINT ai_provider_settings_no_stored_key CHECK (((api_key IS NULL) OR (api_key = ''::text)))
);


--
-- Name: ai_security_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_security_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    code text NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    confidence text DEFAULT 'high'::text NOT NULL,
    CONSTRAINT ai_security_events_confidence_check CHECK ((confidence = ANY (ARRAY['high'::text, 'low'::text])))
);


--
-- Name: ai_suggestion_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_suggestion_requests (
    suggestion_id uuid NOT NULL,
    item_key text NOT NULL,
    request_id uuid NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_suggestion_requests_item_key_check CHECK (((char_length(item_key) >= 1) AND (char_length(item_key) <= 300)))
);


--
-- Name: ai_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    item_id text,
    lang text DEFAULT 'en'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    content jsonb NOT NULL,
    model text NOT NULL,
    provider_host text NOT NULL,
    prompt_version text NOT NULL,
    created_by uuid NOT NULL,
    reviewed_by uuid,
    review_note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp with time zone,
    period text,
    item_status jsonb DEFAULT '{}'::jsonb NOT NULL,
    scheduled boolean DEFAULT false NOT NULL,
    CONSTRAINT ai_suggestions_content_check CHECK (((jsonb_typeof(content) = 'object'::text) AND (pg_column_size(content) < 32000))),
    CONSTRAINT ai_suggestions_item_status_check CHECK (((jsonb_typeof(item_status) = 'object'::text) AND (pg_column_size(item_status) < 32000))),
    CONSTRAINT ai_suggestions_kind_check CHECK ((kind = ANY (ARRAY['explain'::text, 'edition_summary'::text, 'stale_reviews'::text, 'missing_criteria'::text, 'ring_recommendation'::text, 'monthly_candidates'::text, 'monthly_ring_review'::text]))),
    CONSTRAINT ai_suggestions_lang_check CHECK ((lang = ANY (ARRAY['en'::text, 'ar'::text]))),
    CONSTRAINT ai_suggestions_period_check CHECK (((period IS NULL) OR (period ~ '^\d{4}-\d{2}$'::text))),
    CONSTRAINT ai_suggestions_review_note_check CHECK ((char_length(review_note) <= 1000)),
    CONSTRAINT ai_suggestions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'accepted'::text, 'dismissed'::text])))
);


--
-- Name: ai_trends_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_trends_requests (
    request_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_trends_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_trends_state (
    id integer NOT NULL,
    report jsonb,
    updated_at timestamp with time zone,
    period date,
    model text,
    provider_host text,
    paused text,
    lease_token uuid,
    lease_until timestamp with time zone,
    weekly_enabled boolean DEFAULT false NOT NULL,
    last_request text,
    previous_report jsonb,
    previous_period date,
    CONSTRAINT ai_trends_state_id_check CHECK ((id = 1))
);


--
-- Name: ai_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    request_key text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    latency_ms integer,
    input_chars integer DEFAULT 0 NOT NULL,
    output_chars integer,
    tokens_in integer,
    tokens_out integer,
    error_code text,
    tokens_estimated boolean DEFAULT false NOT NULL,
    model text,
    provider text,
    provider_request_ids text[] DEFAULT '{}'::text[] NOT NULL,
    call_count integer,
    CONSTRAINT ai_usage_call_count_check CHECK (((call_count IS NULL) OR ((call_count >= 0) AND (call_count <= 1000)))),
    CONSTRAINT ai_usage_kind_check CHECK ((kind = ANY (ARRAY['assistant'::text, 'classify'::text]))),
    CONSTRAINT ai_usage_model_check CHECK (((model IS NULL) OR ((length(model) >= 1) AND (length(model) <= 200)))),
    CONSTRAINT ai_usage_provider_check CHECK (((provider IS NULL) OR (provider = ANY (ARRAY['groq'::text, 'openrouter'::text, 'openai'::text, 'mistral'::text, 'deepseek'::text, 'together'::text, 'ai_gateway'::text])))),
    CONSTRAINT ai_usage_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ok'::text, 'error'::text, 'timeout'::text, 'cancelled'::text])))
);


--
-- Name: ai_user_limits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_user_limits (
    id boolean DEFAULT true NOT NULL,
    daily_requests integer DEFAULT 100 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT ai_user_limits_daily_requests_check CHECK (((daily_requests >= 0) AND (daily_requests <= 100000))),
    CONSTRAINT ai_user_limits_id_check CHECK (id)
);


--
-- Name: api_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    prefix text NOT NULL,
    key_hash text NOT NULL,
    scopes text[] NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    last_used_at timestamp with time zone,
    CONSTRAINT api_keys_key_hash_check CHECK ((key_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT api_keys_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 120))),
    CONSTRAINT api_keys_scopes_check CHECK (((cardinality(scopes) > 0) AND (scopes <@ ARRAY['read'::text, 'sync'::text]) AND (array_position(scopes, NULL::text) IS NULL)))
);


--
-- Name: api_rate_limits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_rate_limits (
    client_hash text NOT NULL,
    endpoint text NOT NULL,
    window_start timestamp with time zone NOT NULL,
    request_count integer DEFAULT 0 NOT NULL,
    limited_count integer DEFAULT 0 NOT NULL
);


--
-- Name: architecture_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.architecture_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source text NOT NULL,
    deployment_id text NOT NULL,
    created_by uuid,
    data jsonb NOT NULL,
    CONSTRAINT architecture_snapshots_data_check CHECK (((jsonb_typeof(data) = 'object'::text) AND (octet_length((data)::text) < 500000))),
    CONSTRAINT architecture_snapshots_deployment_id_check CHECK (((length(deployment_id) >= 1) AND (length(deployment_id) <= 200))),
    CONSTRAINT architecture_snapshots_source_check CHECK ((source = ANY (ARRAY['first_run'::text, 'manual'::text, 'monthly'::text])))
);


--
-- Name: assessment_criteria; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assessment_criteria (
    key text NOT NULL,
    name_en text NOT NULL,
    name_ar text NOT NULL,
    weight integer NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    CONSTRAINT assessment_criteria_key_check CHECK ((key ~ '^[a-z][a-z0-9_]{1,40}$'::text)),
    CONSTRAINT assessment_criteria_name_ar_check CHECK (((length(name_ar) >= 2) AND (length(name_ar) <= 120))),
    CONSTRAINT assessment_criteria_name_en_check CHECK (((length(name_en) >= 2) AND (length(name_en) <= 120))),
    CONSTRAINT assessment_criteria_weight_check CHECK (((weight >= 0) AND (weight <= 100)))
);


--
-- Name: assistant_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assistant_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    model text,
    question text,
    latency_ms integer,
    ok boolean DEFAULT true NOT NULL,
    rating smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT assistant_logs_rating_check CHECK ((rating = ANY (ARRAY['-1'::integer, 1])))
);


--
-- Name: demo_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.demo_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    note text DEFAULT ''::text NOT NULL,
    item_count integer DEFAULT 0 NOT NULL,
    data jsonb NOT NULL
);


--
-- Name: dependency_advisories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dependency_advisories (
    fingerprint text NOT NULL,
    package text NOT NULL,
    version text NOT NULL,
    advisory_id text NOT NULL,
    severity text NOT NULL,
    exposure text NOT NULL,
    patched_version text,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_report_id bigint,
    notified_at timestamp with time zone,
    CONSTRAINT dependency_advisories_advisory_id_check CHECK ((advisory_id ~ '^(GHSA(-[23456789cfghjmpqrvwx]{4}){3}|CVE-[0-9]{4}-[0-9]{4,7}|NPM-[0-9]{1,10})$'::text)),
    CONSTRAINT dependency_advisories_exposure_check CHECK ((exposure = ANY (ARRAY['production'::text, 'development'::text, 'unknown'::text]))),
    CONSTRAINT dependency_advisories_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT dependency_advisories_package_check CHECK (((length(package) >= 1) AND (length(package) <= 214))),
    CONSTRAINT dependency_advisories_patched_version_check CHECK (((patched_version IS NULL) OR (length(patched_version) <= 100))),
    CONSTRAINT dependency_advisories_severity_check CHECK ((severity = ANY (ARRAY['low'::text, 'moderate'::text, 'high'::text, 'critical'::text, 'unknown'::text]))),
    CONSTRAINT dependency_advisories_version_check CHECK (((length(version) >= 1) AND (length(version) <= 100)))
);


--
-- Name: dependency_ingest_nonces; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dependency_ingest_nonces (
    nonce text NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dependency_ingest_nonces_nonce_check CHECK ((nonce ~ '^[A-Za-z0-9_-]{22,64}$'::text))
);


--
-- Name: dependency_monitor_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dependency_monitor_settings (
    id boolean DEFAULT true NOT NULL,
    notices_enabled boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dependency_monitor_settings_id_check CHECK (id)
);


--
-- Name: dependency_scan_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dependency_scan_reports (
    id bigint NOT NULL,
    repository text NOT NULL,
    workflow text NOT NULL,
    run_id bigint NOT NULL,
    run_attempt integer NOT NULL,
    head_sha text NOT NULL,
    event text NOT NULL,
    scan_status text NOT NULL,
    incomplete_reasons text[] DEFAULT '{}'::text[] NOT NULL,
    counts jsonb DEFAULT '{}'::jsonb NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dependency_scan_reports_counts_check CHECK ((pg_column_size(counts) <= 2048)),
    CONSTRAINT dependency_scan_reports_event_check CHECK ((event = ANY (ARRAY['schedule'::text, 'push'::text, 'workflow_dispatch'::text, 'release'::text]))),
    CONSTRAINT dependency_scan_reports_head_sha_check CHECK ((head_sha ~ '^[0-9a-f]{40}$'::text)),
    CONSTRAINT dependency_scan_reports_incomplete_reasons_check CHECK ((cardinality(incomplete_reasons) <= 20)),
    CONSTRAINT dependency_scan_reports_repository_check CHECK ((repository ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'::text)),
    CONSTRAINT dependency_scan_reports_run_attempt_check CHECK (((run_attempt >= 1) AND (run_attempt <= 100))),
    CONSTRAINT dependency_scan_reports_run_id_check CHECK ((run_id > 0)),
    CONSTRAINT dependency_scan_reports_scan_status_check CHECK ((scan_status = ANY (ARRAY['complete'::text, 'incomplete'::text]))),
    CONSTRAINT dependency_scan_reports_workflow_check CHECK (((length(workflow) >= 1) AND (length(workflow) <= 100)))
);


--
-- Name: dependency_scan_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dependency_scan_reports ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.dependency_scan_reports_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: digest_email_sends; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.digest_email_sends (
    user_id uuid NOT NULL,
    week date NOT NULL,
    code text NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT digest_email_sends_code_check CHECK ((code ~ '^[a-z0-9_]{1,40}$'::text))
);


--
-- Name: editor_quadrants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.editor_quadrants (
    user_id uuid NOT NULL,
    quadrant text NOT NULL,
    granted_by uuid,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: email_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_topics (
    key text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT email_topics_key_check CHECK ((key ~ '^[a-z_]{2,40}$'::text))
);


--
-- Name: evaluation_reminder_email_sends; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.evaluation_reminder_email_sends (
    user_id uuid NOT NULL,
    month text NOT NULL,
    code text DEFAULT 'pending'::text NOT NULL,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: evaluation_reminder_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.evaluation_reminder_runs (
    month text NOT NULL,
    ran_at timestamp with time zone DEFAULT now() NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: evaluation_reminder_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.evaluation_reminder_settings (
    id boolean DEFAULT true NOT NULL,
    stale_days integer DEFAULT 180 NOT NULL,
    delivery_released boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT evaluation_reminder_settings_stale_days_check CHECK (((stale_days >= 30) AND (stale_days <= 730)))
);


--
-- Name: exit_plan_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exit_plan_events (
    id bigint NOT NULL,
    plan_id uuid NOT NULL,
    item_id text NOT NULL,
    kind text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    actor uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT exit_plan_events_kind_check CHECK ((kind = ANY (ARRAY['created'::text, 'reopened'::text, 'updated'::text, 'step_added'::text, 'step_updated'::text, 'step_done'::text, 'step_reopened'::text, 'step_removed'::text, 'reminder'::text])))
);


--
-- Name: exit_plan_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.exit_plan_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.exit_plan_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: exit_plan_reminder_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exit_plan_reminder_runs (
    week text NOT NULL,
    ran_at timestamp with time zone DEFAULT now() NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: exit_plan_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exit_plan_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    title text NOT NULL,
    due_date date,
    done_at timestamp with time zone,
    done_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT exit_plan_steps_title_check CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 200)))
);


--
-- Name: external_references; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.external_references (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text NOT NULL,
    provider text NOT NULL,
    kind text NOT NULL,
    external_id text DEFAULT ''::text NOT NULL,
    url text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    approved_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT external_references_external_id_check CHECK ((char_length(external_id) <= 200)),
    CONSTRAINT external_references_kind_check CHECK ((kind = ANY (ARRAY['repository'::text, 'ticket'::text, 'catalog'::text, 'group'::text, 'link'::text]))),
    CONSTRAINT external_references_provider_check CHECK ((provider = ANY (ARRAY['github'::text, 'gitlab'::text, 'jira'::text, 'azure_devops'::text, 'backstage'::text, 'entra'::text, 'other'::text]))),
    CONSTRAINT external_references_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'sync'::text]))),
    CONSTRAINT external_references_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT external_references_title_check CHECK ((char_length(title) <= 200)),
    CONSTRAINT external_references_url_check CHECK (((url ~ '^https://'::text) AND (char_length(url) <= 500)))
);


--
-- Name: feature_flag_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feature_flag_events (
    id bigint NOT NULL,
    key text NOT NULL,
    old_enabled boolean NOT NULL,
    new_enabled boolean NOT NULL,
    old_audience text NOT NULL,
    new_audience text NOT NULL,
    reason text NOT NULL,
    actor uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: feature_flag_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.feature_flag_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.feature_flag_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: feature_flags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feature_flags (
    key text NOT NULL,
    enabled boolean NOT NULL,
    audience text DEFAULT 'everyone'::text NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    CONSTRAINT feature_flags_audience_check CHECK ((audience = ANY (ARRAY['everyone'::text, 'signed_in'::text, 'staff'::text, 'admins'::text])))
);


--
-- Name: feature_flags_public; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.feature_flags_public WITH (security_barrier='true') AS
 SELECT key,
    enabled,
    audience
   FROM public.feature_flags;


--
-- Name: feature_registry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feature_registry (
    key text NOT NULL,
    core boolean DEFAULT false NOT NULL,
    default_on boolean DEFAULT true NOT NULL,
    depends_on text[] DEFAULT '{}'::text[] NOT NULL,
    depends_on_any text[] DEFAULT '{}'::text[] NOT NULL
);


--
-- Name: feature_registry_defaults; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.feature_registry_defaults WITH (security_invoker='true') AS
 SELECT key,
    core,
    default_on,
    depends_on,
    depends_on_any
   FROM public.feature_registry;


--
-- Name: gov_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    decision_id uuid,
    item_id uuid,
    title text NOT NULL,
    owner_member uuid,
    owner_user uuid,
    due_on date,
    status text DEFAULT 'open'::text NOT NULL,
    progress integer DEFAULT 0 NOT NULL,
    done_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_actions_progress_check CHECK (((progress >= 0) AND (progress <= 100))),
    CONSTRAINT gov_actions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'done'::text, 'cancelled'::text]))),
    CONSTRAINT gov_actions_title_check CHECK (((length(btrim(title)) >= 3) AND (length(btrim(title)) <= 300)))
);


--
-- Name: gov_attendance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_attendance (
    meeting_id uuid NOT NULL,
    member_id uuid NOT NULL,
    status text NOT NULL,
    CONSTRAINT gov_attendance_status_check CHECK ((status = ANY (ARRAY['present'::text, 'absent'::text, 'excused'::text])))
);


--
-- Name: gov_circulations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_circulations (
    item_id uuid NOT NULL,
    opened_at timestamp with time zone DEFAULT now() NOT NULL,
    closes_at timestamp with time zone NOT NULL,
    closed_at timestamp with time zone,
    opened_by uuid
);


--
-- Name: gov_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id uuid NOT NULL,
    meeting_id uuid,
    channel text NOT NULL,
    outcome text NOT NULL,
    context text DEFAULT ''::text NOT NULL,
    options text DEFAULT ''::text NOT NULL,
    decision text NOT NULL,
    consequences text DEFAULT ''::text NOT NULL,
    conditions text DEFAULT ''::text NOT NULL,
    condition_expires date,
    review_on date,
    impact_status text,
    impact_note text DEFAULT ''::text NOT NULL,
    impact_recorded_at timestamp with time zone,
    votes_for integer DEFAULT 0 NOT NULL,
    votes_against integer DEFAULT 0 NOT NULL,
    votes_abstain integer DEFAULT 0 NOT NULL,
    quorum_required integer,
    is_public boolean DEFAULT true NOT NULL,
    applied_at timestamp with time zone,
    applied_by uuid,
    decided_by uuid,
    decided_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_decisions_channel_check CHECK ((channel = ANY (ARRAY['meeting'::text, 'circulation'::text, 'fast_track'::text]))),
    CONSTRAINT gov_decisions_check CHECK (((outcome <> 'approved_with_conditions'::text) OR ((length(btrim(conditions)) > 0) AND (condition_expires IS NOT NULL)))),
    CONSTRAINT gov_decisions_conditions_check CHECK ((length(conditions) <= 2000)),
    CONSTRAINT gov_decisions_consequences_check CHECK ((length(consequences) <= 4000)),
    CONSTRAINT gov_decisions_context_check CHECK ((length(context) <= 4000)),
    CONSTRAINT gov_decisions_decision_check CHECK (((length(btrim(decision)) >= 5) AND (length(btrim(decision)) <= 4000))),
    CONSTRAINT gov_decisions_impact_note_check CHECK ((length(impact_note) <= 2000)),
    CONSTRAINT gov_decisions_impact_status_check CHECK (((impact_status IS NULL) OR (impact_status = ANY (ARRAY['achieved'::text, 'partly'::text, 'not_achieved'::text])))),
    CONSTRAINT gov_decisions_options_check CHECK ((length(options) <= 4000)),
    CONSTRAINT gov_decisions_outcome_check CHECK ((outcome = ANY (ARRAY['approved'::text, 'approved_with_conditions'::text, 'rejected'::text, 'changes_requested'::text, 'deferred'::text])))
);


--
-- Name: gov_exceptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_exceptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    technology_id text,
    title text NOT NULL,
    standard text DEFAULT ''::text NOT NULL,
    rationale text DEFAULT ''::text NOT NULL,
    decision_id uuid,
    granted_on date DEFAULT CURRENT_DATE NOT NULL,
    expires_on date NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_exceptions_check CHECK ((expires_on >= granted_on)),
    CONSTRAINT gov_exceptions_rationale_check CHECK ((length(rationale) <= 2000)),
    CONSTRAINT gov_exceptions_standard_check CHECK ((length(standard) <= 500)),
    CONSTRAINT gov_exceptions_status_check CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text]))),
    CONSTRAINT gov_exceptions_title_check CHECK (((length(btrim(title)) >= 3) AND (length(btrim(title)) <= 200)))
);


--
-- Name: gov_items_ref_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.gov_items ALTER COLUMN ref ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.gov_items_ref_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: gov_meetings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_meetings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    scheduled_at timestamp with time zone NOT NULL,
    location text DEFAULT ''::text NOT NULL,
    stage text DEFAULT 'planned'::text NOT NULL,
    quorum_required integer,
    opened_at timestamp with time zone,
    closed_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_meetings_location_check CHECK ((length(location) <= 300)),
    CONSTRAINT gov_meetings_stage_check CHECK ((stage = ANY (ARRAY['planned'::text, 'prepared'::text, 'in_session'::text, 'minutes'::text, 'closed'::text]))),
    CONSTRAINT gov_meetings_title_check CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 160)))
);


--
-- Name: gov_minutes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_minutes (
    meeting_id uuid NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    approved_by uuid,
    approved_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_minutes_body_check CHECK ((length(body) <= 50000)),
    CONSTRAINT gov_minutes_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'approved'::text])))
);


--
-- Name: gov_recusals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_recusals (
    item_id uuid NOT NULL,
    member_id uuid NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_recusals_note_check CHECK ((length(note) <= 500))
);


--
-- Name: gov_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_settings (
    id boolean DEFAULT true NOT NULL,
    quorum_mode text DEFAULT 'auto'::text NOT NULL,
    quorum_fixed integer DEFAULT 0 NOT NULL,
    majority_rule text DEFAULT 'simple'::text NOT NULL,
    decision_sla_days integer DEFAULT 14 NOT NULL,
    circulation_days integer DEFAULT 5 NOT NULL,
    requirements jsonb DEFAULT '[{"key": "owner", "label": "Owner named"}, {"key": "security", "label": "Security review done"}, {"key": "assessment", "label": "Assessment attached"}, {"key": "summary", "label": "Short summary written"}]'::jsonb NOT NULL,
    notices_released boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT gov_settings_circulation_days_check CHECK (((circulation_days >= 1) AND (circulation_days <= 60))),
    CONSTRAINT gov_settings_decision_sla_days_check CHECK (((decision_sla_days >= 1) AND (decision_sla_days <= 365))),
    CONSTRAINT gov_settings_id_check CHECK (id),
    CONSTRAINT gov_settings_majority_rule_check CHECK ((majority_rule = ANY (ARRAY['simple'::text, 'two_thirds'::text, 'unanimous'::text]))),
    CONSTRAINT gov_settings_quorum_fixed_check CHECK (((quorum_fixed >= 0) AND (quorum_fixed <= 100))),
    CONSTRAINT gov_settings_quorum_mode_check CHECK ((quorum_mode = ANY (ARRAY['auto'::text, 'fixed'::text])))
);


--
-- Name: gov_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    period text NOT NULL,
    title text NOT NULL,
    metric text NOT NULL,
    target numeric NOT NULL,
    manual_value numeric,
    owner_member uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gov_targets_metric_check CHECK ((metric = ANY (ARRAY['decision_lead_time'::text, 'decisions_on_time'::text, 'execution_rate'::text, 'actions_on_time'::text, 'impact_achieved'::text, 'manual'::text]))),
    CONSTRAINT gov_targets_period_check CHECK ((period ~ '^[0-9]{4}-Q[1-4]$'::text)),
    CONSTRAINT gov_targets_target_check CHECK ((target >= (0)::numeric)),
    CONSTRAINT gov_targets_title_check CHECK (((length(btrim(title)) >= 3) AND (length(btrim(title)) <= 200)))
);


--
-- Name: gov_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gov_votes (
    item_id uuid NOT NULL,
    member_id uuid NOT NULL,
    vote text NOT NULL,
    channel text NOT NULL,
    cast_at timestamp with time zone DEFAULT now() NOT NULL,
    recorded_by uuid,
    CONSTRAINT gov_votes_channel_check CHECK ((channel = ANY (ARRAY['meeting'::text, 'circulation'::text]))),
    CONSTRAINT gov_votes_vote_check CHECK ((vote = ANY (ARRAY['approve'::text, 'reject'::text, 'abstain'::text])))
);


--
-- Name: governance_policy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.governance_policy (
    id boolean DEFAULT true NOT NULL,
    quorum integer DEFAULT 2 NOT NULL,
    allow_self_approval boolean DEFAULT false NOT NULL,
    allow_reopen boolean DEFAULT true NOT NULL,
    financial_default boolean DEFAULT false NOT NULL,
    sla_days jsonb DEFAULT '{"triage": 2, "security": 5, "committee": 7, "financial": 5, "architecture": 5}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    git_sync_mode text DEFAULT 'proposal'::text NOT NULL,
    allow_static_sync_secret boolean DEFAULT false NOT NULL,
    CONSTRAINT governance_policy_git_sync_mode_check CHECK ((git_sync_mode = ANY (ARRAY['direct'::text, 'proposal'::text]))),
    CONSTRAINT governance_policy_id_check CHECK (id),
    CONSTRAINT governance_policy_quorum_check CHECK (((quorum >= 1) AND (quorum <= 9)))
);


--
-- Name: integration_connectors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.integration_connectors (
    key text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    sync_approved boolean DEFAULT false NOT NULL,
    status text DEFAULT 'not_configured'::text NOT NULL,
    last_test_at timestamp with time zone,
    last_sync_at timestamp with time zone,
    last_error text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT integration_connectors_config_check CHECK (((jsonb_typeof(config) = 'object'::text) AND (pg_column_size(config) < 4000))),
    CONSTRAINT integration_connectors_key_check CHECK ((key = ANY (ARRAY['entra'::text, 'github'::text, 'gitlab'::text, 'jira'::text, 'azure_devops'::text, 'teams'::text, 'slack'::text, 'backstage'::text]))),
    CONSTRAINT integration_connectors_status_check CHECK ((status = ANY (ARRAY['not_configured'::text, 'configured'::text, 'ok'::text, 'error'::text])))
);


--
-- Name: item_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.item_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text NOT NULL,
    user_id uuid NOT NULL,
    body text NOT NULL,
    parent_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    edited_at timestamp with time zone,
    hidden_by uuid,
    hidden_reason text,
    CONSTRAINT item_comments_body_len CHECK (((char_length(body) >= 1) AND (char_length(body) <= 2000)))
);


--
-- Name: lifecycle_licence_notice_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lifecycle_licence_notice_queue (
    event_key text NOT NULL,
    item_id text NOT NULL,
    licence_from text NOT NULL,
    licence_to text NOT NULL,
    message text NOT NULL,
    held_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    outcome text,
    CONSTRAINT lifecycle_licence_notice_queue_from_check CHECK ((length(licence_from) <= 200)),
    CONSTRAINT lifecycle_licence_notice_queue_key_check CHECK (((event_key ~~ 'lifecycle:licence:%'::text) AND (length(event_key) <= 400))),
    CONSTRAINT lifecycle_licence_notice_queue_message_check CHECK ((length(message) <= 300)),
    CONSTRAINT lifecycle_licence_notice_queue_outcome_check CHECK ((outcome = ANY (ARRAY['sent'::text, 'superseded'::text]))),
    CONSTRAINT lifecycle_licence_notice_queue_settled_check CHECK (((settled_at IS NULL) = (outcome IS NULL))),
    CONSTRAINT lifecycle_licence_notice_queue_to_check CHECK ((length(licence_to) <= 200))
);


--
-- Name: lifecycle_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lifecycle_state (
    id integer NOT NULL,
    lease_token uuid,
    lease_until timestamp with time zone,
    last_run_at timestamp with time zone,
    last_result jsonb,
    delivery_released boolean DEFAULT false NOT NULL,
    CONSTRAINT lifecycle_state_id_check CHECK ((id = 1))
);


--
-- Name: notification_outbox_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notification_outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notification_outbox_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notification_outbox_id_seq OWNED BY public.notification_outbox.id;


--
-- Name: notification_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_preferences (
    user_id uuid NOT NULL,
    instant boolean DEFAULT true NOT NULL,
    digest text DEFAULT 'off'::text NOT NULL,
    email_requested boolean DEFAULT false NOT NULL,
    kinds text[] DEFAULT ARRAY['ring'::text, 'section'::text, 'security'::text, 'status'::text, 'removed'::text, 'updated'::text, 'edition'::text] NOT NULL,
    muted_item_ids text[] DEFAULT '{}'::text[] NOT NULL,
    unsubscribed_all boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    weekly_digest boolean DEFAULT false NOT NULL,
    weekly_digest_email boolean DEFAULT false NOT NULL,
    request_email boolean DEFAULT false NOT NULL,
    CONSTRAINT notification_preferences_digest_check CHECK ((digest = ANY (ARRAY['off'::text, 'daily'::text, 'weekly'::text]))),
    CONSTRAINT notification_preferences_kinds_check CHECK ((kinds <@ ARRAY['ring'::text, 'section'::text, 'security'::text, 'status'::text, 'removed'::text, 'updated'::text, 'edition'::text])),
    CONSTRAINT notification_preferences_muted_item_ids_check CHECK ((cardinality(muted_item_ids) <= 500))
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    outbox_id bigint NOT NULL,
    dedupe_key text NOT NULL,
    kind text NOT NULL,
    item_id text,
    title_en text NOT NULL,
    title_ar text NOT NULL,
    delivery text DEFAULT 'instant'::text NOT NULL,
    email_status text DEFAULT 'not_requested'::text NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    evaluation_items jsonb DEFAULT '[]'::jsonb NOT NULL,
    feedback_items jsonb DEFAULT '[]'::jsonb NOT NULL,
    request_id uuid,
    CONSTRAINT notifications_delivery_check CHECK ((delivery = ANY (ARRAY['instant'::text, 'digest'::text]))),
    CONSTRAINT notifications_email_status_check CHECK ((email_status = ANY (ARRAY['not_requested'::text, 'unavailable'::text, 'sending'::text, 'sent'::text, 'failed'::text])))
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: ops_error_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_error_daily (
    group_id uuid NOT NULL,
    day date NOT NULL,
    n bigint DEFAULT 0 NOT NULL
);


--
-- Name: ops_error_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_error_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    fingerprint text NOT NULL,
    category text NOT NULL,
    severity text NOT NULL,
    environment text NOT NULL,
    app_version text DEFAULT ''::text NOT NULL,
    module text NOT NULL,
    message text NOT NULL,
    stack text DEFAULT ''::text NOT NULL,
    trust text NOT NULL,
    last_request_id text,
    occurrences bigint DEFAULT 1 NOT NULL,
    first_seen timestamp with time zone DEFAULT now() NOT NULL,
    last_seen timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    status_by uuid,
    status_at timestamp with time zone,
    CONSTRAINT ops_error_groups_app_version_check CHECK ((length(app_version) <= 40)),
    CONSTRAINT ops_error_groups_category_check CHECK ((category = ANY (ARRAY['frontend'::text, 'unhandled_rejection'::text, 'server'::text, 'api'::text, 'database'::text, 'ai_provider'::text, 'email'::text, 'webhook'::text, 'job'::text]))),
    CONSTRAINT ops_error_groups_environment_check CHECK ((environment ~ '^[a-z0-9_-]{1,20}$'::text)),
    CONSTRAINT ops_error_groups_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{32}$'::text)),
    CONSTRAINT ops_error_groups_last_request_id_check CHECK (((last_request_id IS NULL) OR (last_request_id ~ '^[A-Za-z0-9._:-]{1,100}$'::text))),
    CONSTRAINT ops_error_groups_message_check CHECK (((length(message) >= 1) AND (length(message) <= 500))),
    CONSTRAINT ops_error_groups_module_check CHECK (((length(module) >= 1) AND (length(module) <= 120))),
    CONSTRAINT ops_error_groups_occurrences_check CHECK ((occurrences >= 1)),
    CONSTRAINT ops_error_groups_severity_check CHECK ((severity = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text]))),
    CONSTRAINT ops_error_groups_stack_check CHECK ((length(stack) <= 4000)),
    CONSTRAINT ops_error_groups_status_check CHECK ((status = ANY (ARRAY['new'::text, 'acknowledged'::text, 'resolved'::text, 'ignored'::text]))),
    CONSTRAINT ops_error_groups_trust_check CHECK ((trust = ANY (ARRAY['server'::text, 'client_reported'::text])))
);


--
-- Name: ops_health_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_health_checks (
    id bigint NOT NULL,
    service text NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    status text NOT NULL,
    latency_ms integer,
    error_code text,
    source text NOT NULL,
    CONSTRAINT ops_health_checks_error_code_check CHECK (((error_code IS NULL) OR (error_code ~ '^[a-z0-9_]{1,40}$'::text))),
    CONSTRAINT ops_health_checks_latency_ms_check CHECK (((latency_ms IS NULL) OR ((latency_ms >= 0) AND (latency_ms <= 600000)))),
    CONSTRAINT ops_health_checks_source_check CHECK ((source = ANY (ARRAY['scheduled'::text, 'manual'::text, 'passive'::text]))),
    CONSTRAINT ops_health_checks_status_check CHECK ((status = ANY (ARRAY['operational'::text, 'degraded'::text, 'down'::text, 'unknown'::text])))
);


--
-- Name: ops_health_checks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ops_health_checks ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ops_health_checks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ops_incidents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_incidents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    service text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    worst_status text NOT NULL,
    last_error_code text,
    failed_checks integer DEFAULT 0 NOT NULL,
    CONSTRAINT ops_incidents_worst_status_check CHECK ((worst_status = ANY (ARRAY['degraded'::text, 'down'::text])))
);


--
-- Name: ops_service_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_service_state (
    service text NOT NULL,
    status text DEFAULT 'unknown'::text NOT NULL,
    consecutive_failures integer DEFAULT 0 NOT NULL,
    consecutive_successes integer DEFAULT 0 NOT NULL,
    failure_count bigint DEFAULT 0 NOT NULL,
    last_checked_at timestamp with time zone,
    last_success_at timestamp with time zone,
    last_failure_at timestamp with time zone,
    last_error_code text,
    last_latency_ms integer,
    open_incident uuid,
    CONSTRAINT ops_service_state_status_check CHECK ((status = ANY (ARRAY['operational'::text, 'degraded'::text, 'down'::text, 'unknown'::text])))
);


--
-- Name: ops_services; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_services (
    key text NOT NULL,
    label text NOT NULL,
    mode text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    interval_seconds integer DEFAULT 300 NOT NULL,
    timeout_ms integer DEFAULT 5000 NOT NULL,
    degraded_ms integer DEFAULT 1500 NOT NULL,
    fail_threshold integer DEFAULT 2 NOT NULL,
    recover_threshold integer DEFAULT 2 NOT NULL,
    notify boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT ops_services_degraded_ms_check CHECK (((degraded_ms >= 100) AND (degraded_ms <= 15000))),
    CONSTRAINT ops_services_fail_threshold_check CHECK (((fail_threshold >= 1) AND (fail_threshold <= 20))),
    CONSTRAINT ops_services_interval_seconds_check CHECK (((interval_seconds >= 60) AND (interval_seconds <= 86400))),
    CONSTRAINT ops_services_key_check CHECK ((key ~ '^[a-z_]{2,30}$'::text)),
    CONSTRAINT ops_services_mode_check CHECK ((mode = ANY (ARRAY['active'::text, 'passive'::text]))),
    CONSTRAINT ops_services_recover_threshold_check CHECK (((recover_threshold >= 1) AND (recover_threshold <= 20))),
    CONSTRAINT ops_services_timeout_ms_check CHECK (((timeout_ms >= 500) AND (timeout_ms <= 15000)))
);


--
-- Name: perm_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_audit (
    id bigint NOT NULL,
    actor uuid,
    action text NOT NULL,
    subject_type text,
    subject_id uuid,
    target text,
    details jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: perm_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.perm_audit ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.perm_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: perm_group_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_group_members (
    group_id uuid NOT NULL,
    user_id uuid NOT NULL,
    added_by uuid,
    added_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: perm_group_quadrants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_group_quadrants (
    group_id uuid NOT NULL,
    quadrant_id text NOT NULL,
    can_view boolean DEFAULT true NOT NULL,
    can_edit boolean DEFAULT false NOT NULL
);


--
-- Name: perm_group_technologies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_group_technologies (
    group_id uuid NOT NULL,
    item_id text NOT NULL,
    can_view boolean DEFAULT true NOT NULL,
    can_edit boolean DEFAULT false NOT NULL,
    expires_at timestamp with time zone
);


--
-- Name: perm_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    quadrant_id text,
    is_quadrant_group boolean DEFAULT false NOT NULL,
    auto_created boolean DEFAULT false NOT NULL,
    renamed_manually boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    grants_cyber_approval boolean DEFAULT false NOT NULL,
    CONSTRAINT perm_groups_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)))
);


--
-- Name: perm_service_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_service_grants (
    subject_type text NOT NULL,
    subject_id uuid NOT NULL,
    service_key text NOT NULL,
    level text DEFAULT 'read'::text NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT perm_service_grants_level_check CHECK ((level = ANY (ARRAY['none'::text, 'read'::text, 'write'::text, 'admin'::text]))),
    CONSTRAINT perm_service_grants_subject_type_check CHECK ((subject_type = ANY (ARRAY['user'::text, 'group'::text])))
);


--
-- Name: perm_services; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_services (
    key text NOT NULL,
    label_en text NOT NULL,
    section text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    CONSTRAINT perm_services_section_check CHECK ((section = ANY (ARRAY['content'::text, 'manage'::text, 'api'::text])))
);


--
-- Name: perm_user_quadrants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_user_quadrants (
    user_id uuid NOT NULL,
    quadrant_id text NOT NULL,
    can_view boolean DEFAULT true NOT NULL,
    can_edit boolean DEFAULT false NOT NULL,
    expires_at timestamp with time zone
);


--
-- Name: perm_user_technologies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.perm_user_technologies (
    user_id uuid NOT NULL,
    item_id text NOT NULL,
    can_view boolean DEFAULT true NOT NULL,
    can_edit boolean DEFAULT false NOT NULL,
    expires_at timestamp with time zone
);


--
-- Name: public_holidays; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.public_holidays (
    day date NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    CONSTRAINT public_holidays_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80)))
);


--
-- Name: TABLE public_holidays; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.public_holidays IS 'Official public holidays (non-working days) for working-day targets and monthly jobs.';


--
-- Name: quarterly_report_schedule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quarterly_report_schedule (
    id boolean DEFAULT true NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    recipients text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT quarterly_report_schedule_id_check CHECK (id),
    CONSTRAINT quarterly_report_schedule_recipients_check CHECK ((cardinality(recipients) <= 25))
);


--
-- Name: radar_analytics_salt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_analytics_salt (
    day date NOT NULL,
    salt text DEFAULT encode(extensions.gen_random_bytes(32), 'hex'::text) NOT NULL
);


--
-- Name: radar_change_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_change_events (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    actor uuid,
    item_id text NOT NULL,
    operation text NOT NULL,
    before jsonb,
    after jsonb,
    reason text,
    source text DEFAULT 'direct'::text NOT NULL,
    request_id uuid,
    publication_id uuid,
    CONSTRAINT radar_change_events_operation_check CHECK ((operation = ANY (ARRAY['create'::text, 'update'::text, 'move'::text, 'delete'::text, 'restore'::text])))
);


--
-- Name: radar_change_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.radar_change_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.radar_change_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: radar_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_config (
    key text NOT NULL,
    value jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: radar_current_publication; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_current_publication (
    id smallint DEFAULT 1 NOT NULL,
    publication_id uuid NOT NULL,
    switched_by uuid,
    switched_at timestamp with time zone DEFAULT now() NOT NULL,
    reason text,
    CONSTRAINT radar_current_publication_id_check CHECK ((id = 1))
);


--
-- Name: radar_event_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_event_daily (
    day date NOT NULL,
    views integer DEFAULT 0 NOT NULL,
    searches integer DEFAULT 0 NOT NULL,
    unique_visitors integer DEFAULT 0 NOT NULL,
    duplicates integer DEFAULT 0 NOT NULL,
    throttled integer DEFAULT 0 NOT NULL,
    rejected integer DEFAULT 0 NOT NULL,
    estimated boolean DEFAULT false NOT NULL,
    tech_views integer DEFAULT 0 NOT NULL
);


--
-- Name: radar_event_hourly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_event_hourly (
    hour timestamp with time zone NOT NULL,
    views integer DEFAULT 0 NOT NULL,
    searches integer DEFAULT 0 NOT NULL,
    tech_views integer DEFAULT 0 NOT NULL
);


--
-- Name: radar_event_limits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_event_limits (
    fingerprint text NOT NULL,
    window_start timestamp with time zone NOT NULL,
    hits integer DEFAULT 0 NOT NULL
);


--
-- Name: radar_event_visitors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_event_visitors (
    day date NOT NULL,
    fingerprint text NOT NULL
);


--
-- Name: radar_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    visitor_id text NOT NULL,
    query text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    fingerprint text,
    CONSTRAINT radar_events_kind_check CHECK ((kind = ANY (ARRAY['view'::text, 'search'::text, 'tech'::text]))),
    CONSTRAINT radar_events_query_check CHECK (((query IS NULL) OR (char_length(query) <= 200))),
    CONSTRAINT radar_events_visitor_id_check CHECK ((char_length(visitor_id) <= 64))
);


--
-- Name: radar_item_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_item_daily (
    day date NOT NULL,
    item_id text NOT NULL,
    views integer DEFAULT 0 NOT NULL
);


--
-- Name: radar_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_items (
    id text NOT NULL,
    data jsonb NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    revision integer DEFAULT 1 NOT NULL
);


--
-- Name: radar_items_public; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_items_public (
    id text NOT NULL,
    data jsonb NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: radar_publication_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_publication_items (
    publication_id uuid NOT NULL,
    item_id text NOT NULL,
    name text NOT NULL,
    ring text NOT NULL,
    quadrant text NOT NULL,
    data jsonb NOT NULL
);


--
-- Name: radar_publications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_publications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    edition integer,
    title text NOT NULL,
    release_date date NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    changelog text DEFAULT ''::text NOT NULL,
    categories jsonb DEFAULT '[]'::jsonb NOT NULL,
    item_count integer DEFAULT 0 NOT NULL,
    checksum text DEFAULT ''::text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_by uuid,
    published_at timestamp with time zone,
    settings jsonb,
    CONSTRAINT radar_publications_changelog_check CHECK ((char_length(changelog) <= 5000)),
    CONSTRAINT radar_publications_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text]))),
    CONSTRAINT radar_publications_title_check CHECK (((char_length(title) >= 3) AND (char_length(title) <= 120)))
);


--
-- Name: radar_publish_policy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_publish_policy (
    id smallint DEFAULT 1 NOT NULL,
    approved_only boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT radar_publish_policy_id_check CHECK ((id = 1))
);


--
-- Name: radar_replace_ops; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_replace_ops (
    idempotency_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    result jsonb NOT NULL
);


--
-- Name: radar_search_miss_dismissals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_search_miss_dismissals (
    query_norm text NOT NULL,
    dismissed_by uuid NOT NULL,
    dismissed_at timestamp with time zone DEFAULT now() NOT NULL,
    reason text,
    CONSTRAINT radar_search_miss_dismissals_query_norm_check CHECK (((length(query_norm) >= 1) AND (length(query_norm) <= 120))),
    CONSTRAINT radar_search_miss_dismissals_reason_check CHECK (((reason IS NULL) OR (length(reason) <= 300)))
);


--
-- Name: radar_search_misses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_search_misses (
    day date NOT NULL,
    query_norm text NOT NULL,
    visitor text NOT NULL,
    hits integer DEFAULT 1 NOT NULL,
    last_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT radar_search_misses_hits_check CHECK ((hits > 0)),
    CONSTRAINT radar_search_misses_query_norm_check CHECK (((length(query_norm) >= 2) AND (length(query_norm) <= 120))),
    CONSTRAINT radar_search_misses_visitor_check CHECK ((visitor ~ '^[0-9a-f]{16}$'::text))
);


--
-- Name: radar_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.radar_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    operation text NOT NULL,
    item_count integer NOT NULL,
    items jsonb NOT NULL,
    categories jsonb,
    settings jsonb
);


--
-- Name: request_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_assignments (
    request_id uuid NOT NULL,
    stage text NOT NULL,
    reviewer_id uuid NOT NULL,
    assigned_by uuid NOT NULL,
    assigned_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT request_assignments_stage_check CHECK ((stage = ANY (ARRAY['triage'::text, 'architecture'::text, 'security'::text, 'financial'::text, 'committee'::text])))
);


--
-- Name: request_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    parent_id uuid,
    author_id uuid NOT NULL,
    body text NOT NULL,
    mentions uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    resolved_at timestamp with time zone,
    resolved_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT request_comments_body_check CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 4000))),
    CONSTRAINT request_comments_mentions_check CHECK ((cardinality(mentions) <= 10))
);


--
-- Name: request_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_decisions (
    id bigint NOT NULL,
    request_id uuid NOT NULL,
    round integer NOT NULL,
    stage text NOT NULL,
    action text NOT NULL,
    actor_id uuid NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT request_decisions_action_check CHECK ((action = ANY (ARRAY['comment'::text, 'assign'::text, 'set_financial'::text, 'advance'::text, 'approve'::text, 'needs_info'::text, 'reject'::text, 'publish'::text, 'reopen'::text, 'attach'::text, 'reply'::text, 'withdraw'::text, 'edit'::text, 'committee_outcome'::text]))),
    CONSTRAINT request_decisions_reason_check CHECK ((length(reason) <= 5000))
);


--
-- Name: request_decisions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.request_decisions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.request_decisions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: request_review_cover; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_review_cover (
    admin_id uuid NOT NULL,
    backup_id uuid NOT NULL,
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT request_review_cover_check CHECK ((backup_id <> admin_id)),
    CONSTRAINT request_review_cover_check1 CHECK (((ends_on >= starts_on) AND (ends_on <= (starts_on + 120)))),
    CONSTRAINT request_review_cover_note_check CHECK ((length(note) <= 300))
);


--
-- Name: request_review_marks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_review_marks (
    request_id uuid NOT NULL,
    round integer NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: request_tracking_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_tracking_settings (
    id boolean DEFAULT true NOT NULL,
    sla_submitted integer DEFAULT 5 NOT NULL,
    sla_in_review integer DEFAULT 10 NOT NULL,
    sla_committee integer DEFAULT 10 NOT NULL,
    due_soon_days integer DEFAULT 2 NOT NULL,
    email_delivery_released boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT request_tracking_settings_due_soon_days_check CHECK (((due_soon_days >= 0) AND (due_soon_days <= 10))),
    CONSTRAINT request_tracking_settings_id_check CHECK (id),
    CONSTRAINT request_tracking_settings_sla_committee_check CHECK (((sla_committee >= 1) AND (sla_committee <= 90))),
    CONSTRAINT request_tracking_settings_sla_in_review_check CHECK (((sla_in_review >= 1) AND (sla_in_review <= 60))),
    CONSTRAINT request_tracking_settings_sla_submitted_check CHECK (((sla_submitted >= 1) AND (sla_submitted <= 60)))
);


--
-- Name: request_update_email_sends; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_update_email_sends (
    request_id uuid NOT NULL,
    stage_key text NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    claimed_at timestamp with time zone,
    code text,
    CONSTRAINT request_update_email_sends_code_check CHECK (((code IS NULL) OR (length(code) <= 40))),
    CONSTRAINT request_update_email_sends_stage_key_check CHECK (((length(stage_key) >= 1) AND (length(stage_key) <= 80))),
    CONSTRAINT request_update_email_sends_title_check CHECK ((length(title) <= 300))
);


--
-- Name: review_cycle_policy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_cycle_policy (
    id bigint NOT NULL,
    ring text NOT NULL,
    criticality text DEFAULT 'normal'::text NOT NULL,
    cycle_days integer NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT review_cycle_policy_criticality_check CHECK ((criticality = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'critical'::text]))),
    CONSTRAINT review_cycle_policy_cycle_days_check CHECK (((cycle_days >= 7) AND (cycle_days <= 1095))),
    CONSTRAINT review_cycle_policy_ring_check CHECK ((ring = ANY (ARRAY['adopt'::text, 'trial'::text, 'assess'::text, 'hold'::text])))
);


--
-- Name: review_cycle_policy_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.review_cycle_policy_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: review_cycle_policy_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.review_cycle_policy_id_seq OWNED BY public.review_cycle_policy.id;


--
-- Name: review_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_events (
    id bigint NOT NULL,
    item_id text NOT NULL,
    kind text NOT NULL,
    old_date date,
    new_date date,
    reason text DEFAULT ''::text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    actor uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT review_events_kind_check CHECK ((kind = ANY (ARRAY['set'::text, 'extend'::text, 'reviewed'::text, 'plan'::text, 'owner'::text, 'notified'::text])))
);


--
-- Name: review_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.review_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: review_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.review_events_id_seq OWNED BY public.review_events.id;


--
-- Name: saved_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.saved_views (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid DEFAULT auth.uid() NOT NULL,
    name text NOT NULL,
    team text DEFAULT ''::text NOT NULL,
    filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    shared boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT saved_views_filters_check CHECK (((jsonb_typeof(filters) = 'object'::text) AND (pg_column_size(filters) < 4000))),
    CONSTRAINT saved_views_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 80))),
    CONSTRAINT saved_views_team_check CHECK ((char_length(team) <= 80))
);


--
-- Name: security_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.security_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    category text NOT NULL,
    severity text NOT NULL,
    action text NOT NULL,
    resource text DEFAULT ''::text NOT NULL,
    request_id text,
    user_id uuid,
    ip_hash text,
    source text NOT NULL,
    trust text NOT NULL,
    details text DEFAULT ''::text NOT NULL,
    CONSTRAINT security_events_action_check CHECK (((length(action) >= 1) AND (length(action) <= 80))),
    CONSTRAINT security_events_category_check CHECK ((category = ANY (ARRAY['unauthorized'::text, 'permission_denied'::text, 'rate_limit'::text, 'ai_security'::text, 'admin_change'::text, 'auth'::text, 'origin_rejected'::text, 'csp_violation'::text, 'suspicious'::text]))),
    CONSTRAINT security_events_details_check CHECK ((length(details) <= 500)),
    CONSTRAINT security_events_ip_hash_check CHECK (((ip_hash IS NULL) OR (ip_hash ~ '^[0-9a-f]{16}$'::text))),
    CONSTRAINT security_events_request_id_check CHECK (((request_id IS NULL) OR (request_id ~ '^[A-Za-z0-9._:-]{1,100}$'::text))),
    CONSTRAINT security_events_resource_check CHECK ((length(resource) <= 200)),
    CONSTRAINT security_events_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'low'::text, 'medium'::text, 'high'::text, 'critical'::text]))),
    CONSTRAINT security_events_source_check CHECK (((length(source) >= 1) AND (length(source) <= 40))),
    CONSTRAINT security_events_trust_check CHECK ((trust = ANY (ARRAY['server'::text, 'client_reported'::text])))
);


--
-- Name: security_events_archive; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.security_events_archive (
    id uuid NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    category text NOT NULL,
    severity text NOT NULL,
    action text NOT NULL,
    resource text NOT NULL,
    request_id text,
    user_id uuid,
    ip_hash text,
    source text NOT NULL,
    trust text NOT NULL,
    details text NOT NULL,
    archived_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: security_setting_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.security_setting_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    requested_by uuid NOT NULL,
    changes jsonb NOT NULL,
    reason text NOT NULL,
    base_version timestamp with time zone NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    applied_at timestamp with time zone,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT security_setting_reviews_check CHECK (((decided_by IS NULL) OR (decided_by <> requested_by))),
    CONSTRAINT security_setting_reviews_reason_check CHECK ((length(btrim(reason)) >= 5)),
    CONSTRAINT security_setting_reviews_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'applied'::text])))
);


--
-- Name: security_viewers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.security_viewers (
    user_id uuid NOT NULL,
    granted_by uuid,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_usage (
    team_id uuid NOT NULL,
    item_id text NOT NULL,
    status text NOT NULL,
    since date DEFAULT CURRENT_DATE NOT NULL,
    note text,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT team_usage_note_check CHECK (((note IS NULL) OR (char_length(note) <= 500))),
    CONSTRAINT team_usage_status_check CHECK ((status = ANY (ARRAY['evaluating'::text, 'using'::text, 'retiring'::text])))
);


--
-- Name: team_usage_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_usage_events (
    id bigint NOT NULL,
    actor uuid,
    action text NOT NULL,
    team_id uuid,
    item_id text,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_usage_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.team_usage_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.team_usage_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: team_webhook_queue_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.team_webhook_queue_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: team_webhook_queue_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.team_webhook_queue_id_seq OWNED BY public.team_webhook_queue.id;


--
-- Name: teams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.teams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    owner_user_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT teams_name_len CHECK (((char_length(btrim(name)) >= 2) AND (char_length(btrim(name)) <= 80)))
);


--
-- Name: tech_assessment_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tech_assessment_events (
    id bigint NOT NULL,
    assessment_id uuid NOT NULL,
    action text NOT NULL,
    actor_id uuid,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tech_assessment_events_action_check CHECK ((action = ANY (ARRAY['create'::text, 'update'::text, 'submit'::text, 'approve'::text, 'return_draft'::text])))
);


--
-- Name: tech_assessment_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.tech_assessment_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.tech_assessment_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: tech_assessment_scores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tech_assessment_scores (
    assessment_id uuid NOT NULL,
    criterion_key text NOT NULL,
    score integer NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    CONSTRAINT tech_assessment_scores_note_check CHECK ((length(note) <= 1000)),
    CONSTRAINT tech_assessment_scores_score_check CHECK (((score >= 1) AND (score <= 5)))
);


--
-- Name: tech_assessments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tech_assessments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    assessor_id uuid NOT NULL,
    rationale text DEFAULT ''::text NOT NULL,
    evidence_links jsonb DEFAULT '[]'::jsonb NOT NULL,
    next_review_date date,
    weighted_score numeric(4,2),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tech_assessments_rationale_check CHECK ((length(rationale) <= 4000)),
    CONSTRAINT tech_assessments_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'in_review'::text, 'approved'::text])))
);


--
-- Name: tech_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tech_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text NOT NULL,
    helpful boolean NOT NULL,
    reasons text[] DEFAULT '{}'::text[] NOT NULL,
    comment text,
    voter text NOT NULL,
    voter_kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tech_feedback_check CHECK (((NOT helpful) OR ((cardinality(reasons) = 0) AND (comment IS NULL)))),
    CONSTRAINT tech_feedback_comment_check CHECK (((comment IS NULL) OR ((length(comment) >= 1) AND (length(comment) <= 500) AND (comment !~ '[<>]'::text)))),
    CONSTRAINT tech_feedback_item_id_check CHECK (((length(item_id) >= 1) AND (length(item_id) <= 120))),
    CONSTRAINT tech_feedback_reasons_check CHECK (((reasons <@ ARRAY['outdated'::text, 'missing_info'::text, 'unclear'::text, 'wrong_ring'::text]) AND (cardinality(reasons) <= 4))),
    CONSTRAINT tech_feedback_voter_check CHECK ((voter ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT tech_feedback_voter_kind_check CHECK ((voter_kind = ANY (ARRAY['browser'::text, 'account'::text])))
);


--
-- Name: tech_feedback_salt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tech_feedback_salt (
    id boolean DEFAULT true NOT NULL,
    salt text DEFAULT encode(extensions.gen_random_bytes(32), 'hex'::text) NOT NULL,
    CONSTRAINT tech_feedback_salt_id_check CHECK (id)
);


--
-- Name: tech_feedback_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tech_feedback_settings (
    id boolean DEFAULT true NOT NULL,
    summary_delivery_released boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tech_feedback_settings_id_check CHECK (id)
);


--
-- Name: tech_feedback_summary_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tech_feedback_summary_runs (
    month text NOT NULL,
    ran_at timestamp with time zone DEFAULT now() NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: technology_access_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.technology_access_state (
    item_id text NOT NULL,
    creator_id uuid,
    owner_id uuid,
    created_on date,
    assigned_by uuid,
    assigned_at timestamp with time zone
);


--
-- Name: technology_cybersecurity_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.technology_cybersecurity_grants (
    user_id uuid NOT NULL,
    granted_by uuid NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: technology_lifecycle; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.technology_lifecycle (
    item_id text NOT NULL,
    eol_product text,
    eol_cycle text,
    package_ecosystem text,
    package_name text,
    release_notes_url text,
    sources_updated_by uuid,
    sources_updated_at timestamp with time zone,
    eol_matched text,
    eol_label text,
    eol_releases jsonb DEFAULT '[]'::jsonb NOT NULL,
    eol_checked_at timestamp with time zone,
    eol_error text,
    advisory_count integer,
    advisory_more boolean DEFAULT false NOT NULL,
    advisory_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    advisories_checked_at timestamp with time zone,
    advisory_error text,
    licence text,
    licence_version text,
    licence_checked_at timestamp with time zone,
    licence_error text,
    licence_previous text,
    licence_changed_at timestamp with time zone,
    checked_at timestamp with time zone,
    CONSTRAINT technology_lifecycle_advisory_count_check CHECK ((advisory_count >= 0)),
    CONSTRAINT technology_lifecycle_advisory_error_check CHECK ((length(advisory_error) <= 60)),
    CONSTRAINT technology_lifecycle_advisory_ids_check CHECK (((jsonb_typeof(advisory_ids) = 'array'::text) AND (jsonb_array_length(advisory_ids) <= 50))),
    CONSTRAINT technology_lifecycle_check CHECK (((package_ecosystem IS NULL) = (package_name IS NULL))),
    CONSTRAINT technology_lifecycle_eol_cycle_check CHECK ((eol_cycle ~ '^[A-Za-z0-9][A-Za-z0-9._+ -]{0,39}$'::text)),
    CONSTRAINT technology_lifecycle_eol_error_check CHECK ((length(eol_error) <= 60)),
    CONSTRAINT technology_lifecycle_eol_product_check CHECK ((eol_product ~ '^[a-z0-9][a-z0-9._+-]{0,79}$'::text)),
    CONSTRAINT technology_lifecycle_eol_releases_check CHECK (((jsonb_typeof(eol_releases) = 'array'::text) AND (length((eol_releases)::text) <= 40000))),
    CONSTRAINT technology_lifecycle_licence_check CHECK ((length(licence) <= 200)),
    CONSTRAINT technology_lifecycle_licence_error_check CHECK ((length(licence_error) <= 60)),
    CONSTRAINT technology_lifecycle_licence_previous_check CHECK ((length(licence_previous) <= 200)),
    CONSTRAINT technology_lifecycle_licence_version_check CHECK ((length(licence_version) <= 100)),
    CONSTRAINT technology_lifecycle_package_ecosystem_check CHECK ((package_ecosystem = ANY (ARRAY['npm'::text, 'PyPI'::text, 'Maven'::text, 'Go'::text, 'crates.io'::text, 'NuGet'::text, 'RubyGems'::text]))),
    CONSTRAINT technology_lifecycle_package_name_check CHECK ((package_name ~ '^[A-Za-z0-9@][A-Za-z0-9@/._:+~-]{0,213}$'::text)),
    CONSTRAINT technology_lifecycle_release_notes_url_check CHECK (((length(release_notes_url) <= 500) AND (release_notes_url ~ '^https://[^\s/@:]+\.[^\s/@:]+(/\S*)?$'::text)))
);


--
-- Name: technology_review_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.technology_review_receipts (
    id bigint NOT NULL,
    item_id text NOT NULL,
    actor uuid NOT NULL,
    completed_on date NOT NULL,
    transaction_id bigint NOT NULL
);


--
-- Name: technology_review_receipts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.technology_review_receipts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.technology_review_receipts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: technology_stewardship; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.technology_stewardship (
    item_id text NOT NULL,
    owner_user_id uuid,
    owner_team text DEFAULT ''::text NOT NULL,
    criticality text DEFAULT 'normal'::text NOT NULL,
    next_review date,
    last_reviewed date,
    plan_kind text DEFAULT 'none'::text NOT NULL,
    replacement_id text,
    migration_milestone text DEFAULT ''::text NOT NULL,
    sunset_date date,
    dependencies text[] DEFAULT '{}'::text[] NOT NULL,
    adr_links text[] DEFAULT '{}'::text[] NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    relations jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT technology_stewardship_adr_links_check CHECK ((cardinality(adr_links) <= 20)),
    CONSTRAINT technology_stewardship_criticality_check CHECK ((criticality = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'critical'::text]))),
    CONSTRAINT technology_stewardship_dependencies_check CHECK ((cardinality(dependencies) <= 50)),
    CONSTRAINT technology_stewardship_migration_milestone_check CHECK ((length(migration_milestone) <= 500)),
    CONSTRAINT technology_stewardship_owner_team_check CHECK ((length(owner_team) <= 120)),
    CONSTRAINT technology_stewardship_plan_kind_check CHECK ((plan_kind = ANY (ARRAY['none'::text, 'adoption'::text, 'deprecation'::text])))
);


--
-- Name: ticket_connector; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ticket_connector (
    id smallint DEFAULT 1 NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    provider text,
    jira_site text,
    jira_project text,
    jira_issue_type text,
    azdo_org text,
    azdo_project text,
    azdo_work_item_type text,
    events text[] DEFAULT ARRAY['committee_approved'::text, 'committee_rejected'::text, 'committee_changes_requested'::text, 'ring_hold'::text] NOT NULL,
    test_status text DEFAULT 'untested'::text NOT NULL,
    last_test_at timestamp with time zone,
    last_error text,
    delivery_released boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT ticket_connector_azdo_org_check CHECK ((azdo_org ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,48}[A-Za-z0-9])?$'::text)),
    CONSTRAINT ticket_connector_azdo_project_check CHECK ((azdo_project ~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$'::text)),
    CONSTRAINT ticket_connector_azdo_work_item_type_check CHECK ((azdo_work_item_type ~ '^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$'::text)),
    CONSTRAINT ticket_connector_enabled_complete CHECK (((NOT enabled) OR ((test_status = 'ok'::text) AND (((provider = 'jira'::text) AND (jira_site IS NOT NULL) AND (jira_project IS NOT NULL) AND (jira_issue_type IS NOT NULL)) OR ((provider = 'azure_devops'::text) AND (azdo_org IS NOT NULL) AND (azdo_project IS NOT NULL) AND (azdo_work_item_type IS NOT NULL)))))),
    CONSTRAINT ticket_connector_events_check CHECK ((events <@ ARRAY['committee_approved'::text, 'committee_rejected'::text, 'committee_changes_requested'::text, 'ring_hold'::text])),
    CONSTRAINT ticket_connector_id_check CHECK ((id = 1)),
    CONSTRAINT ticket_connector_jira_issue_type_check CHECK ((jira_issue_type ~ '^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$'::text)),
    CONSTRAINT ticket_connector_jira_project_check CHECK ((jira_project ~ '^[A-Z][A-Z0-9_]{1,9}$'::text)),
    CONSTRAINT ticket_connector_jira_site_check CHECK ((jira_site ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$'::text)),
    CONSTRAINT ticket_connector_last_error_check CHECK ((char_length(last_error) <= 200)),
    CONSTRAINT ticket_connector_provider_check CHECK ((provider = ANY (ARRAY['jira'::text, 'azure_devops'::text]))),
    CONSTRAINT ticket_connector_test_status_check CHECK ((test_status = ANY (ARRAY['untested'::text, 'ok'::text, 'failed'::text])))
);


--
-- Name: ticket_queue_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ticket_queue ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ticket_queue_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: usage_aliases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_aliases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id text,
    ecosystem text DEFAULT 'any'::text NOT NULL,
    alias text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT usage_aliases_alias_check CHECK ((alias ~ '^[a-z0-9@][a-z0-9@/._:+-]{0,212}\*?$'::text)),
    CONSTRAINT usage_aliases_ecosystem_check CHECK ((ecosystem = ANY (ARRAY['any'::text, 'npm'::text, 'maven'::text, 'gradle'::text, 'pypi'::text, 'go'::text, 'docker'::text, 'nuget'::text])))
);


--
-- Name: usage_findings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_findings (
    repo_id bigint NOT NULL,
    ecosystem text NOT NULL,
    package text NOT NULL,
    version text,
    manifest text NOT NULL,
    CONSTRAINT usage_findings_ecosystem_check CHECK ((ecosystem = ANY (ARRAY['npm'::text, 'maven'::text, 'gradle'::text, 'pypi'::text, 'go'::text, 'docker'::text, 'nuget'::text]))),
    CONSTRAINT usage_findings_manifest_check CHECK (((length(manifest) >= 1) AND (length(manifest) <= 300))),
    CONSTRAINT usage_findings_package_check CHECK (((length(package) >= 1) AND (length(package) <= 214))),
    CONSTRAINT usage_findings_version_check CHECK ((length(version) <= 100))
);


--
-- Name: usage_orgs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_orgs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org text NOT NULL,
    token_secret text DEFAULT 'USAGE_GITHUB_TOKEN'::text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_scan_at timestamp with time zone,
    last_attempt_at timestamp with time zone,
    last_status text,
    last_error text,
    scan_requested boolean DEFAULT false NOT NULL,
    lease_token uuid,
    lease_until timestamp with time zone,
    CONSTRAINT usage_orgs_last_error_check CHECK ((length(last_error) <= 200)),
    CONSTRAINT usage_orgs_last_status_check CHECK ((last_status = ANY (ARRAY['complete'::text, 'partial'::text, 'failed'::text]))),
    CONSTRAINT usage_orgs_org_check CHECK ((org ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$'::text)),
    CONSTRAINT usage_orgs_token_secret_check CHECK ((token_secret ~ '^USAGE_GITHUB_TOKEN(_[A-Z0-9]{1,32})?$'::text))
);


--
-- Name: usage_repos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_repos (
    id bigint NOT NULL,
    org_id uuid NOT NULL,
    name text NOT NULL,
    pushed_at timestamp with time zone,
    scanned_at timestamp with time zone DEFAULT now() NOT NULL,
    manifests integer DEFAULT 0 NOT NULL,
    truncated boolean DEFAULT false NOT NULL,
    CONSTRAINT usage_repos_manifests_check CHECK ((manifests >= 0)),
    CONSTRAINT usage_repos_name_check CHECK ((name ~ '^[A-Za-z0-9_.-]{1,100}$'::text))
);


--
-- Name: usage_repos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.usage_repos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.usage_repos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: user_follow_scopes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_follow_scopes (
    user_id uuid NOT NULL,
    quadrants text[] DEFAULT '{}'::text[] NOT NULL,
    rings text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_follow_scopes_quadrants_check CHECK ((cardinality(quadrants) <= 20)),
    CONSTRAINT user_follow_scopes_rings_check CHECK ((rings <@ ARRAY['adopt'::text, 'trial'::text, 'assess'::text, 'hold'::text]))
);


--
-- Name: user_follows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_follows (
    user_id uuid NOT NULL,
    item_ids text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    role public.app_role NOT NULL
);


--
-- Name: webhook_channels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhook_channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    url text NOT NULL,
    events text[] DEFAULT '{ring_move}'::text[] NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    tested_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    url_secret text,
    test_status text DEFAULT 'untested'::text NOT NULL,
    last_test_at timestamp with time zone,
    CONSTRAINT webhook_channels_events_check CHECK ((events <@ ARRAY['ring_move'::text, 'added'::text, 'removed'::text, 'assessment_approved'::text, 'committee_decision'::text, 'request_submitted'::text, 'request_decided'::text, 'evaluation_summary'::text])),
    CONSTRAINT webhook_channels_kind_check CHECK ((kind = ANY (ARRAY['slack'::text, 'teams'::text]))),
    CONSTRAINT webhook_channels_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 100))),
    CONSTRAINT webhook_channels_test_status_check CHECK ((test_status = ANY (ARRAY['untested'::text, 'ok'::text, 'failed'::text]))),
    CONSTRAINT webhook_channels_url_secret_check CHECK (((url_secret IS NULL) OR (url_secret ~ '^TEAMS_WEBHOOK_URL(_[A-Z0-9]{1,20})?$'::text)))
);


--
-- Name: webhook_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhook_deliveries (
    queue_id bigint NOT NULL,
    channel_id uuid NOT NULL,
    status text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    sent_at timestamp with time zone,
    next_attempt_at timestamp with time zone,
    CONSTRAINT webhook_deliveries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'dead'::text])))
);


--
-- Name: notification_outbox id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_outbox ALTER COLUMN id SET DEFAULT nextval('public.notification_outbox_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: review_cycle_policy id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_cycle_policy ALTER COLUMN id SET DEFAULT nextval('public.review_cycle_policy_id_seq'::regclass);


--
-- Name: review_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_events ALTER COLUMN id SET DEFAULT nextval('public.review_events_id_seq'::regclass);


--
-- Name: team_webhook_queue id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_webhook_queue ALTER COLUMN id SET DEFAULT nextval('public.team_webhook_queue_id_seq'::regclass);


--
-- Name: admin_account_action_requests admin_account_action_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_account_action_requests
    ADD CONSTRAINT admin_account_action_requests_pkey PRIMARY KEY (id);


--
-- Name: admin_activity admin_activity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_activity
    ADD CONSTRAINT admin_activity_pkey PRIMARY KEY (id);


--
-- Name: admin_bootstrap admin_bootstrap_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_bootstrap
    ADD CONSTRAINT admin_bootstrap_pkey PRIMARY KEY (id);


--
-- Name: admin_change_reviews admin_change_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_change_reviews
    ADD CONSTRAINT admin_change_reviews_pkey PRIMARY KEY (activity_id);


--
-- Name: admin_credential_requests admin_credential_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_credential_requests
    ADD CONSTRAINT admin_credential_requests_pkey PRIMARY KEY (id);


--
-- Name: admin_identity_executions admin_identity_executions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_identity_executions
    ADD CONSTRAINT admin_identity_executions_pkey PRIMARY KEY (request_id);


--
-- Name: admin_identity_reconciliations admin_identity_reconciliations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_identity_reconciliations
    ADD CONSTRAINT admin_identity_reconciliations_pkey PRIMARY KEY (id);


--
-- Name: admin_identity_rollout admin_identity_rollout_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_identity_rollout
    ADD CONSTRAINT admin_identity_rollout_pkey PRIMARY KEY (id);


--
-- Name: adopt_clearances adopt_clearances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adopt_clearances
    ADD CONSTRAINT adopt_clearances_pkey PRIMARY KEY (id);


--
-- Name: adopt_security_reviews adopt_security_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adopt_security_reviews
    ADD CONSTRAINT adopt_security_reviews_pkey PRIMARY KEY (id);


--
-- Name: ai_account_blocks ai_account_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_account_blocks
    ADD CONSTRAINT ai_account_blocks_pkey PRIMARY KEY (user_id);


--
-- Name: ai_block_history ai_block_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_block_history
    ADD CONSTRAINT ai_block_history_pkey PRIMARY KEY (id);


--
-- Name: ai_dashboard_panel_pins ai_dashboard_panel_pins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_dashboard_panel_pins
    ADD CONSTRAINT ai_dashboard_panel_pins_pkey PRIMARY KEY (panel_id, user_id);


--
-- Name: ai_dashboard_panels ai_dashboard_panels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_dashboard_panels
    ADD CONSTRAINT ai_dashboard_panels_pkey PRIMARY KEY (id);


--
-- Name: ai_provider_settings ai_provider_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_provider_settings
    ADD CONSTRAINT ai_provider_settings_pkey PRIMARY KEY (id);


--
-- Name: ai_security_events ai_security_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_security_events
    ADD CONSTRAINT ai_security_events_pkey PRIMARY KEY (id);


--
-- Name: ai_suggestion_requests ai_suggestion_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_suggestion_requests
    ADD CONSTRAINT ai_suggestion_requests_pkey PRIMARY KEY (suggestion_id, item_key);


--
-- Name: ai_suggestions ai_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_suggestions
    ADD CONSTRAINT ai_suggestions_pkey PRIMARY KEY (id);


--
-- Name: ai_trends_requests ai_trends_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_trends_requests
    ADD CONSTRAINT ai_trends_requests_pkey PRIMARY KEY (request_key);


--
-- Name: ai_trends_state ai_trends_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_trends_state
    ADD CONSTRAINT ai_trends_state_pkey PRIMARY KEY (id);


--
-- Name: ai_usage ai_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage
    ADD CONSTRAINT ai_usage_pkey PRIMARY KEY (id);


--
-- Name: ai_usage ai_usage_user_id_request_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage
    ADD CONSTRAINT ai_usage_user_id_request_key_key UNIQUE (user_id, request_key);


--
-- Name: ai_user_limits ai_user_limits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_user_limits
    ADD CONSTRAINT ai_user_limits_pkey PRIMARY KEY (id);


--
-- Name: api_keys api_keys_key_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_key_hash_key UNIQUE (key_hash);


--
-- Name: api_keys api_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);


--
-- Name: api_rate_limits api_rate_limits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_rate_limits
    ADD CONSTRAINT api_rate_limits_pkey PRIMARY KEY (client_hash, endpoint, window_start);


--
-- Name: architecture_snapshots architecture_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.architecture_snapshots
    ADD CONSTRAINT architecture_snapshots_pkey PRIMARY KEY (id);


--
-- Name: assessment_criteria assessment_criteria_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assessment_criteria
    ADD CONSTRAINT assessment_criteria_pkey PRIMARY KEY (key);


--
-- Name: assistant_logs assistant_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_logs
    ADD CONSTRAINT assistant_logs_pkey PRIMARY KEY (id);


--
-- Name: demo_snapshots demo_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.demo_snapshots
    ADD CONSTRAINT demo_snapshots_pkey PRIMARY KEY (id);


--
-- Name: dependency_advisories dependency_advisories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dependency_advisories
    ADD CONSTRAINT dependency_advisories_pkey PRIMARY KEY (fingerprint);


--
-- Name: dependency_ingest_nonces dependency_ingest_nonces_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dependency_ingest_nonces
    ADD CONSTRAINT dependency_ingest_nonces_pkey PRIMARY KEY (nonce);


--
-- Name: dependency_monitor_settings dependency_monitor_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dependency_monitor_settings
    ADD CONSTRAINT dependency_monitor_settings_pkey PRIMARY KEY (id);


--
-- Name: dependency_scan_reports dependency_scan_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dependency_scan_reports
    ADD CONSTRAINT dependency_scan_reports_pkey PRIMARY KEY (id);


--
-- Name: dependency_scan_reports dependency_scan_reports_repository_run_id_run_attempt_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dependency_scan_reports
    ADD CONSTRAINT dependency_scan_reports_repository_run_id_run_attempt_key UNIQUE (repository, run_id, run_attempt);


--
-- Name: digest_email_sends digest_email_sends_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digest_email_sends
    ADD CONSTRAINT digest_email_sends_pkey PRIMARY KEY (user_id, week);


--
-- Name: editor_quadrants editor_quadrants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.editor_quadrants
    ADD CONSTRAINT editor_quadrants_pkey PRIMARY KEY (user_id, quadrant);


--
-- Name: email_topics email_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_topics
    ADD CONSTRAINT email_topics_pkey PRIMARY KEY (key);


--
-- Name: evaluation_reminder_email_sends evaluation_reminder_email_sends_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.evaluation_reminder_email_sends
    ADD CONSTRAINT evaluation_reminder_email_sends_pkey PRIMARY KEY (user_id, month);


--
-- Name: evaluation_reminder_runs evaluation_reminder_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.evaluation_reminder_runs
    ADD CONSTRAINT evaluation_reminder_runs_pkey PRIMARY KEY (month);


--
-- Name: evaluation_reminder_settings evaluation_reminder_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.evaluation_reminder_settings
    ADD CONSTRAINT evaluation_reminder_settings_pkey PRIMARY KEY (id);


--
-- Name: exit_plan_events exit_plan_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exit_plan_events
    ADD CONSTRAINT exit_plan_events_pkey PRIMARY KEY (id);


--
-- Name: exit_plan_reminder_runs exit_plan_reminder_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exit_plan_reminder_runs
    ADD CONSTRAINT exit_plan_reminder_runs_pkey PRIMARY KEY (week);


--
-- Name: exit_plan_steps exit_plan_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exit_plan_steps
    ADD CONSTRAINT exit_plan_steps_pkey PRIMARY KEY (id);


--
-- Name: exit_plans exit_plans_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exit_plans
    ADD CONSTRAINT exit_plans_item_id_key UNIQUE (item_id);


--
-- Name: exit_plans exit_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exit_plans
    ADD CONSTRAINT exit_plans_pkey PRIMARY KEY (id);


--
-- Name: external_references external_references_item_id_provider_url_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_references
    ADD CONSTRAINT external_references_item_id_provider_url_key UNIQUE (item_id, provider, url);


--
-- Name: external_references external_references_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_references
    ADD CONSTRAINT external_references_pkey PRIMARY KEY (id);


--
-- Name: feature_flag_events feature_flag_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_flag_events
    ADD CONSTRAINT feature_flag_events_pkey PRIMARY KEY (id);


--
-- Name: feature_flags feature_flags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_flags
    ADD CONSTRAINT feature_flags_pkey PRIMARY KEY (key);


--
-- Name: feature_registry feature_registry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_registry
    ADD CONSTRAINT feature_registry_pkey PRIMARY KEY (key);


--
-- Name: gov_actions gov_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_actions
    ADD CONSTRAINT gov_actions_pkey PRIMARY KEY (id);


--
-- Name: gov_attendance gov_attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_attendance
    ADD CONSTRAINT gov_attendance_pkey PRIMARY KEY (meeting_id, member_id);


--
-- Name: gov_circulations gov_circulations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_circulations
    ADD CONSTRAINT gov_circulations_pkey PRIMARY KEY (item_id);


--
-- Name: gov_decisions gov_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_decisions
    ADD CONSTRAINT gov_decisions_pkey PRIMARY KEY (id);


--
-- Name: gov_exceptions gov_exceptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_exceptions
    ADD CONSTRAINT gov_exceptions_pkey PRIMARY KEY (id);


--
-- Name: gov_items gov_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_items
    ADD CONSTRAINT gov_items_pkey PRIMARY KEY (id);


--
-- Name: gov_items gov_items_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_items
    ADD CONSTRAINT gov_items_ref_key UNIQUE (ref);


--
-- Name: gov_meetings gov_meetings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_meetings
    ADD CONSTRAINT gov_meetings_pkey PRIMARY KEY (id);


--
-- Name: gov_members gov_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_members
    ADD CONSTRAINT gov_members_pkey PRIMARY KEY (id);


--
-- Name: gov_members gov_members_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_members
    ADD CONSTRAINT gov_members_user_id_key UNIQUE (user_id);


--
-- Name: gov_minutes gov_minutes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_minutes
    ADD CONSTRAINT gov_minutes_pkey PRIMARY KEY (meeting_id);


--
-- Name: gov_recusals gov_recusals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_recusals
    ADD CONSTRAINT gov_recusals_pkey PRIMARY KEY (item_id, member_id);


--
-- Name: gov_settings gov_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_settings
    ADD CONSTRAINT gov_settings_pkey PRIMARY KEY (id);


--
-- Name: gov_targets gov_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_targets
    ADD CONSTRAINT gov_targets_pkey PRIMARY KEY (id);


--
-- Name: gov_votes gov_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_votes
    ADD CONSTRAINT gov_votes_pkey PRIMARY KEY (item_id, member_id);


--
-- Name: governance_policy governance_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.governance_policy
    ADD CONSTRAINT governance_policy_pkey PRIMARY KEY (id);


--
-- Name: integration_connectors integration_connectors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.integration_connectors
    ADD CONSTRAINT integration_connectors_pkey PRIMARY KEY (key);


--
-- Name: item_comments item_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_comments
    ADD CONSTRAINT item_comments_pkey PRIMARY KEY (id);


--
-- Name: lifecycle_licence_notice_queue lifecycle_licence_notice_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lifecycle_licence_notice_queue
    ADD CONSTRAINT lifecycle_licence_notice_queue_pkey PRIMARY KEY (event_key);


--
-- Name: lifecycle_state lifecycle_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lifecycle_state
    ADD CONSTRAINT lifecycle_state_pkey PRIMARY KEY (id);


--
-- Name: notification_outbox notification_outbox_event_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_outbox
    ADD CONSTRAINT notification_outbox_event_key_key UNIQUE (event_key);


--
-- Name: notification_outbox notification_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_outbox
    ADD CONSTRAINT notification_outbox_pkey PRIMARY KEY (id);


--
-- Name: notification_preferences notification_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_pkey PRIMARY KEY (user_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_user_id_dedupe_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_dedupe_key_key UNIQUE (user_id, dedupe_key);


--
-- Name: ops_error_daily ops_error_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_error_daily
    ADD CONSTRAINT ops_error_daily_pkey PRIMARY KEY (group_id, day);


--
-- Name: ops_error_groups ops_error_groups_fingerprint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_error_groups
    ADD CONSTRAINT ops_error_groups_fingerprint_key UNIQUE (fingerprint);


--
-- Name: ops_error_groups ops_error_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_error_groups
    ADD CONSTRAINT ops_error_groups_pkey PRIMARY KEY (id);


--
-- Name: ops_health_checks ops_health_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_health_checks
    ADD CONSTRAINT ops_health_checks_pkey PRIMARY KEY (id);


--
-- Name: ops_incidents ops_incidents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_incidents
    ADD CONSTRAINT ops_incidents_pkey PRIMARY KEY (id);


--
-- Name: ops_service_state ops_service_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_service_state
    ADD CONSTRAINT ops_service_state_pkey PRIMARY KEY (service);


--
-- Name: ops_services ops_services_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_services
    ADD CONSTRAINT ops_services_pkey PRIMARY KEY (key);


--
-- Name: perm_audit perm_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_audit
    ADD CONSTRAINT perm_audit_pkey PRIMARY KEY (id);


--
-- Name: perm_group_members perm_group_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_group_members
    ADD CONSTRAINT perm_group_members_pkey PRIMARY KEY (group_id, user_id);


--
-- Name: perm_group_quadrants perm_group_quadrants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_group_quadrants
    ADD CONSTRAINT perm_group_quadrants_pkey PRIMARY KEY (group_id, quadrant_id);


--
-- Name: perm_group_technologies perm_group_technologies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_group_technologies
    ADD CONSTRAINT perm_group_technologies_pkey PRIMARY KEY (group_id, item_id);


--
-- Name: perm_groups perm_groups_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_groups
    ADD CONSTRAINT perm_groups_name_key UNIQUE (name);


--
-- Name: perm_groups perm_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_groups
    ADD CONSTRAINT perm_groups_pkey PRIMARY KEY (id);


--
-- Name: perm_service_grants perm_service_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_service_grants
    ADD CONSTRAINT perm_service_grants_pkey PRIMARY KEY (subject_type, subject_id, service_key);


--
-- Name: perm_services perm_services_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_services
    ADD CONSTRAINT perm_services_pkey PRIMARY KEY (key);


--
-- Name: perm_user_quadrants perm_user_quadrants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_user_quadrants
    ADD CONSTRAINT perm_user_quadrants_pkey PRIMARY KEY (user_id, quadrant_id);


--
-- Name: perm_user_technologies perm_user_technologies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_user_technologies
    ADD CONSTRAINT perm_user_technologies_pkey PRIMARY KEY (user_id, item_id);


--
-- Name: public_holidays public_holidays_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.public_holidays
    ADD CONSTRAINT public_holidays_pkey PRIMARY KEY (day);


--
-- Name: quarterly_report_schedule quarterly_report_schedule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quarterly_report_schedule
    ADD CONSTRAINT quarterly_report_schedule_pkey PRIMARY KEY (id);


--
-- Name: radar_analytics_salt radar_analytics_salt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_analytics_salt
    ADD CONSTRAINT radar_analytics_salt_pkey PRIMARY KEY (day);


--
-- Name: radar_change_events radar_change_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_change_events
    ADD CONSTRAINT radar_change_events_pkey PRIMARY KEY (id);


--
-- Name: radar_config radar_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_config
    ADD CONSTRAINT radar_config_pkey PRIMARY KEY (key);


--
-- Name: radar_current_publication radar_current_publication_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_current_publication
    ADD CONSTRAINT radar_current_publication_pkey PRIMARY KEY (id);


--
-- Name: radar_event_daily radar_event_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_event_daily
    ADD CONSTRAINT radar_event_daily_pkey PRIMARY KEY (day);


--
-- Name: radar_event_hourly radar_event_hourly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_event_hourly
    ADD CONSTRAINT radar_event_hourly_pkey PRIMARY KEY (hour);


--
-- Name: radar_event_limits radar_event_limits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_event_limits
    ADD CONSTRAINT radar_event_limits_pkey PRIMARY KEY (fingerprint, window_start);


--
-- Name: radar_event_visitors radar_event_visitors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_event_visitors
    ADD CONSTRAINT radar_event_visitors_pkey PRIMARY KEY (day, fingerprint);


--
-- Name: radar_events radar_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_events
    ADD CONSTRAINT radar_events_pkey PRIMARY KEY (id);


--
-- Name: radar_item_daily radar_item_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_item_daily
    ADD CONSTRAINT radar_item_daily_pkey PRIMARY KEY (day, item_id);


--
-- Name: radar_items radar_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_items
    ADD CONSTRAINT radar_items_pkey PRIMARY KEY (id);


--
-- Name: radar_items_public radar_items_public_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_items_public
    ADD CONSTRAINT radar_items_public_pkey PRIMARY KEY (id);


--
-- Name: radar_publication_items radar_publication_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_publication_items
    ADD CONSTRAINT radar_publication_items_pkey PRIMARY KEY (publication_id, item_id);


--
-- Name: radar_publications radar_publications_edition_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_publications
    ADD CONSTRAINT radar_publications_edition_key UNIQUE (edition);


--
-- Name: radar_publications radar_publications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_publications
    ADD CONSTRAINT radar_publications_pkey PRIMARY KEY (id);


--
-- Name: radar_publish_policy radar_publish_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_publish_policy
    ADD CONSTRAINT radar_publish_policy_pkey PRIMARY KEY (id);


--
-- Name: radar_replace_ops radar_replace_ops_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_replace_ops
    ADD CONSTRAINT radar_replace_ops_pkey PRIMARY KEY (idempotency_key);


--
-- Name: radar_search_miss_dismissals radar_search_miss_dismissals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_search_miss_dismissals
    ADD CONSTRAINT radar_search_miss_dismissals_pkey PRIMARY KEY (query_norm);


--
-- Name: radar_search_misses radar_search_misses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_search_misses
    ADD CONSTRAINT radar_search_misses_pkey PRIMARY KEY (day, query_norm, visitor);


--
-- Name: radar_snapshots radar_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_snapshots
    ADD CONSTRAINT radar_snapshots_pkey PRIMARY KEY (id);


--
-- Name: request_assignments request_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_assignments
    ADD CONSTRAINT request_assignments_pkey PRIMARY KEY (request_id, stage);


--
-- Name: request_comments request_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_comments
    ADD CONSTRAINT request_comments_pkey PRIMARY KEY (id);


--
-- Name: request_decisions request_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_decisions
    ADD CONSTRAINT request_decisions_pkey PRIMARY KEY (id);


--
-- Name: request_review_cover request_review_cover_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_review_cover
    ADD CONSTRAINT request_review_cover_pkey PRIMARY KEY (admin_id);


--
-- Name: request_review_marks request_review_marks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_review_marks
    ADD CONSTRAINT request_review_marks_pkey PRIMARY KEY (request_id, round);


--
-- Name: request_tracking_settings request_tracking_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_tracking_settings
    ADD CONSTRAINT request_tracking_settings_pkey PRIMARY KEY (id);


--
-- Name: request_update_email_sends request_update_email_sends_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_update_email_sends
    ADD CONSTRAINT request_update_email_sends_pkey PRIMARY KEY (request_id, stage_key, user_id);


--
-- Name: review_cycle_policy review_cycle_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_cycle_policy
    ADD CONSTRAINT review_cycle_policy_pkey PRIMARY KEY (id);


--
-- Name: review_cycle_policy review_cycle_policy_ring_criticality_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_cycle_policy
    ADD CONSTRAINT review_cycle_policy_ring_criticality_key UNIQUE (ring, criticality);


--
-- Name: review_events review_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_events
    ADD CONSTRAINT review_events_pkey PRIMARY KEY (id);


--
-- Name: saved_views saved_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saved_views
    ADD CONSTRAINT saved_views_pkey PRIMARY KEY (id);


--
-- Name: security_events_archive security_events_archive_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.security_events_archive
    ADD CONSTRAINT security_events_archive_pkey PRIMARY KEY (id);


--
-- Name: security_events security_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.security_events
    ADD CONSTRAINT security_events_pkey PRIMARY KEY (id);


--
-- Name: security_setting_reviews security_setting_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.security_setting_reviews
    ADD CONSTRAINT security_setting_reviews_pkey PRIMARY KEY (id);


--
-- Name: security_viewers security_viewers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.security_viewers
    ADD CONSTRAINT security_viewers_pkey PRIMARY KEY (user_id);


--
-- Name: team_usage_events team_usage_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_usage_events
    ADD CONSTRAINT team_usage_events_pkey PRIMARY KEY (id);


--
-- Name: team_usage team_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_usage
    ADD CONSTRAINT team_usage_pkey PRIMARY KEY (team_id, item_id);


--
-- Name: team_webhook_queue team_webhook_queue_change_event_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_webhook_queue
    ADD CONSTRAINT team_webhook_queue_change_event_id_key UNIQUE (change_event_id);


--
-- Name: team_webhook_queue team_webhook_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_webhook_queue
    ADD CONSTRAINT team_webhook_queue_pkey PRIMARY KEY (id);


--
-- Name: teams teams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (id);


--
-- Name: tech_assessment_events tech_assessment_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_assessment_events
    ADD CONSTRAINT tech_assessment_events_pkey PRIMARY KEY (id);


--
-- Name: tech_assessment_scores tech_assessment_scores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_assessment_scores
    ADD CONSTRAINT tech_assessment_scores_pkey PRIMARY KEY (assessment_id, criterion_key);


--
-- Name: tech_assessments tech_assessments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_assessments
    ADD CONSTRAINT tech_assessments_pkey PRIMARY KEY (id);


--
-- Name: tech_feedback tech_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_feedback
    ADD CONSTRAINT tech_feedback_pkey PRIMARY KEY (id);


--
-- Name: tech_feedback_salt tech_feedback_salt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_feedback_salt
    ADD CONSTRAINT tech_feedback_salt_pkey PRIMARY KEY (id);


--
-- Name: tech_feedback_settings tech_feedback_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_feedback_settings
    ADD CONSTRAINT tech_feedback_settings_pkey PRIMARY KEY (id);


--
-- Name: tech_feedback_summary_runs tech_feedback_summary_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_feedback_summary_runs
    ADD CONSTRAINT tech_feedback_summary_runs_pkey PRIMARY KEY (month);


--
-- Name: technology_access_state technology_access_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_access_state
    ADD CONSTRAINT technology_access_state_pkey PRIMARY KEY (item_id);


--
-- Name: technology_cybersecurity_grants technology_cybersecurity_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_cybersecurity_grants
    ADD CONSTRAINT technology_cybersecurity_grants_pkey PRIMARY KEY (user_id);


--
-- Name: technology_lifecycle technology_lifecycle_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_lifecycle
    ADD CONSTRAINT technology_lifecycle_pkey PRIMARY KEY (item_id);


--
-- Name: technology_requests technology_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_requests
    ADD CONSTRAINT technology_requests_pkey PRIMARY KEY (id);


--
-- Name: technology_review_receipts technology_review_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_review_receipts
    ADD CONSTRAINT technology_review_receipts_pkey PRIMARY KEY (id);


--
-- Name: technology_stewardship technology_stewardship_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_stewardship
    ADD CONSTRAINT technology_stewardship_pkey PRIMARY KEY (item_id);


--
-- Name: ticket_connector ticket_connector_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_connector
    ADD CONSTRAINT ticket_connector_pkey PRIMARY KEY (id);


--
-- Name: ticket_queue ticket_queue_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_queue
    ADD CONSTRAINT ticket_queue_once UNIQUE (event, source_ref);


--
-- Name: ticket_queue ticket_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_queue
    ADD CONSTRAINT ticket_queue_pkey PRIMARY KEY (id);


--
-- Name: usage_aliases usage_aliases_ecosystem_alias_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_aliases
    ADD CONSTRAINT usage_aliases_ecosystem_alias_key UNIQUE (ecosystem, alias);


--
-- Name: usage_aliases usage_aliases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_aliases
    ADD CONSTRAINT usage_aliases_pkey PRIMARY KEY (id);


--
-- Name: usage_findings usage_findings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_findings
    ADD CONSTRAINT usage_findings_pkey PRIMARY KEY (repo_id, ecosystem, package, manifest);


--
-- Name: usage_orgs usage_orgs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_orgs
    ADD CONSTRAINT usage_orgs_pkey PRIMARY KEY (id);


--
-- Name: usage_repos usage_repos_org_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_repos
    ADD CONSTRAINT usage_repos_org_id_name_key UNIQUE (org_id, name);


--
-- Name: usage_repos usage_repos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_repos
    ADD CONSTRAINT usage_repos_pkey PRIMARY KEY (id);


--
-- Name: user_follow_scopes user_follow_scopes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_follow_scopes
    ADD CONSTRAINT user_follow_scopes_pkey PRIMARY KEY (user_id);


--
-- Name: user_follows user_follows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_follows
    ADD CONSTRAINT user_follows_pkey PRIMARY KEY (user_id);


--
-- Name: user_roles user_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (id);


--
-- Name: user_roles user_roles_user_id_role_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_role_key UNIQUE (user_id, role);


--
-- Name: webhook_channels webhook_channels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_channels
    ADD CONSTRAINT webhook_channels_pkey PRIMARY KEY (id);


--
-- Name: webhook_channels webhook_channels_teams_secret_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.webhook_channels
    ADD CONSTRAINT webhook_channels_teams_secret_check CHECK (((kind <> 'teams'::text) OR ((url_secret IS NOT NULL) AND (url = ''::text)))) NOT VALID;


--
-- Name: webhook_deliveries webhook_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_pkey PRIMARY KEY (queue_id, channel_id);


--
-- Name: admin_activity_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX admin_activity_created_idx ON public.admin_activity USING btree (created_at DESC);


--
-- Name: admin_credential_requests_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX admin_credential_requests_pending ON public.admin_credential_requests USING btree (status, created_at DESC);


--
-- Name: adopt_clearances_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adopt_clearances_item ON public.adopt_clearances USING btree (item_id) WHERE (used_at IS NULL);


--
-- Name: adopt_clearances_request; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adopt_clearances_request ON public.adopt_clearances USING btree (request_id) WHERE (used_at IS NULL);


--
-- Name: adopt_security_reviews_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adopt_security_reviews_by_idx ON public.adopt_security_reviews USING btree (reviewed_by);


--
-- Name: adopt_security_reviews_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX adopt_security_reviews_item_idx ON public.adopt_security_reviews USING btree (item_id, reviewed_at DESC);


--
-- Name: ai_block_history_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_block_history_user_time ON public.ai_block_history USING btree (user_id, blocked_at DESC);


--
-- Name: ai_dashboard_panel_pins_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_dashboard_panel_pins_user_idx ON public.ai_dashboard_panel_pins USING btree (user_id);


--
-- Name: ai_dashboard_panels_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_dashboard_panels_owner_idx ON public.ai_dashboard_panels USING btree (owner_id);


--
-- Name: ai_security_events_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_security_events_user_time ON public.ai_security_events USING btree (user_id, occurred_at DESC);


--
-- Name: ai_suggestions_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_suggestions_created_idx ON public.ai_suggestions USING btree (created_at DESC);


--
-- Name: ai_suggestions_period_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_suggestions_period_idx ON public.ai_suggestions USING btree (period, kind) WHERE (period IS NOT NULL);


--
-- Name: ai_suggestions_scheduled_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ai_suggestions_scheduled_once ON public.ai_suggestions USING btree (kind, lang, period) WHERE scheduled;


--
-- Name: ai_usage_analytics_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_usage_analytics_idx ON public.ai_usage USING btree (started_at DESC, provider, model);


--
-- Name: ai_usage_running_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_usage_running_idx ON public.ai_usage USING btree (status) WHERE (status = 'running'::text);


--
-- Name: ai_usage_started_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_usage_started_idx ON public.ai_usage USING btree (started_at);


--
-- Name: ai_usage_user_started_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_usage_user_started_idx ON public.ai_usage USING btree (user_id, started_at);


--
-- Name: api_rate_limits_window; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX api_rate_limits_window ON public.api_rate_limits USING btree (window_start);


--
-- Name: architecture_snapshots_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX architecture_snapshots_created ON public.architecture_snapshots USING btree (created_at DESC);


--
-- Name: architecture_snapshots_first_run; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX architecture_snapshots_first_run ON public.architecture_snapshots USING btree (deployment_id) WHERE (source = 'first_run'::text);


--
-- Name: architecture_snapshots_manual_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX architecture_snapshots_manual_by ON public.architecture_snapshots USING btree (created_by, created_at) WHERE (source = 'manual'::text);


--
-- Name: assistant_logs_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assistant_logs_created_idx ON public.assistant_logs USING btree (created_at DESC);


--
-- Name: dependency_advisories_last_report_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dependency_advisories_last_report_id_fk_idx ON public.dependency_advisories USING btree (last_report_id);


--
-- Name: exit_plan_events_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exit_plan_events_plan ON public.exit_plan_events USING btree (plan_id, id DESC);


--
-- Name: exit_plan_steps_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exit_plan_steps_plan ON public.exit_plan_steps USING btree (plan_id, "position");


--
-- Name: feature_flag_events_key_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX feature_flag_events_key_fk_idx ON public.feature_flag_events USING btree (key);


--
-- Name: gov_actions_decision_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_actions_decision_idx ON public.gov_actions USING btree (decision_id);


--
-- Name: gov_actions_item_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_actions_item_id_idx ON public.gov_actions USING btree (item_id);


--
-- Name: gov_actions_owner_member_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_actions_owner_member_idx ON public.gov_actions USING btree (owner_member);


--
-- Name: gov_attendance_member_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_attendance_member_id_idx ON public.gov_attendance USING btree (member_id);


--
-- Name: gov_decisions_decided_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_decisions_decided_idx ON public.gov_decisions USING btree (decided_at);


--
-- Name: gov_decisions_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_decisions_item_idx ON public.gov_decisions USING btree (item_id);


--
-- Name: gov_decisions_meeting_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_decisions_meeting_id_idx ON public.gov_decisions USING btree (meeting_id);


--
-- Name: gov_exceptions_decision_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_exceptions_decision_id_idx ON public.gov_exceptions USING btree (decision_id);


--
-- Name: gov_exceptions_technology_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_exceptions_technology_id_idx ON public.gov_exceptions USING btree (technology_id);


--
-- Name: gov_items_meeting_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_items_meeting_idx ON public.gov_items USING btree (meeting_id);


--
-- Name: gov_items_presenter_member_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_items_presenter_member_idx ON public.gov_items USING btree (presenter_member);


--
-- Name: gov_items_request_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_items_request_id_idx ON public.gov_items USING btree (request_id);


--
-- Name: gov_items_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_items_status_idx ON public.gov_items USING btree (status);


--
-- Name: gov_items_technology_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_items_technology_idx ON public.gov_items USING btree (technology_id);


--
-- Name: gov_recusals_member_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_recusals_member_id_idx ON public.gov_recusals USING btree (member_id);


--
-- Name: gov_targets_owner_member_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_targets_owner_member_idx ON public.gov_targets USING btree (owner_member);


--
-- Name: gov_votes_member_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gov_votes_member_id_idx ON public.gov_votes USING btree (member_id);


--
-- Name: item_comments_item_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX item_comments_item_id_fk_idx ON public.item_comments USING btree (item_id);


--
-- Name: item_comments_parent_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX item_comments_parent_id_fk_idx ON public.item_comments USING btree (parent_id);


--
-- Name: lifecycle_licence_notice_queue_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX lifecycle_licence_notice_queue_pending_idx ON public.lifecycle_licence_notice_queue USING btree (held_at) WHERE (settled_at IS NULL);


--
-- Name: notifications_outbox_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_outbox_id_fk_idx ON public.notifications USING btree (outbox_id);


--
-- Name: notifications_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_idx ON public.notifications USING btree (user_id, created_at DESC);


--
-- Name: ops_error_groups_last_seen_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_error_groups_last_seen_idx ON public.ops_error_groups USING btree (last_seen DESC);


--
-- Name: ops_health_checks_service_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_health_checks_service_time_idx ON public.ops_health_checks USING btree (service, checked_at DESC);


--
-- Name: ops_incidents_service_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_incidents_service_fk_idx ON public.ops_incidents USING btree (service);


--
-- Name: ops_incidents_started_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_incidents_started_idx ON public.ops_incidents USING btree (started_at DESC);


--
-- Name: perm_group_technologies_item_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX perm_group_technologies_item_id_fk_idx ON public.perm_group_technologies USING btree (item_id);


--
-- Name: perm_groups_one_cyber_group; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX perm_groups_one_cyber_group ON public.perm_groups USING btree (grants_cyber_approval) WHERE grants_cyber_approval;


--
-- Name: perm_service_grants_service_key_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX perm_service_grants_service_key_fk_idx ON public.perm_service_grants USING btree (service_key);


--
-- Name: perm_user_technologies_item_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX perm_user_technologies_item_id_fk_idx ON public.perm_user_technologies USING btree (item_id);


--
-- Name: radar_change_events_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX radar_change_events_item_idx ON public.radar_change_events USING btree (item_id, created_at DESC);


--
-- Name: radar_current_publication_publication_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX radar_current_publication_publication_id_fk_idx ON public.radar_current_publication USING btree (publication_id);


--
-- Name: radar_events_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX radar_events_created_idx ON public.radar_events USING btree (created_at DESC);


--
-- Name: radar_events_fp_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX radar_events_fp_time ON public.radar_events USING btree (fingerprint, created_at DESC);


--
-- Name: radar_events_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX radar_events_time ON public.radar_events USING btree (created_at);


--
-- Name: request_assignments_reviewer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX request_assignments_reviewer ON public.request_assignments USING btree (reviewer_id);


--
-- Name: request_comments_parent_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX request_comments_parent_id_idx ON public.request_comments USING btree (parent_id);


--
-- Name: request_comments_request_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX request_comments_request_idx ON public.request_comments USING btree (request_id, created_at);


--
-- Name: request_decisions_one_publish; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX request_decisions_one_publish ON public.request_decisions USING btree (request_id) WHERE (action = 'publish'::text);


--
-- Name: request_decisions_one_vote; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX request_decisions_one_vote ON public.request_decisions USING btree (request_id, round, actor_id) WHERE ((action = 'approve'::text) AND (stage = 'committee'::text));


--
-- Name: request_decisions_request; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX request_decisions_request ON public.request_decisions USING btree (request_id, id);


--
-- Name: review_events_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_events_item_idx ON public.review_events USING btree (item_id, created_at DESC);


--
-- Name: saved_views_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX saved_views_owner_idx ON public.saved_views USING btree (owner_id);


--
-- Name: security_events_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX security_events_time_idx ON public.security_events USING btree (occurred_at DESC);


--
-- Name: team_usage_item_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX team_usage_item_id_fk_idx ON public.team_usage USING btree (item_id);


--
-- Name: teams_name_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX teams_name_uq ON public.teams USING btree (lower(btrim(name)));


--
-- Name: tech_assessment_events_assessment_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tech_assessment_events_assessment_id_fk_idx ON public.tech_assessment_events USING btree (assessment_id);


--
-- Name: tech_assessment_scores_criterion_key_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tech_assessment_scores_criterion_key_fk_idx ON public.tech_assessment_scores USING btree (criterion_key);


--
-- Name: tech_assessments_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tech_assessments_item_idx ON public.tech_assessments USING btree (item_id, created_at DESC);


--
-- Name: tech_feedback_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tech_feedback_created_idx ON public.tech_feedback USING btree (created_at);


--
-- Name: tech_feedback_voter_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tech_feedback_voter_idx ON public.tech_feedback USING btree (voter, item_id, created_at DESC);


--
-- Name: technology_requests_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX technology_requests_owner ON public.technology_requests USING btree (user_id, created_at DESC);


--
-- Name: technology_requests_stage; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX technology_requests_stage ON public.technology_requests USING btree (stage, stage_due_at);


--
-- Name: technology_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX technology_requests_status ON public.technology_requests USING btree (status, created_at DESC);


--
-- Name: ticket_queue_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ticket_queue_due ON public.ticket_queue USING btree (id) WHERE (status = ANY (ARRAY['pending'::text, 'failed'::text]));


--
-- Name: ticket_queue_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ticket_queue_item ON public.ticket_queue USING btree (item_id) WHERE (item_id IS NOT NULL);


--
-- Name: usage_aliases_item_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX usage_aliases_item_id_idx ON public.usage_aliases USING btree (item_id);


--
-- Name: usage_findings_package_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX usage_findings_package_idx ON public.usage_findings USING btree (ecosystem, package);


--
-- Name: usage_orgs_org_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX usage_orgs_org_key ON public.usage_orgs USING btree (lower(org));


--
-- Name: user_roles_one_role_per_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_roles_one_role_per_user ON public.user_roles USING btree (user_id);


--
-- Name: webhook_deliveries_channel_id_fk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX webhook_deliveries_channel_id_fk_idx ON public.webhook_deliveries USING btree (channel_id);


--
-- Name: admin_activity admin_activity_no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER admin_activity_no_change BEFORE DELETE OR UPDATE ON public.admin_activity FOR EACH ROW EXECUTE FUNCTION public.admin_activity_immutable();


--
-- Name: admin_activity admin_activity_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER admin_activity_no_truncate BEFORE TRUNCATE ON public.admin_activity FOR EACH STATEMENT EXECUTE FUNCTION public.admin_activity_no_truncate();


--
-- Name: user_roles admin_identity_role_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER admin_identity_role_guard BEFORE INSERT OR DELETE OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.admin_identity_role_guard();


--
-- Name: ai_dashboard_panel_pins ai_dashboard_panel_pins_feature_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_dashboard_panel_pins_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.ai_dashboard_panel_pins FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('ai_dashboard_builder');


--
-- Name: ai_dashboard_panel_pins ai_dashboard_panel_pins_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_dashboard_panel_pins_touch BEFORE UPDATE ON public.ai_dashboard_panel_pins FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panel_pins_touch();


--
-- Name: ai_dashboard_panels ai_dashboard_panels_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_dashboard_panels_audit AFTER INSERT OR DELETE OR UPDATE ON public.ai_dashboard_panels FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panels_audit();


--
-- Name: ai_dashboard_panels ai_dashboard_panels_feature_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_dashboard_panels_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.ai_dashboard_panels FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('ai_dashboard_builder');


--
-- Name: ai_dashboard_panels ai_dashboard_panels_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_dashboard_panels_limit BEFORE INSERT ON public.ai_dashboard_panels FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panels_limit();


--
-- Name: ai_dashboard_panels ai_dashboard_panels_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_dashboard_panels_touch BEFORE UPDATE ON public.ai_dashboard_panels FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panels_touch();


--
-- Name: architecture_snapshots architecture_snapshots_keep_newest; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER architecture_snapshots_keep_newest AFTER INSERT ON public.architecture_snapshots FOR EACH STATEMENT EXECUTE FUNCTION public.architecture_snapshots_keep_newest();


--
-- Name: tech_assessments assessment_review_date; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER assessment_review_date AFTER INSERT OR UPDATE OF next_review_date ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION public.review_date_from_assessment();


--
-- Name: tech_assessments assessment_review_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER assessment_review_limit BEFORE INSERT OR UPDATE ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION public.technology_review_guard();


--
-- Name: evaluation_reminder_runs evaluation_reminder_runs_webhook; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER evaluation_reminder_runs_webhook AFTER INSERT ON public.evaluation_reminder_runs FOR EACH ROW EXECUTE FUNCTION public.webhook_evaluation_enqueue();


--
-- Name: exit_plan_events exit_plan_events_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER exit_plan_events_append_only BEFORE DELETE OR UPDATE ON public.exit_plan_events FOR EACH ROW EXECUTE FUNCTION public.review_events_append_only();


--
-- Name: exit_plan_events exit_plan_events_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER exit_plan_events_no_truncate BEFORE TRUNCATE ON public.exit_plan_events FOR EACH STATEMENT EXECUTE FUNCTION public.review_events_append_only();


--
-- Name: external_references external_reference_service_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER external_reference_service_write BEFORE INSERT OR DELETE OR UPDATE ON public.external_references FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('integrations_center');


--
-- Name: external_references external_references_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER external_references_audit AFTER INSERT OR DELETE OR UPDATE ON public.external_references FOR EACH ROW EXECUTE FUNCTION public.integration_audit();


--
-- Name: feature_flag_events feature_event_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER feature_event_no_truncate BEFORE TRUNCATE ON public.feature_flag_events FOR EACH STATEMENT EXECUTE FUNCTION public.feature_event_immutable();


--
-- Name: feature_flag_events feature_event_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER feature_event_no_update BEFORE DELETE OR UPDATE ON public.feature_flag_events FOR EACH ROW EXECUTE FUNCTION public.feature_event_immutable();


--
-- Name: user_follows follows_service_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER follows_service_write BEFORE INSERT OR DELETE OR UPDATE ON public.user_follows FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('follows');


--
-- Name: radar_config home_layout_write_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER home_layout_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION public.home_layout_write_guard();


--
-- Name: admin_identity_reconciliations identity_evidence_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER identity_evidence_immutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.admin_identity_reconciliations FOR EACH STATEMENT EXECUTE FUNCTION public.admin_identity_evidence_immutable();


--
-- Name: admin_identity_rollout identity_rollout_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER identity_rollout_guard BEFORE DELETE OR UPDATE ON public.admin_identity_rollout FOR EACH ROW EXECUTE FUNCTION public.admin_identity_rollout_guard();


--
-- Name: integration_connectors integration_connectors_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER integration_connectors_audit AFTER UPDATE ON public.integration_connectors FOR EACH ROW EXECUTE FUNCTION public.integration_audit();


--
-- Name: integration_connectors integration_connectors_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER integration_connectors_guard BEFORE UPDATE ON public.integration_connectors FOR EACH ROW EXECUTE FUNCTION public.integration_connectors_guard();


--
-- Name: integration_connectors integration_service_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER integration_service_write BEFORE INSERT OR DELETE OR UPDATE ON public.integration_connectors FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('integrations_center');


--
-- Name: item_comments item_comments_mentions; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER item_comments_mentions AFTER INSERT ON public.item_comments FOR EACH ROW EXECUTE FUNCTION public.item_comment_notify_mentions();


--
-- Name: ai_usage ops_capture_ai_failure; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_capture_ai_failure AFTER UPDATE OF status ON public.ai_usage FOR EACH ROW EXECUTE FUNCTION public.ops_capture_integration_failure();


--
-- Name: digest_email_sends ops_capture_email_failure; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_capture_email_failure AFTER INSERT OR UPDATE OF code ON public.digest_email_sends FOR EACH ROW EXECUTE FUNCTION public.ops_capture_integration_failure();


--
-- Name: webhook_deliveries ops_capture_webhook_failure; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_capture_webhook_failure AFTER INSERT OR UPDATE OF status, last_error ON public.webhook_deliveries FOR EACH ROW EXECUTE FUNCTION public.ops_capture_integration_failure();


--
-- Name: ops_error_groups ops_error_groups_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_error_groups_no_truncate BEFORE TRUNCATE ON public.ops_error_groups FOR EACH STATEMENT EXECUTE FUNCTION public.ops_history_lock();


--
-- Name: ops_health_checks ops_health_checks_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_health_checks_lock BEFORE DELETE OR UPDATE ON public.ops_health_checks FOR EACH ROW EXECUTE FUNCTION public.ops_history_lock();


--
-- Name: ops_health_checks ops_health_checks_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_health_checks_no_truncate BEFORE TRUNCATE ON public.ops_health_checks FOR EACH STATEMENT EXECUTE FUNCTION public.ops_history_lock();


--
-- Name: ops_incidents ops_incidents_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_incidents_lock BEFORE DELETE OR UPDATE ON public.ops_incidents FOR EACH ROW EXECUTE FUNCTION public.ops_history_lock();


--
-- Name: ops_incidents ops_incidents_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ops_incidents_no_truncate BEFORE TRUNCATE ON public.ops_incidents FOR EACH STATEMENT EXECUTE FUNCTION public.ops_history_lock();


--
-- Name: radar_config perm_categories_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER perm_categories_sync AFTER INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION public.perm_categories_sync_trigger();


--
-- Name: radar_change_events radar_change_events_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_change_events_no_truncate BEFORE TRUNCATE ON public.radar_change_events FOR EACH STATEMENT EXECUTE FUNCTION public.radar_change_events_immutable();


--
-- Name: radar_change_events radar_change_events_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_change_events_no_update BEFORE DELETE OR UPDATE ON public.radar_change_events FOR EACH ROW EXECUTE FUNCTION public.radar_change_events_immutable();


--
-- Name: radar_change_events radar_change_events_notify; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_change_events_notify AFTER INSERT ON public.radar_change_events FOR EACH ROW EXECUTE FUNCTION public.notify_on_change_event();


--
-- Name: radar_change_events radar_change_events_team_webhook; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_change_events_team_webhook AFTER INSERT ON public.radar_change_events FOR EACH ROW EXECUTE FUNCTION public.team_webhook_enqueue();


--
-- Name: radar_config radar_config_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_config_activity AFTER INSERT OR DELETE OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION public.log_radar_change();


--
-- Name: radar_config radar_config_restore_preserve; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_config_restore_preserve BEFORE INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION public.security_settings_restore_preserve();


--
-- Name: radar_config radar_config_security_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_config_security_guard BEFORE INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION public.security_settings_guard();


--
-- Name: radar_config radar_config_validate_logo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_config_validate_logo BEFORE INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION public.radar_config_validate_logo();


--
-- Name: radar_current_publication radar_current_publication_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_current_publication_refresh AFTER INSERT OR UPDATE ON public.radar_current_publication FOR EACH ROW EXECUTE FUNCTION public.radar_current_publication_refresh();


--
-- Name: radar_items radar_items_00_access_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_00_access_state AFTER INSERT ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.technology_access_state_on_item();


--
-- Name: radar_items radar_items_00_technology_policy; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_00_technology_policy BEFORE INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.technology_item_guard();


--
-- Name: radar_items radar_items_01_perm_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_01_perm_guard BEFORE INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.perm_radar_items_guard();


--
-- Name: radar_items radar_items_02_adopt_gate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_02_adopt_gate BEFORE INSERT OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.radar_items_adopt_gate();


--
-- Name: radar_items radar_items_activity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_activity AFTER INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.log_radar_change();


--
-- Name: radar_items radar_items_change_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_change_event AFTER INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.radar_items_record_event();


--
-- Name: radar_items radar_items_public_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_public_sync AFTER INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.sync_radar_item_public();


--
-- Name: radar_items radar_items_review_date; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_review_date AFTER INSERT OR UPDATE OF data ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.review_date_from_item();


--
-- Name: radar_items radar_items_revision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_revision BEFORE UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.radar_items_bump_revision();


--
-- Name: radar_items radar_items_team_hold_notify; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_team_hold_notify AFTER UPDATE OF data ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.team_usage_hold_notify();


--
-- Name: radar_items radar_items_zz_exit_plan_on_hold; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_zz_exit_plan_on_hold AFTER INSERT OR UPDATE OF data ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.radar_items_exit_plan_on_hold();


--
-- Name: radar_publication_items radar_publication_items_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_publication_items_immutable BEFORE DELETE OR UPDATE ON public.radar_publication_items FOR EACH ROW EXECUTE FUNCTION public.radar_publications_immutable();


--
-- Name: radar_publications radar_publications_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_publications_immutable BEFORE DELETE OR UPDATE ON public.radar_publications FOR EACH ROW EXECUTE FUNCTION public.radar_publications_immutable();


--
-- Name: radar_publications radar_publications_notify; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_publications_notify AFTER UPDATE ON public.radar_publications FOR EACH ROW EXECUTE FUNCTION public.notify_on_publication();


--
-- Name: request_assignments request_assignments_cover; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER request_assignments_cover BEFORE INSERT OR UPDATE OF reviewer_id ON public.request_assignments FOR EACH ROW EXECUTE FUNCTION public.request_assignment_cover();


--
-- Name: request_decisions request_decisions_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER request_decisions_no_truncate BEFORE TRUNCATE ON public.request_decisions FOR EACH STATEMENT EXECUTE FUNCTION public.request_decisions_immutable();


--
-- Name: request_decisions request_decisions_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER request_decisions_no_update BEFORE DELETE OR UPDATE ON public.request_decisions FOR EACH ROW WHEN ((pg_trigger_depth() < 1)) EXECUTE FUNCTION public.request_decisions_immutable();


--
-- Name: request_decisions request_decisions_review_mark; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER request_decisions_review_mark AFTER INSERT ON public.request_decisions FOR EACH ROW EXECUTE FUNCTION public.request_review_mark();


--
-- Name: review_events review_events_no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER review_events_no_change BEFORE DELETE OR UPDATE ON public.review_events FOR EACH ROW EXECUTE FUNCTION public.review_events_append_only();


--
-- Name: saved_views saved_views_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER saved_views_audit AFTER INSERT OR DELETE OR UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION public.saved_views_audit();


--
-- Name: saved_views saved_views_feature_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER saved_views_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('saved_views');


--
-- Name: saved_views saved_views_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER saved_views_touch BEFORE UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION public.saved_views_touch();


--
-- Name: security_events_archive security_events_archive_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER security_events_archive_immutable BEFORE DELETE OR UPDATE ON public.security_events_archive FOR EACH ROW EXECUTE FUNCTION public.security_events_immutable();


--
-- Name: security_events_archive security_events_archive_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER security_events_archive_no_truncate BEFORE TRUNCATE ON public.security_events_archive FOR EACH STATEMENT EXECUTE FUNCTION public.security_events_immutable();


--
-- Name: security_events security_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER security_events_immutable BEFORE DELETE OR UPDATE ON public.security_events FOR EACH ROW EXECUTE FUNCTION public.security_events_immutable();


--
-- Name: security_events security_events_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER security_events_no_truncate BEFORE TRUNCATE ON public.security_events FOR EACH STATEMENT EXECUTE FUNCTION public.security_events_immutable();


--
-- Name: security_viewers security_viewers_feature_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER security_viewers_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.security_viewers FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('security_audit');


--
-- Name: technology_stewardship stewardship_00_review_date; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER stewardship_00_review_date BEFORE INSERT ON public.technology_stewardship FOR EACH ROW EXECUTE FUNCTION public.review_date_from_stewardship();


--
-- Name: technology_stewardship stewardship_review_date; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER stewardship_review_date AFTER INSERT OR UPDATE OF next_review ON public.technology_stewardship FOR EACH ROW EXECUTE FUNCTION public.review_date_from_stewardship();


--
-- Name: tech_assessment_events tech_assessment_events_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER tech_assessment_events_no_update BEFORE DELETE OR UPDATE OR TRUNCATE ON public.tech_assessment_events FOR EACH STATEMENT EXECUTE FUNCTION public.assessment_events_immutable();


--
-- Name: tech_assessments tech_assessments_webhook; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER tech_assessments_webhook AFTER UPDATE OF status ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION public.webhook_assessment_enqueue();


--
-- Name: review_cycle_policy technology_cycle_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_cycle_limit BEFORE INSERT OR UPDATE ON public.review_cycle_policy FOR EACH ROW EXECUTE FUNCTION public.technology_cycle_guard();


--
-- Name: technology_review_receipts technology_receipts_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_receipts_immutable BEFORE DELETE OR UPDATE ON public.technology_review_receipts FOR EACH ROW EXECUTE FUNCTION public.review_events_append_only();


--
-- Name: technology_requests technology_requests_01_perm_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_01_perm_guard BEFORE INSERT ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.perm_requests_guard();


--
-- Name: technology_requests technology_requests_defaults; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_defaults BEFORE INSERT OR UPDATE ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.technology_requests_defaults();


--
-- Name: technology_requests technology_requests_mentions; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_mentions AFTER UPDATE OF conversation ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.request_notify_mentions();


--
-- Name: technology_requests technology_requests_move_reason; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_move_reason BEFORE INSERT OR UPDATE OF payload ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.technology_requests_move_reason();


--
-- Name: technology_requests technology_requests_notify_admins; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_notify_admins AFTER INSERT ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.notify_admins_new_request();


--
-- Name: technology_requests technology_requests_notify_cyber; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_notify_cyber AFTER INSERT OR UPDATE OF payload ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.technology_requests_notify_cyber();


--
-- Name: technology_requests technology_requests_notify_stage_f5; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_notify_stage_f5 AFTER UPDATE OF stage, status ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.notify_request_stage_change_f5();


--
-- Name: technology_requests technology_requests_track_notify; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_track_notify AFTER INSERT OR UPDATE ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.request_track_notify();


--
-- Name: technology_requests technology_requests_webhook; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_webhook AFTER INSERT OR UPDATE OF status ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.webhook_request_enqueue();


--
-- Name: technology_requests technology_requests_zz_sla_freeze; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_zz_sla_freeze BEFORE INSERT OR UPDATE ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.technology_requests_sla_freeze();


--
-- Name: technology_stewardship technology_review_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_review_limit BEFORE INSERT OR UPDATE ON public.technology_stewardship FOR EACH ROW EXECUTE FUNCTION public.technology_review_guard();


--
-- Name: gov_decisions ticket_on_gov_decision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ticket_on_gov_decision AFTER INSERT ON public.gov_decisions FOR EACH ROW EXECUTE FUNCTION public.ticket_on_gov_decision();


--
-- Name: radar_change_events ticket_on_ring_hold; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ticket_on_ring_hold AFTER INSERT ON public.radar_change_events FOR EACH ROW EXECUTE FUNCTION public.ticket_on_ring_hold();


--
-- Name: user_roles user_roles_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER user_roles_audit AFTER INSERT OR DELETE OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.log_role_change();


--
-- Name: user_roles user_roles_guard_last_admin; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER user_roles_guard_last_admin BEFORE DELETE OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.guard_last_admin();


--
-- Name: notification_preferences weekly_preference_service_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER weekly_preference_service_write BEFORE INSERT OR UPDATE ON public.notification_preferences FOR EACH ROW EXECUTE FUNCTION public.weekly_preference_feature_gate();


--
-- Name: adopt_clearances adopt_clearances_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adopt_clearances
    ADD CONSTRAINT adopt_clearances_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.technology_requests(id) ON DELETE CASCADE;


--
-- Name: adopt_security_reviews adopt_security_reviews_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adopt_security_reviews
    ADD CONSTRAINT adopt_security_reviews_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: adopt_security_reviews adopt_security_reviews_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.adopt_security_reviews
    ADD CONSTRAINT adopt_security_reviews_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id) ON DELETE RESTRICT;


--
-- Name: ai_dashboard_panel_pins ai_dashboard_panel_pins_panel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_dashboard_panel_pins
    ADD CONSTRAINT ai_dashboard_panel_pins_panel_id_fkey FOREIGN KEY (panel_id) REFERENCES public.ai_dashboard_panels(id) ON DELETE CASCADE;


--
-- Name: ai_suggestion_requests ai_suggestion_requests_suggestion_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_suggestion_requests
    ADD CONSTRAINT ai_suggestion_requests_suggestion_id_fkey FOREIGN KEY (suggestion_id) REFERENCES public.ai_suggestions(id) ON DELETE CASCADE;


--
-- Name: architecture_snapshots architecture_snapshots_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.architecture_snapshots
    ADD CONSTRAINT architecture_snapshots_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: dependency_advisories dependency_advisories_last_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dependency_advisories
    ADD CONSTRAINT dependency_advisories_last_report_id_fkey FOREIGN KEY (last_report_id) REFERENCES public.dependency_scan_reports(id);


--
-- Name: exit_plan_steps exit_plan_steps_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exit_plan_steps
    ADD CONSTRAINT exit_plan_steps_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.exit_plans(id) ON DELETE CASCADE;


--
-- Name: external_references external_references_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_references
    ADD CONSTRAINT external_references_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: feature_flag_events feature_flag_events_key_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_flag_events
    ADD CONSTRAINT feature_flag_events_key_fkey FOREIGN KEY (key) REFERENCES public.feature_registry(key);


--
-- Name: feature_flags feature_flags_key_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_flags
    ADD CONSTRAINT feature_flags_key_fkey FOREIGN KEY (key) REFERENCES public.feature_registry(key);


--
-- Name: gov_actions gov_actions_decision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_actions
    ADD CONSTRAINT gov_actions_decision_id_fkey FOREIGN KEY (decision_id) REFERENCES public.gov_decisions(id) ON DELETE CASCADE;


--
-- Name: gov_actions gov_actions_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_actions
    ADD CONSTRAINT gov_actions_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.gov_items(id) ON DELETE CASCADE;


--
-- Name: gov_actions gov_actions_owner_member_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_actions
    ADD CONSTRAINT gov_actions_owner_member_fkey FOREIGN KEY (owner_member) REFERENCES public.gov_members(id) ON DELETE SET NULL;


--
-- Name: gov_attendance gov_attendance_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_attendance
    ADD CONSTRAINT gov_attendance_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.gov_meetings(id) ON DELETE CASCADE;


--
-- Name: gov_attendance gov_attendance_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_attendance
    ADD CONSTRAINT gov_attendance_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.gov_members(id) ON DELETE CASCADE;


--
-- Name: gov_circulations gov_circulations_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_circulations
    ADD CONSTRAINT gov_circulations_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.gov_items(id) ON DELETE CASCADE;


--
-- Name: gov_decisions gov_decisions_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_decisions
    ADD CONSTRAINT gov_decisions_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.gov_items(id) ON DELETE CASCADE;


--
-- Name: gov_decisions gov_decisions_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_decisions
    ADD CONSTRAINT gov_decisions_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.gov_meetings(id) ON DELETE SET NULL;


--
-- Name: gov_exceptions gov_exceptions_decision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_exceptions
    ADD CONSTRAINT gov_exceptions_decision_id_fkey FOREIGN KEY (decision_id) REFERENCES public.gov_decisions(id) ON DELETE SET NULL;


--
-- Name: gov_exceptions gov_exceptions_technology_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_exceptions
    ADD CONSTRAINT gov_exceptions_technology_id_fkey FOREIGN KEY (technology_id) REFERENCES public.radar_items(id) ON DELETE SET NULL;


--
-- Name: gov_items gov_items_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_items
    ADD CONSTRAINT gov_items_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.gov_meetings(id) ON DELETE SET NULL;


--
-- Name: gov_items gov_items_presenter_member_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_items
    ADD CONSTRAINT gov_items_presenter_member_fkey FOREIGN KEY (presenter_member) REFERENCES public.gov_members(id) ON DELETE SET NULL;


--
-- Name: gov_items gov_items_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_items
    ADD CONSTRAINT gov_items_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.technology_requests(id) ON DELETE SET NULL;


--
-- Name: gov_items gov_items_technology_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_items
    ADD CONSTRAINT gov_items_technology_id_fkey FOREIGN KEY (technology_id) REFERENCES public.radar_items(id) ON DELETE SET NULL;


--
-- Name: gov_minutes gov_minutes_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_minutes
    ADD CONSTRAINT gov_minutes_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.gov_meetings(id) ON DELETE CASCADE;


--
-- Name: gov_recusals gov_recusals_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_recusals
    ADD CONSTRAINT gov_recusals_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.gov_items(id) ON DELETE CASCADE;


--
-- Name: gov_recusals gov_recusals_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_recusals
    ADD CONSTRAINT gov_recusals_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.gov_members(id) ON DELETE CASCADE;


--
-- Name: gov_targets gov_targets_owner_member_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_targets
    ADD CONSTRAINT gov_targets_owner_member_fkey FOREIGN KEY (owner_member) REFERENCES public.gov_members(id) ON DELETE SET NULL;


--
-- Name: gov_votes gov_votes_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_votes
    ADD CONSTRAINT gov_votes_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.gov_items(id) ON DELETE CASCADE;


--
-- Name: gov_votes gov_votes_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gov_votes
    ADD CONSTRAINT gov_votes_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.gov_members(id) ON DELETE CASCADE;


--
-- Name: item_comments item_comments_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_comments
    ADD CONSTRAINT item_comments_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: item_comments item_comments_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_comments
    ADD CONSTRAINT item_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.item_comments(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_outbox_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_outbox_id_fkey FOREIGN KEY (outbox_id) REFERENCES public.notification_outbox(id) ON DELETE CASCADE;


--
-- Name: ops_error_daily ops_error_daily_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_error_daily
    ADD CONSTRAINT ops_error_daily_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.ops_error_groups(id) ON DELETE CASCADE;


--
-- Name: ops_health_checks ops_health_checks_service_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_health_checks
    ADD CONSTRAINT ops_health_checks_service_fkey FOREIGN KEY (service) REFERENCES public.ops_services(key);


--
-- Name: ops_incidents ops_incidents_service_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_incidents
    ADD CONSTRAINT ops_incidents_service_fkey FOREIGN KEY (service) REFERENCES public.ops_services(key);


--
-- Name: ops_service_state ops_service_state_service_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_service_state
    ADD CONSTRAINT ops_service_state_service_fkey FOREIGN KEY (service) REFERENCES public.ops_services(key);


--
-- Name: perm_group_members perm_group_members_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_group_members
    ADD CONSTRAINT perm_group_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.perm_groups(id) ON DELETE CASCADE;


--
-- Name: perm_group_quadrants perm_group_quadrants_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_group_quadrants
    ADD CONSTRAINT perm_group_quadrants_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.perm_groups(id) ON DELETE CASCADE;


--
-- Name: perm_group_technologies perm_group_technologies_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_group_technologies
    ADD CONSTRAINT perm_group_technologies_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.perm_groups(id) ON DELETE CASCADE;


--
-- Name: perm_group_technologies perm_group_technologies_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_group_technologies
    ADD CONSTRAINT perm_group_technologies_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: perm_service_grants perm_service_grants_service_key_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_service_grants
    ADD CONSTRAINT perm_service_grants_service_key_fkey FOREIGN KEY (service_key) REFERENCES public.perm_services(key) ON DELETE CASCADE;


--
-- Name: perm_user_technologies perm_user_technologies_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.perm_user_technologies
    ADD CONSTRAINT perm_user_technologies_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: radar_current_publication radar_current_publication_publication_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_current_publication
    ADD CONSTRAINT radar_current_publication_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.radar_publications(id);


--
-- Name: radar_publication_items radar_publication_items_publication_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_publication_items
    ADD CONSTRAINT radar_publication_items_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.radar_publications(id) ON DELETE CASCADE;


--
-- Name: request_assignments request_assignments_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_assignments
    ADD CONSTRAINT request_assignments_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.technology_requests(id) ON DELETE CASCADE;


--
-- Name: request_comments request_comments_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_comments
    ADD CONSTRAINT request_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.request_comments(id) ON DELETE CASCADE;


--
-- Name: request_comments request_comments_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_comments
    ADD CONSTRAINT request_comments_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.technology_requests(id) ON DELETE CASCADE;


--
-- Name: request_decisions request_decisions_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_decisions
    ADD CONSTRAINT request_decisions_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.technology_requests(id) ON DELETE CASCADE;


--
-- Name: team_usage team_usage_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_usage
    ADD CONSTRAINT team_usage_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: team_usage team_usage_team_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_usage
    ADD CONSTRAINT team_usage_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;


--
-- Name: tech_assessment_events tech_assessment_events_assessment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_assessment_events
    ADD CONSTRAINT tech_assessment_events_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES public.tech_assessments(id) ON DELETE CASCADE;


--
-- Name: tech_assessment_scores tech_assessment_scores_assessment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_assessment_scores
    ADD CONSTRAINT tech_assessment_scores_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES public.tech_assessments(id) ON DELETE CASCADE;


--
-- Name: tech_assessment_scores tech_assessment_scores_criterion_key_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_assessment_scores
    ADD CONSTRAINT tech_assessment_scores_criterion_key_fkey FOREIGN KEY (criterion_key) REFERENCES public.assessment_criteria(key);


--
-- Name: tech_assessments tech_assessments_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tech_assessments
    ADD CONSTRAINT tech_assessments_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: technology_lifecycle technology_lifecycle_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_lifecycle
    ADD CONSTRAINT technology_lifecycle_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: usage_aliases usage_aliases_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_aliases
    ADD CONSTRAINT usage_aliases_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.radar_items(id) ON DELETE CASCADE;


--
-- Name: usage_findings usage_findings_repo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_findings
    ADD CONSTRAINT usage_findings_repo_id_fkey FOREIGN KEY (repo_id) REFERENCES public.usage_repos(id) ON DELETE CASCADE;


--
-- Name: usage_repos usage_repos_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_repos
    ADD CONSTRAINT usage_repos_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.usage_orgs(id) ON DELETE CASCADE;


--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: webhook_deliveries webhook_deliveries_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.webhook_channels(id) ON DELETE CASCADE;


--
-- Name: webhook_deliveries webhook_deliveries_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.team_webhook_queue(id);


--
-- Name: admin_credential_requests Active admins read credential requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Active admins read credential requests" ON public.admin_credential_requests FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: security_viewers Admins and self read security viewers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins and self read security viewers" ON public.security_viewers FOR SELECT TO authenticated USING ((public.security_access() AND ((user_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid)))));


--
-- Name: radar_config Admins delete config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins delete config" ON public.radar_config FOR DELETE TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: external_references Admins delete refs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins delete refs" ON public.external_references FOR DELETE TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: radar_config Admins insert config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins insert config" ON public.radar_config FOR INSERT TO authenticated WITH CHECK (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: ai_account_blocks Admins read AI account blocks; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read AI account blocks" ON public.ai_account_blocks FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: ai_block_history Admins read AI block history; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read AI block history" ON public.ai_block_history FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: ai_security_events Admins read AI security events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read AI security events" ON public.ai_security_events FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: admin_activity Admins read activity; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read activity" ON public.admin_activity FOR SELECT TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: ai_usage Admins read ai usage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read ai usage" ON public.ai_usage FOR SELECT TO authenticated USING ((public.is_active_admin(( SELECT auth.uid() AS uid)) AND public.feature_enabled('ai'::text)));


--
-- Name: architecture_snapshots Admins read architecture snapshots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read architecture snapshots" ON public.architecture_snapshots FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: assistant_logs Admins read assistant logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read assistant logs" ON public.assistant_logs FOR SELECT TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: admin_change_reviews Admins read change reviews; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read change reviews" ON public.admin_change_reviews FOR SELECT TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: integration_connectors Admins read connectors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read connectors" ON public.integration_connectors FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: request_review_cover Admins read cover; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read cover" ON public.request_review_cover FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: radar_event_daily Admins read daily analytics; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read daily analytics" ON public.radar_event_daily FOR SELECT TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: radar_events Admins read events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read events" ON public.radar_events FOR SELECT TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: notification_outbox Admins read outbox; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read outbox" ON public.notification_outbox FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: radar_snapshots Admins read snapshots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read snapshots" ON public.radar_snapshots FOR SELECT TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: external_references Admins review refs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins review refs" ON public.external_references FOR UPDATE TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid))) WITH CHECK (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: radar_config Admins update config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins update config" ON public.radar_config FOR UPDATE TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role)) WITH CHECK (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: integration_connectors Admins update connectors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins update connectors" ON public.integration_connectors FOR UPDATE TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid))) WITH CHECK (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: radar_items_public Anyone can view published items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone can view published items" ON public.radar_items_public FOR SELECT TO anon, authenticated USING (((data ? 'name'::text) AND (data ? 'ring'::text)));


--
-- Name: radar_publish_policy Anyone reads publish policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone reads publish policy" ON public.radar_publish_policy FOR SELECT TO anon, authenticated USING ((id = 1));


--
-- Name: ai_dashboard_panel_pins Change own panel pins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Change own panel pins" ON public.ai_dashboard_panel_pins FOR UPDATE TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) AND public.is_not_suspended(( SELECT auth.uid() AS uid)))) WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.ai_dashboard_panels p
  WHERE ((p.id = ai_dashboard_panel_pins.panel_id) AND p.shared)))));


--
-- Name: ai_suggestions Committee reads AI drafts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Committee reads AI drafts" ON public.ai_suggestions FOR SELECT TO authenticated USING (public.can_edit_items(( SELECT auth.uid() AS uid)));


--
-- Name: ai_dashboard_panels Create own AI panels; only admins share; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Create own AI panels; only admins share" ON public.ai_dashboard_panels FOR INSERT TO authenticated WITH CHECK (((owner_id = ( SELECT auth.uid() AS uid)) AND public.is_not_suspended(( SELECT auth.uid() AS uid)) AND ((NOT shared) OR public.is_active_admin(( SELECT auth.uid() AS uid)))));


--
-- Name: saved_views Create own views; only admins share; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Create own views; only admins share" ON public.saved_views FOR INSERT TO authenticated WITH CHECK (((owner_id = ( SELECT auth.uid() AS uid)) AND ((NOT shared) OR public.is_active_admin(( SELECT auth.uid() AS uid)))));


--
-- Name: radar_current_publication Current edition pointer is public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Current edition pointer is public" ON public.radar_current_publication FOR SELECT TO anon, authenticated USING ((EXISTS ( SELECT 1
   FROM public.radar_publications p
  WHERE ((p.id = radar_current_publication.publication_id) AND (p.status = 'published'::text)))));


--
-- Name: ai_dashboard_panels Delete own AI panels or admins delete shared; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Delete own AI panels or admins delete shared" ON public.ai_dashboard_panels FOR DELETE TO authenticated USING ((((owner_id = ( SELECT auth.uid() AS uid)) AND public.is_not_suspended(( SELECT auth.uid() AS uid))) OR (shared AND public.is_active_admin(( SELECT auth.uid() AS uid)))));


--
-- Name: saved_views Delete own views or admins delete shared; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Delete own views or admins delete shared" ON public.saved_views FOR DELETE TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR (shared AND public.is_active_admin(( SELECT auth.uid() AS uid)))));


--
-- Name: ai_dashboard_panels Edit own AI panels or admins edit shared; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Edit own AI panels or admins edit shared" ON public.ai_dashboard_panels FOR UPDATE TO authenticated USING ((((owner_id = ( SELECT auth.uid() AS uid)) AND public.is_not_suspended(( SELECT auth.uid() AS uid))) OR (shared AND public.is_active_admin(( SELECT auth.uid() AS uid))))) WITH CHECK ((((owner_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))) AND ((NOT shared) OR public.is_active_admin(( SELECT auth.uid() AS uid)))));


--
-- Name: saved_views Edit own views or admins edit shared; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Edit own views or admins edit shared" ON public.saved_views FOR UPDATE TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR (shared AND public.is_active_admin(( SELECT auth.uid() AS uid))))) WITH CHECK ((((owner_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))) AND ((NOT shared) OR public.is_active_admin(( SELECT auth.uid() AS uid)))));


--
-- Name: external_references Editors propose refs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Editors propose refs" ON public.external_references FOR INSERT TO authenticated WITH CHECK ((public.can_edit_items(( SELECT auth.uid() AS uid)) AND (status = 'pending'::text) AND (approved_by IS NULL) AND (created_by = ( SELECT auth.uid() AS uid))));


--
-- Name: technology_access_state Own access metadata or admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own access metadata or admin" ON public.technology_access_state FOR SELECT TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: technology_cybersecurity_grants Own cybersecurity grant or admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own cybersecurity grant or admin" ON public.technology_cybersecurity_grants FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: user_follow_scopes Own follow scopes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own follow scopes" ON public.user_follow_scopes TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND public.is_role_holder(( SELECT auth.uid() AS uid))));


--
-- Name: user_follows Own follows insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own follows insert" ON public.user_follows FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: user_follows Own follows read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own follows read" ON public.user_follows FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: user_follows Own follows update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own follows update" ON public.user_follows FOR UPDATE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: notifications Own notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own notifications" ON public.notifications FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: editor_quadrants Own or admin can read quadrant scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own or admin can read quadrant scope" ON public.editor_quadrants FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: notification_preferences Own prefs insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own prefs insert" ON public.notification_preferences FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: notification_preferences Own prefs read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own prefs read" ON public.notification_preferences FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: notification_preferences Own prefs update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own prefs update" ON public.notification_preferences FOR UPDATE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: technology_requests Owners, committee and admins read requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Owners, committee and admins read requests" ON public.technology_requests FOR SELECT TO authenticated USING ((public.can_edit_items(( SELECT auth.uid() AS uid)) OR (user_id = ( SELECT auth.uid() AS uid)) OR public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role)));


--
-- Name: ai_dashboard_panel_pins Pin shared panels you can see; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Pin shared panels you can see" ON public.ai_dashboard_panel_pins FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND public.is_not_suspended(( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.ai_dashboard_panels p
  WHERE ((p.id = ai_dashboard_panel_pins.panel_id) AND p.shared)))));


--
-- Name: request_comments Read comments on readable requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Read comments on readable requests" ON public.request_comments FOR SELECT TO authenticated USING (public.request_comment_access(request_id));


--
-- Name: ai_dashboard_panels Read own or shared AI panels; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Read own or shared AI panels" ON public.ai_dashboard_panels FOR SELECT TO authenticated USING ((((owner_id = ( SELECT auth.uid() AS uid)) AND public.is_not_suspended(( SELECT auth.uid() AS uid))) OR (shared AND public.is_role_holder(( SELECT auth.uid() AS uid)))));


--
-- Name: saved_views Read own or shared views; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Read own or shared views" ON public.saved_views FOR SELECT TO authenticated USING ((((owner_id = ( SELECT auth.uid() AS uid)) AND public.is_not_suspended(( SELECT auth.uid() AS uid))) OR (shared AND public.is_role_holder(( SELECT auth.uid() AS uid)))));


--
-- Name: ai_dashboard_panel_pins Read own panel pins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Read own panel pins" ON public.ai_dashboard_panel_pins FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: ai_dashboard_panel_pins Remove own panel pins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Remove own panel pins" ON public.ai_dashboard_panel_pins FOR DELETE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: request_assignments Request participants read assignments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Request participants read assignments" ON public.request_assignments FOR SELECT TO authenticated USING (public.can_access_request(( SELECT auth.uid() AS uid), request_id));


--
-- Name: request_decisions Request participants read decisions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Request participants read decisions" ON public.request_decisions FOR SELECT TO authenticated USING (public.can_access_request(( SELECT auth.uid() AS uid), request_id));


--
-- Name: external_references Role holders read approved refs, admins all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read approved refs, admins all" ON public.external_references FOR SELECT TO authenticated USING ((((status = 'approved'::text) AND public.can_edit_items(( SELECT auth.uid() AS uid))) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: radar_change_events Role holders read change events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read change events" ON public.radar_change_events FOR SELECT TO authenticated USING ((public.can_edit_items(( SELECT auth.uid() AS uid)) OR public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'editor'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'viewer'::public.app_role)));


--
-- Name: review_cycle_policy Role holders read cycles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read cycles" ON public.review_cycle_policy FOR SELECT TO authenticated USING (public.is_role_holder(( SELECT auth.uid() AS uid)));


--
-- Name: review_events Role holders read review events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read review events" ON public.review_events FOR SELECT TO authenticated USING (public.is_role_holder(( SELECT auth.uid() AS uid)));


--
-- Name: adopt_security_reviews Role holders read security re-checks; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read security re-checks" ON public.adopt_security_reviews FOR SELECT TO authenticated USING (public.is_role_holder(( SELECT auth.uid() AS uid)));


--
-- Name: technology_stewardship Role holders read stewardship; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read stewardship" ON public.technology_stewardship FOR SELECT TO authenticated USING (public.is_role_holder(( SELECT auth.uid() AS uid)));


--
-- Name: radar_config Role holders view config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders view config" ON public.radar_config FOR SELECT TO authenticated USING (public.is_role_holder(( SELECT auth.uid() AS uid)));


--
-- Name: radar_items Role holders view items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders view items" ON public.radar_items FOR SELECT TO authenticated USING (public.is_role_holder(( SELECT auth.uid() AS uid)));


--
-- Name: governance_policy Signed-in read governance policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Signed-in read governance policy" ON public.governance_policy FOR SELECT TO authenticated USING ((public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'editor'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'viewer'::public.app_role)));


--
-- Name: adopt_clearances Signed-in staff read clearances; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Signed-in staff read clearances" ON public.adopt_clearances FOR SELECT TO authenticated USING (public.is_role_holder(( SELECT auth.uid() AS uid)));


--
-- Name: user_roles Users read own roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read own roles" ON public.user_roles FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role)));


--
-- Name: radar_publication_items Users read published or admin draft items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read published or admin draft items" ON public.radar_publication_items FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.radar_publications p
  WHERE ((p.id = radar_publication_items.publication_id) AND ((p.status = 'published'::text) OR public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role))))));


--
-- Name: radar_publications Users read published or admin drafts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read published or admin drafts" ON public.radar_publications FOR SELECT TO authenticated USING (((status = 'published'::text) OR public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role)));


--
-- Name: radar_publication_items Visitors read published edition items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Visitors read published edition items" ON public.radar_publication_items FOR SELECT TO anon USING ((EXISTS ( SELECT 1
   FROM public.radar_publications p
  WHERE ((p.id = radar_publication_items.publication_id) AND (p.status = 'published'::text)))));


--
-- Name: radar_publications Visitors read published editions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Visitors read published editions" ON public.radar_publications FOR SELECT TO anon USING ((status = 'published'::text));


--
-- Name: admin_account_action_requests active_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY active_admin_read ON public.admin_account_action_requests FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: admin_account_action_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_account_action_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_activity; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_activity ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_bootstrap; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_bootstrap ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_change_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_change_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_credential_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_credential_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_identity_executions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_identity_executions ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_identity_reconciliations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_identity_reconciliations ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_identity_rollout; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_identity_rollout ENABLE ROW LEVEL SECURITY;

--
-- Name: adopt_clearances; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adopt_clearances ENABLE ROW LEVEL SECURITY;

--
-- Name: adopt_security_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.adopt_security_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_account_blocks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_account_blocks ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_block_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_block_history ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_dashboard_panel_pins; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_dashboard_panel_pins ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_dashboard_panels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_dashboard_panels ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_provider_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_provider_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_security_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_security_events ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_suggestion_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_suggestion_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_suggestions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_suggestions ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_trends_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_trends_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_trends_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_trends_state ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_usage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_user_limits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_user_limits ENABLE ROW LEVEL SECURITY;

--
-- Name: api_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: api_keys api_keys_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY api_keys_admin_read ON public.api_keys FOR SELECT TO authenticated USING (public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role));


--
-- Name: api_rate_limits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

--
-- Name: architecture_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.architecture_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: assessment_criteria; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.assessment_criteria ENABLE ROW LEVEL SECURITY;

--
-- Name: assessment_criteria assessment_criteria_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY assessment_criteria_read ON public.assessment_criteria FOR SELECT TO authenticated USING ((public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'editor'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'viewer'::public.app_role)));


--
-- Name: assistant_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.assistant_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: demo_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.demo_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: demo_snapshots demo_snapshots_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY demo_snapshots_admin_read ON public.demo_snapshots FOR SELECT TO authenticated USING ((public.is_active_admin(( SELECT auth.uid() AS uid)) AND public.feature_allowed('demo_data'::text, ( SELECT auth.uid() AS uid))));


--
-- Name: dependency_advisories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dependency_advisories ENABLE ROW LEVEL SECURITY;

--
-- Name: dependency_ingest_nonces; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dependency_ingest_nonces ENABLE ROW LEVEL SECURITY;

--
-- Name: dependency_monitor_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dependency_monitor_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: dependency_scan_reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dependency_scan_reports ENABLE ROW LEVEL SECURITY;

--
-- Name: digest_email_sends; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.digest_email_sends ENABLE ROW LEVEL SECURITY;

--
-- Name: editor_quadrants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.editor_quadrants ENABLE ROW LEVEL SECURITY;

--
-- Name: email_topics; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_topics ENABLE ROW LEVEL SECURITY;

--
-- Name: email_topics email_topics_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY email_topics_admin_read ON public.email_topics FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: evaluation_reminder_email_sends; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.evaluation_reminder_email_sends ENABLE ROW LEVEL SECURITY;

--
-- Name: evaluation_reminder_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.evaluation_reminder_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: evaluation_reminder_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.evaluation_reminder_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: evaluation_reminder_runs evaluation_runs_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY evaluation_runs_admin ON public.evaluation_reminder_runs FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: evaluation_reminder_settings evaluation_settings_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY evaluation_settings_admin ON public.evaluation_reminder_settings FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: exit_plan_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.exit_plan_events ENABLE ROW LEVEL SECURITY;

--
-- Name: exit_plan_events exit_plan_events_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY exit_plan_events_read ON public.exit_plan_events FOR SELECT TO authenticated USING ((public.is_role_holder(( SELECT auth.uid() AS uid)) AND public.feature_allowed('exit_plan_tracking'::text, ( SELECT auth.uid() AS uid))));


--
-- Name: exit_plan_reminder_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.exit_plan_reminder_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: exit_plan_steps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.exit_plan_steps ENABLE ROW LEVEL SECURITY;

--
-- Name: exit_plan_steps exit_plan_steps_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY exit_plan_steps_read ON public.exit_plan_steps FOR SELECT TO authenticated USING ((public.is_role_holder(( SELECT auth.uid() AS uid)) AND public.feature_allowed('exit_plan_tracking'::text, ( SELECT auth.uid() AS uid))));


--
-- Name: exit_plans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.exit_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: exit_plans exit_plans_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY exit_plans_read ON public.exit_plans FOR SELECT TO authenticated USING ((public.is_role_holder(( SELECT auth.uid() AS uid)) AND public.feature_allowed('exit_plan_tracking'::text, ( SELECT auth.uid() AS uid))));


--
-- Name: external_references; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.external_references ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_flag_events feature_event_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_event_admin_read ON public.feature_flag_events FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: feature_flag_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feature_flag_events ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_flags; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_flags feature_flags_realtime_read_signed_in; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_flags_realtime_read_signed_in ON public.feature_flags FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));


--
-- Name: feature_flags feature_flags_realtime_read_visitors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_flags_realtime_read_visitors ON public.feature_flags FOR SELECT TO anon USING ((audience = 'everyone'::text));


--
-- Name: feature_registry; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feature_registry ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_registry feature_registry_active_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_registry_active_admin_read ON public.feature_registry FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: assessment_criteria feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.assessment_criteria AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: external_references feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.external_references AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('integrations_center'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: integration_connectors feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.integration_connectors AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('integrations_center'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: notifications feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.notifications AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('follows'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: request_assignments feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.request_assignments AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('requests'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: request_decisions feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.request_decisions AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('requests'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: tech_assessment_events feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.tech_assessment_events AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: tech_assessment_scores feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.tech_assessment_scores AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: tech_assessments feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.tech_assessments AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: technology_requests feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.technology_requests AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('requests'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: user_follows feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.user_follows AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (public.feature_allowed('follows'::text, ( SELECT auth.uid() AS uid)));


--
-- Name: gov_actions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_actions ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_actions gov_actions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_actions_read ON public.gov_actions FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_attendance; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_attendance ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_attendance gov_attendance_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_attendance_read ON public.gov_attendance FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_circulations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_circulations ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_circulations gov_circulations_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_circulations_read ON public.gov_circulations FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_decisions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_decisions ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_decisions gov_decisions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_decisions_read ON public.gov_decisions FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_exceptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_exceptions ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_exceptions gov_exceptions_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_exceptions_read ON public.gov_exceptions FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_items ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_items gov_items_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_items_read ON public.gov_items FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_meetings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_meetings ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_meetings gov_meetings_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_meetings_read ON public.gov_meetings FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_members ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_members gov_members_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_members_read ON public.gov_members FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_minutes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_minutes ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_minutes gov_minutes_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_minutes_read ON public.gov_minutes FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_recusals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_recusals ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_recusals gov_recusals_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_recusals_read ON public.gov_recusals FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_settings gov_settings_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_settings_read ON public.gov_settings FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_targets gov_targets_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_targets_read ON public.gov_targets FOR SELECT TO authenticated USING (public.gov_can_read(( SELECT auth.uid() AS uid)));


--
-- Name: gov_votes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gov_votes ENABLE ROW LEVEL SECURITY;

--
-- Name: gov_votes gov_votes_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gov_votes_read ON public.gov_votes FOR SELECT TO authenticated USING ((public.gov_can_read(( SELECT auth.uid() AS uid)) AND (public.gov_can_run(( SELECT auth.uid() AS uid)) OR (member_id = public.gov_member_of(( SELECT auth.uid() AS uid))))));


--
-- Name: governance_policy; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.governance_policy ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_config home_layout_private_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY home_layout_private_read ON public.radar_config AS RESTRICTIVE FOR SELECT TO authenticated USING (((key <> 'homeLayout'::text) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: integration_connectors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.integration_connectors ENABLE ROW LEVEL SECURITY;

--
-- Name: item_comments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.item_comments ENABLE ROW LEVEL SECURITY;

--
-- Name: item_comments item_comments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY item_comments_read ON public.item_comments FOR SELECT TO authenticated USING (((hidden_by IS NULL) OR (user_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: lifecycle_licence_notice_queue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lifecycle_licence_notice_queue ENABLE ROW LEVEL SECURITY;

--
-- Name: lifecycle_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lifecycle_state ENABLE ROW LEVEL SECURITY;

--
-- Name: notification_outbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: notification_preferences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_error_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_error_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_error_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_error_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_health_checks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_health_checks ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_incidents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_incidents ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_service_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_service_state ENABLE ROW LEVEL SECURITY;

--
-- Name: ops_services; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ops_services ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_audit perm audit admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm audit admin" ON public.perm_audit FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: perm_group_quadrants perm group quadrants admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm group quadrants admin" ON public.perm_group_quadrants FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: perm_group_technologies perm group tech admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm group tech admin" ON public.perm_group_technologies FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: perm_groups perm groups readable; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm groups readable" ON public.perm_groups FOR SELECT TO authenticated USING ((public.is_active_admin(( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM public.perm_group_members m
  WHERE ((m.group_id = perm_groups.id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))));


--
-- Name: perm_group_members perm members own or admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm members own or admin" ON public.perm_group_members FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: perm_service_grants perm service grants own or admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm service grants own or admin" ON public.perm_service_grants FOR SELECT TO authenticated USING ((((subject_type = 'user'::text) AND (subject_id = ( SELECT auth.uid() AS uid))) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: perm_services perm services readable; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm services readable" ON public.perm_services FOR SELECT TO authenticated USING (true);


--
-- Name: perm_user_quadrants perm user quadrants own or admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm user quadrants own or admin" ON public.perm_user_quadrants FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: perm_user_technologies perm user tech own or admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "perm user tech own or admin" ON public.perm_user_technologies FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_active_admin(( SELECT auth.uid() AS uid))));


--
-- Name: perm_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_group_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_group_members ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_group_quadrants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_group_quadrants ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_group_technologies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_group_technologies ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_service_grants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_service_grants ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_services; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_services ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_user_quadrants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_user_quadrants ENABLE ROW LEVEL SECURITY;

--
-- Name: perm_user_technologies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.perm_user_technologies ENABLE ROW LEVEL SECURITY;

--
-- Name: public_holidays; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.public_holidays ENABLE ROW LEVEL SECURITY;

--
-- Name: quarterly_report_schedule; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quarterly_report_schedule ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_analytics_salt; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_analytics_salt ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_change_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_change_events ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_config ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_current_publication; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_current_publication ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_event_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_event_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_event_hourly; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_event_hourly ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_event_limits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_event_limits ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_event_visitors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_event_visitors ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_events ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_item_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_item_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_items ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_items_public; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_items_public ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_publication_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_publication_items ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_publications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_publications ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_publish_policy; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_publish_policy ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_replace_ops; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_replace_ops ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_search_miss_dismissals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_search_miss_dismissals ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_search_misses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_search_misses ENABLE ROW LEVEL SECURITY;

--
-- Name: radar_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: request_assignments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: request_comments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_comments ENABLE ROW LEVEL SECURITY;

--
-- Name: request_decisions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_decisions ENABLE ROW LEVEL SECURITY;

--
-- Name: request_review_cover; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_review_cover ENABLE ROW LEVEL SECURITY;

--
-- Name: request_review_marks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_review_marks ENABLE ROW LEVEL SECURITY;

--
-- Name: request_tracking_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_tracking_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: request_update_email_sends; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_update_email_sends ENABLE ROW LEVEL SECURITY;

--
-- Name: review_cycle_policy; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.review_cycle_policy ENABLE ROW LEVEL SECURITY;

--
-- Name: review_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.review_events ENABLE ROW LEVEL SECURITY;

--
-- Name: saved_views; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.saved_views ENABLE ROW LEVEL SECURITY;

--
-- Name: security_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;

--
-- Name: security_events_archive; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.security_events_archive ENABLE ROW LEVEL SECURITY;

--
-- Name: security_setting_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.security_setting_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: security_viewers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.security_viewers ENABLE ROW LEVEL SECURITY;

--
-- Name: team_usage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.team_usage ENABLE ROW LEVEL SECURITY;

--
-- Name: team_usage_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.team_usage_events ENABLE ROW LEVEL SECURITY;

--
-- Name: team_usage_events team_usage_events_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY team_usage_events_read ON public.team_usage_events FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: team_usage team_usage_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY team_usage_read ON public.team_usage FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));


--
-- Name: team_webhook_queue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.team_webhook_queue ENABLE ROW LEVEL SECURITY;

--
-- Name: teams; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

--
-- Name: teams teams_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY teams_read ON public.teams FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));


--
-- Name: tech_assessment_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_assessment_events ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_assessment_events tech_assessment_events_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tech_assessment_events_read ON public.tech_assessment_events FOR SELECT TO authenticated USING ((public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'editor'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'viewer'::public.app_role)));


--
-- Name: tech_assessment_scores; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_assessment_scores ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_assessment_scores tech_assessment_scores_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tech_assessment_scores_read ON public.tech_assessment_scores FOR SELECT TO authenticated USING ((public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'editor'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'viewer'::public.app_role)));


--
-- Name: tech_assessments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_assessments ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_assessments tech_assessments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tech_assessments_read ON public.tech_assessments FOR SELECT TO authenticated USING ((public.has_role(( SELECT auth.uid() AS uid), 'admin'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'editor'::public.app_role) OR public.has_role(( SELECT auth.uid() AS uid), 'viewer'::public.app_role)));


--
-- Name: tech_feedback; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_feedback ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_feedback_salt; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_feedback_salt ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_feedback_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_feedback_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_feedback_summary_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_feedback_summary_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: technology_access_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_access_state ENABLE ROW LEVEL SECURITY;

--
-- Name: technology_cybersecurity_grants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_cybersecurity_grants ENABLE ROW LEVEL SECURITY;

--
-- Name: technology_lifecycle; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_lifecycle ENABLE ROW LEVEL SECURITY;

--
-- Name: technology_lifecycle technology_lifecycle_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY technology_lifecycle_read ON public.technology_lifecycle FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.user_roles r
  WHERE (r.user_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: technology_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: technology_review_receipts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_review_receipts ENABLE ROW LEVEL SECURITY;

--
-- Name: technology_stewardship; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_stewardship ENABLE ROW LEVEL SECURITY;

--
-- Name: ticket_connector; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ticket_connector ENABLE ROW LEVEL SECURITY;

--
-- Name: ticket_connector ticket_connector_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ticket_connector_admin_read ON public.ticket_connector FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: ticket_queue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ticket_queue ENABLE ROW LEVEL SECURITY;

--
-- Name: ticket_queue ticket_queue_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ticket_queue_admin_read ON public.ticket_queue FOR SELECT TO authenticated USING (public.is_active_admin(( SELECT auth.uid() AS uid)));


--
-- Name: usage_aliases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usage_aliases ENABLE ROW LEVEL SECURITY;

--
-- Name: usage_findings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usage_findings ENABLE ROW LEVEL SECURITY;

--
-- Name: usage_orgs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usage_orgs ENABLE ROW LEVEL SECURITY;

--
-- Name: usage_repos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usage_repos ENABLE ROW LEVEL SECURITY;

--
-- Name: user_follow_scopes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_follow_scopes ENABLE ROW LEVEL SECURITY;

--
-- Name: user_follows; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_follows ENABLE ROW LEVEL SECURITY;

--
-- Name: user_roles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

--
-- Name: webhook_channels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.webhook_channels ENABLE ROW LEVEL SECURITY;

--
-- Name: webhook_deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION active_admin_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.active_admin_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.active_admin_ids() TO service_role;


--
-- Name: FUNCTION add_working_days(_from timestamp with time zone, _n integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.add_working_days(_from timestamp with time zone, _n integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_working_days(_from timestamp with time zone, _n integer) TO service_role;


--
-- Name: FUNCTION admin_account_action_decide(_id uuid, _approve boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_account_action_decide(_id uuid, _approve boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_account_action_decide(_id uuid, _approve boolean) TO authenticated;
GRANT ALL ON FUNCTION public.admin_account_action_decide(_id uuid, _approve boolean) TO service_role;


--
-- Name: FUNCTION admin_account_action_request(_target uuid, _action text, _role public.app_role); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_account_action_request(_target uuid, _action text, _role public.app_role) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_account_action_request(_target uuid, _action text, _role public.app_role) TO authenticated;
GRANT ALL ON FUNCTION public.admin_account_action_request(_target uuid, _action text, _role public.app_role) TO service_role;


--
-- Name: FUNCTION admin_activity_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_activity_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_activity_immutable() TO service_role;


--
-- Name: FUNCTION admin_activity_no_truncate(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_activity_no_truncate() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_activity_no_truncate() TO service_role;


--
-- Name: FUNCTION admin_auth_events(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_auth_events(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_auth_events(_limit integer) TO authenticated;
GRANT ALL ON FUNCTION public.admin_auth_events(_limit integer) TO service_role;


--
-- Name: FUNCTION admin_change_queue(_status text, _limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_change_queue(_status text, _limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_change_queue(_status text, _limit integer) TO authenticated;
GRANT ALL ON FUNCTION public.admin_change_queue(_status text, _limit integer) TO service_role;


--
-- Name: FUNCTION admin_change_review(_activity_id uuid, _verdict text, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_change_review(_activity_id uuid, _verdict text, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_change_review(_activity_id uuid, _verdict text, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.admin_change_review(_activity_id uuid, _verdict text, _note text) TO service_role;


--
-- Name: FUNCTION admin_identity_authorize(_id uuid, _token uuid, _actor uuid, _target uuid, _action text, _email text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_identity_authorize(_id uuid, _token uuid, _actor uuid, _target uuid, _action text, _email text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_identity_authorize(_id uuid, _token uuid, _actor uuid, _target uuid, _action text, _email text) TO service_role;


--
-- Name: FUNCTION admin_identity_claim(_id uuid, _actor uuid, _kind text, _retry boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_identity_claim(_id uuid, _actor uuid, _kind text, _retry boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_identity_claim(_id uuid, _actor uuid, _kind text, _retry boolean) TO service_role;


--
-- Name: FUNCTION admin_identity_evidence_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_identity_evidence_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_identity_evidence_immutable() TO service_role;


--
-- Name: FUNCTION admin_identity_finish(_id uuid, _token uuid, _success boolean, _failure text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_identity_finish(_id uuid, _token uuid, _success boolean, _failure text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_identity_finish(_id uuid, _token uuid, _success boolean, _failure text) TO service_role;


--
-- Name: FUNCTION admin_identity_reconcile(_id uuid, _token uuid, _operator uuid, _reviewer uuid, _evidence text, _resolution text, _quiesced boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_identity_reconcile(_id uuid, _token uuid, _operator uuid, _reviewer uuid, _evidence text, _resolution text, _quiesced boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_identity_reconcile(_id uuid, _token uuid, _operator uuid, _reviewer uuid, _evidence text, _resolution text, _quiesced boolean) TO service_role;


--
-- Name: FUNCTION admin_identity_role_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_identity_role_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_identity_role_guard() TO service_role;


--
-- Name: FUNCTION admin_identity_rollout_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_identity_rollout_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_identity_rollout_guard() TO service_role;


--
-- Name: FUNCTION admin_list_users(_search text, _role text, _limit integer, _offset integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_list_users(_search text, _role text, _limit integer, _offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_list_users(_search text, _role text, _limit integer, _offset integer) TO authenticated;
GRANT ALL ON FUNCTION public.admin_list_users(_search text, _role text, _limit integer, _offset integer) TO service_role;


--
-- Name: FUNCTION admin_recent_role(_target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_recent_role(_target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_recent_role(_target uuid) TO service_role;


--
-- Name: FUNCTION adopt_clearance_grant(_item text, _request uuid, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.adopt_clearance_grant(_item text, _request uuid, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.adopt_clearance_grant(_item text, _request uuid, _note text) TO authenticated;


--
-- Name: FUNCTION adopt_clearance_withdraw(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.adopt_clearance_withdraw(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.adopt_clearance_withdraw(_id uuid) TO authenticated;


--
-- Name: FUNCTION adopt_security_due(_days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.adopt_security_due(_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.adopt_security_due(_days integer) TO authenticated;
GRANT ALL ON FUNCTION public.adopt_security_due(_days integer) TO service_role;


--
-- Name: FUNCTION adopt_security_review_add(_item text, _outcome text, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.adopt_security_review_add(_item text, _outcome text, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.adopt_security_review_add(_item text, _outcome text, _note text) TO authenticated;


--
-- Name: FUNCTION ai_begin(_user uuid, _kind text, _key text, _input_chars integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer) TO service_role;


--
-- Name: FUNCTION ai_begin(_user uuid, _kind text, _key text, _input_chars integer, _model text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer, _model text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer, _model text) TO service_role;


--
-- Name: FUNCTION ai_begin_attributed(_user uuid, _kind text, _key text, _input_chars integer, _model text, _provider text, _scheduled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_attributed(_user uuid, _kind text, _key text, _input_chars integer, _model text, _provider text, _scheduled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_attributed(_user uuid, _kind text, _key text, _input_chars integer, _model text, _provider text, _scheduled boolean) TO service_role;


--
-- Name: FUNCTION ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer) TO service_role;


--
-- Name: FUNCTION ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer, _model text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer, _model text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer, _model text) TO service_role;


--
-- Name: FUNCTION ai_begin_scheduled(_key text, _input_chars integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer) TO service_role;


--
-- Name: FUNCTION ai_begin_scheduled(_key text, _input_chars integer, _model text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer, _model text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer, _model text) TO service_role;


--
-- Name: FUNCTION ai_begin_scheduled_before_trends(_key text, _input_chars integer, _model text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_scheduled_before_trends(_key text, _input_chars integer, _model text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_scheduled_before_trends(_key text, _input_chars integer, _model text) TO service_role;


--
-- Name: FUNCTION ai_dashboard_panel_pins_touch(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_dashboard_panel_pins_touch() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_dashboard_panel_pins_touch() TO service_role;


--
-- Name: FUNCTION ai_dashboard_panels_audit(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_dashboard_panels_audit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_dashboard_panels_audit() TO service_role;


--
-- Name: FUNCTION ai_dashboard_panels_limit(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_dashboard_panels_limit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_dashboard_panels_limit() TO service_role;


--
-- Name: FUNCTION ai_dashboard_panels_touch(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_dashboard_panels_touch() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_dashboard_panels_touch() TO service_role;


--
-- Name: FUNCTION ai_finish_observed(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _error text, _estimated boolean, _request_ids text[], _calls integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_finish_observed(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _error text, _estimated boolean, _request_ids text[], _calls integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_finish_observed(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _error text, _estimated boolean, _request_ids text[], _calls integer) TO service_role;


--
-- Name: FUNCTION ai_limits_set(_daily integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_limits_set(_daily integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_limits_set(_daily integer) TO authenticated;
GRANT ALL ON FUNCTION public.ai_limits_set(_daily integer) TO service_role;


--
-- Name: FUNCTION ai_release_block(_user uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_release_block(_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_release_block(_user uuid) TO authenticated;
GRANT ALL ON FUNCTION public.ai_release_block(_user uuid) TO service_role;


--
-- Name: FUNCTION ai_security_record(_user uuid, _code text, _confidence text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_security_record(_user uuid, _code text, _confidence text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_security_record(_user uuid, _code text, _confidence text) TO service_role;


--
-- Name: FUNCTION ai_suggestion_accept_item(_id uuid, _item_key text, _kind text, _item_id text, _payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_suggestion_accept_item(_id uuid, _item_key text, _kind text, _item_id text, _payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_suggestion_accept_item(_id uuid, _item_key text, _kind text, _item_id text, _payload jsonb) TO service_role;
GRANT ALL ON FUNCTION public.ai_suggestion_accept_item(_id uuid, _item_key text, _kind text, _item_id text, _payload jsonb) TO authenticated;


--
-- Name: FUNCTION ai_suggestion_review(_id uuid, _status text, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_suggestion_review(_id uuid, _status text, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_suggestion_review(_id uuid, _status text, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.ai_suggestion_review(_id uuid, _status text, _note text) TO service_role;


--
-- Name: FUNCTION ai_suggestion_review_item(_id uuid, _item_key text, _status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text) TO authenticated;
GRANT ALL ON FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text) TO service_role;


--
-- Name: FUNCTION ai_trends_claim(_key text, _scheduled boolean, _period date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_trends_claim(_key text, _scheduled boolean, _period date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_trends_claim(_key text, _scheduled boolean, _period date) TO service_role;


--
-- Name: FUNCTION ai_trends_finish(_token uuid, _report jsonb, _model text, _host text, _error text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_trends_finish(_token uuid, _report jsonb, _model text, _host text, _error text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_trends_finish(_token uuid, _report jsonb, _model text, _host text, _error text) TO service_role;


--
-- Name: FUNCTION ai_trends_read(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_trends_read() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_trends_read() TO service_role;
GRANT ALL ON FUNCTION public.ai_trends_read() TO authenticated;


--
-- Name: FUNCTION ai_usage_policy(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_usage_policy() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_usage_policy() TO authenticated;
GRANT ALL ON FUNCTION public.ai_usage_policy() TO service_role;
GRANT ALL ON FUNCTION public.ai_usage_policy() TO anon;


--
-- Name: FUNCTION ai_usage_summary(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_usage_summary() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_usage_summary() TO authenticated;
GRANT ALL ON FUNCTION public.ai_usage_summary() TO service_role;


--
-- Name: FUNCTION api_key_create(_name text, _scopes text[], _expires_at timestamp with time zone, _hash text, _prefix text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.api_key_create(_name text, _scopes text[], _expires_at timestamp with time zone, _hash text, _prefix text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.api_key_create(_name text, _scopes text[], _expires_at timestamp with time zone, _hash text, _prefix text) TO authenticated;
GRANT ALL ON FUNCTION public.api_key_create(_name text, _scopes text[], _expires_at timestamp with time zone, _hash text, _prefix text) TO service_role;


--
-- Name: FUNCTION api_key_revoke(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.api_key_revoke(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.api_key_revoke(_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.api_key_revoke(_id uuid) TO service_role;


--
-- Name: FUNCTION api_key_verify(_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.api_key_verify(_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.api_key_verify(_hash text) TO service_role;


--
-- Name: FUNCTION api_keys_list(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.api_keys_list() FROM PUBLIC;
GRANT ALL ON FUNCTION public.api_keys_list() TO authenticated;
GRANT ALL ON FUNCTION public.api_keys_list() TO service_role;


--
-- Name: FUNCTION api_rate_hit(_client text, _endpoint text, _tier text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.api_rate_hit(_client text, _endpoint text, _tier text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.api_rate_hit(_client text, _endpoint text, _tier text) TO service_role;


--
-- Name: FUNCTION api_rate_hit_window(_client text, _endpoint text, _limit integer, _window_seconds integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.api_rate_hit_window(_client text, _endpoint text, _limit integer, _window_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.api_rate_hit_window(_client text, _endpoint text, _limit integer, _window_seconds integer) TO service_role;


--
-- Name: FUNCTION api_rate_top(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.api_rate_top() FROM PUBLIC;
GRANT ALL ON FUNCTION public.api_rate_top() TO authenticated;
GRANT ALL ON FUNCTION public.api_rate_top() TO service_role;


--
-- Name: FUNCTION architecture_catalog(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.architecture_catalog() FROM PUBLIC;
GRANT ALL ON FUNCTION public.architecture_catalog() TO service_role;


--
-- Name: FUNCTION architecture_drift_notice(_key text, _count integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.architecture_drift_notice(_key text, _count integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.architecture_drift_notice(_key text, _count integer) TO service_role;


--
-- Name: FUNCTION architecture_snapshots_keep_newest(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.architecture_snapshots_keep_newest() FROM PUBLIC;


--
-- Name: FUNCTION assert_admin_removable(_target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assert_admin_removable(_target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assert_admin_removable(_target uuid) TO authenticated;
GRANT ALL ON FUNCTION public.assert_admin_removable(_target uuid) TO service_role;


--
-- Name: FUNCTION assessment_compute_score(_assessment_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assessment_compute_score(_assessment_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assessment_compute_score(_assessment_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.assessment_compute_score(_assessment_id uuid) TO service_role;


--
-- Name: FUNCTION assessment_criteria_save(_criteria jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assessment_criteria_save(_criteria jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assessment_criteria_save(_criteria jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.assessment_criteria_save(_criteria jsonb) TO service_role;


--
-- Name: FUNCTION assessment_events_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assessment_events_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.assessment_events_immutable() TO service_role;


--
-- Name: FUNCTION assessment_set_status(_assessment_id uuid, _status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assessment_set_status(_assessment_id uuid, _status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assessment_set_status(_assessment_id uuid, _status text) TO authenticated;
GRANT ALL ON FUNCTION public.assessment_set_status(_assessment_id uuid, _status text) TO service_role;


--
-- Name: FUNCTION assessment_upsert(_item_id text, _rationale text, _evidence_links jsonb, _next_review_date date, _scores jsonb, _assessment_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assessment_upsert(_item_id text, _rationale text, _evidence_links jsonb, _next_review_date date, _scores jsonb, _assessment_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assessment_upsert(_item_id text, _rationale text, _evidence_links jsonb, _next_review_date date, _scores jsonb, _assessment_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.assessment_upsert(_item_id text, _rationale text, _evidence_links jsonb, _next_review_date date, _scores jsonb, _assessment_id uuid) TO service_role;


--
-- Name: FUNCTION audit_log_export(_rows integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.audit_log_export(_rows integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.audit_log_export(_rows integer) TO authenticated;
GRANT ALL ON FUNCTION public.audit_log_export(_rows integer) TO service_role;


--
-- Name: FUNCTION audit_prune(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.audit_prune() FROM PUBLIC;
GRANT ALL ON FUNCTION public.audit_prune() TO service_role;


--
-- Name: FUNCTION audit_record(_actor uuid, _action text, _target text, _outcome text, _details text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.audit_record(_actor uuid, _action text, _target text, _outcome text, _details text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.audit_record(_actor uuid, _action text, _target text, _outcome text, _details text) TO service_role;


--
-- Name: FUNCTION bootstrap_admin(_user_id uuid, _mode text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.bootstrap_admin(_user_id uuid, _mode text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.bootstrap_admin(_user_id uuid, _mode text) TO service_role;


--
-- Name: FUNCTION can_access_request(_uid uuid, _id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.can_access_request(_uid uuid, _id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.can_access_request(_uid uuid, _id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.can_access_request(_uid uuid, _id uuid) TO service_role;


--
-- Name: FUNCTION can_access_request_path(_uid uuid, _path text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.can_access_request_path(_uid uuid, _path text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.can_access_request_path(_uid uuid, _path text) TO authenticated;
GRANT ALL ON FUNCTION public.can_access_request_path(_uid uuid, _path text) TO service_role;


--
-- Name: FUNCTION can_edit_items(_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.can_edit_items(_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.can_edit_items(_user_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.can_edit_items(_user_id uuid) TO service_role;


--
-- Name: FUNCTION can_edit_quadrant(_uid uuid, _quadrant text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text) TO authenticated;
GRANT ALL ON FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text) TO service_role;


--
-- Name: FUNCTION change_lines(_old jsonb, _new jsonb, _skip text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.change_lines(_old jsonb, _new jsonb, _skip text[]) FROM PUBLIC;


--
-- Name: FUNCTION change_short(_v jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.change_short(_v jsonb) FROM PUBLIC;


--
-- Name: FUNCTION comment_authors(_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.comment_authors(_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.comment_authors(_ids uuid[]) TO service_role;
GRANT ALL ON FUNCTION public.comment_authors(_ids uuid[]) TO authenticated;


--
-- Name: TABLE admin_credential_requests; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.admin_credential_requests TO authenticated;
GRANT ALL ON TABLE public.admin_credential_requests TO service_role;


--
-- Name: FUNCTION credential_request_decide(_id uuid, _actor uuid, _approve boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.credential_request_decide(_id uuid, _actor uuid, _approve boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.credential_request_decide(_id uuid, _actor uuid, _approve boolean) TO service_role;


--
-- Name: FUNCTION cyber_approver_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cyber_approver_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.cyber_approver_ids() TO service_role;


--
-- Name: FUNCTION cyber_worklist(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cyber_worklist() FROM PUBLIC;
GRANT ALL ON FUNCTION public.cyber_worklist() TO authenticated;


--
-- Name: FUNCTION data_cleanup(_dry_run boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.data_cleanup(_dry_run boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.data_cleanup(_dry_run boolean) TO authenticated;
GRANT ALL ON FUNCTION public.data_cleanup(_dry_run boolean) TO service_role;


--
-- Name: FUNCTION demo_snapshot_build(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.demo_snapshot_build() FROM PUBLIC;
GRANT ALL ON FUNCTION public.demo_snapshot_build() TO authenticated;
GRANT ALL ON FUNCTION public.demo_snapshot_build() TO service_role;


--
-- Name: FUNCTION demo_snapshot_capture(_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.demo_snapshot_capture(_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.demo_snapshot_capture(_note text) TO authenticated;
GRANT ALL ON FUNCTION public.demo_snapshot_capture(_note text) TO service_role;


--
-- Name: FUNCTION dependency_monitor_summary(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.dependency_monitor_summary() FROM PUBLIC;
GRANT ALL ON FUNCTION public.dependency_monitor_summary() TO service_role;
GRANT ALL ON FUNCTION public.dependency_monitor_summary() TO authenticated;


--
-- Name: FUNCTION dependency_scan_ingest(_report jsonb, _nonce text, _sent_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.dependency_scan_ingest(_report jsonb, _nonce text, _sent_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.dependency_scan_ingest(_report jsonb, _nonce text, _sent_at timestamp with time zone) TO service_role;


--
-- Name: FUNCTION editor_quadrants_set(_user uuid, _quadrants text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.editor_quadrants_set(_user uuid, _quadrants text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.editor_quadrants_set(_user uuid, _quadrants text[]) TO authenticated;
GRANT ALL ON FUNCTION public.editor_quadrants_set(_user uuid, _quadrants text[]) TO service_role;


--
-- Name: FUNCTION email_topic_set(_key text, _enabled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.email_topic_set(_key text, _enabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.email_topic_set(_key text, _enabled boolean) TO authenticated;


--
-- Name: FUNCTION evaluation_reminder_config(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.evaluation_reminder_config() FROM PUBLIC;
GRANT ALL ON FUNCTION public.evaluation_reminder_config() TO service_role;
GRANT ALL ON FUNCTION public.evaluation_reminder_config() TO authenticated;


--
-- Name: FUNCTION evaluation_reminder_email_claim(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.evaluation_reminder_email_claim() FROM PUBLIC;
GRANT ALL ON FUNCTION public.evaluation_reminder_email_claim() TO service_role;


--
-- Name: FUNCTION evaluation_reminder_plan(_today date, _days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.evaluation_reminder_plan(_today date, _days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.evaluation_reminder_plan(_today date, _days integer) TO service_role;


--
-- Name: FUNCTION evaluation_reminder_preview(_days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.evaluation_reminder_preview(_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.evaluation_reminder_preview(_days integer) TO service_role;
GRANT ALL ON FUNCTION public.evaluation_reminder_preview(_days integer) TO authenticated;


--
-- Name: FUNCTION evaluation_reminder_require_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.evaluation_reminder_require_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.evaluation_reminder_require_admin() TO service_role;


--
-- Name: FUNCTION evaluation_reminder_run(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.evaluation_reminder_run() FROM PUBLIC;
GRANT ALL ON FUNCTION public.evaluation_reminder_run() TO service_role;


--
-- Name: FUNCTION evaluation_reminder_save(_days integer, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.evaluation_reminder_save(_days integer, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.evaluation_reminder_save(_days integer, _reason text) TO service_role;
GRANT ALL ON FUNCTION public.evaluation_reminder_save(_days integer, _reason text) TO authenticated;


--
-- Name: TABLE exit_plans; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.exit_plans TO authenticated;
GRANT ALL ON TABLE public.exit_plans TO service_role;


--
-- Name: FUNCTION exit_plan_can_edit(_uid uuid, _plan public.exit_plans); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_can_edit(_uid uuid, _plan public.exit_plans) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_can_edit(_uid uuid, _plan public.exit_plans) TO service_role;


--
-- Name: FUNCTION exit_plan_get(_item text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_get(_item text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_get(_item text) TO authenticated;
GRANT ALL ON FUNCTION public.exit_plan_get(_item text) TO service_role;


--
-- Name: FUNCTION exit_plan_open(_item text, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_open(_item text, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_open(_item text, _reason text) TO authenticated;
GRANT ALL ON FUNCTION public.exit_plan_open(_item text, _reason text) TO service_role;


--
-- Name: FUNCTION exit_plan_open_internal(_item text, _actor uuid, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_open_internal(_item text, _actor uuid, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_open_internal(_item text, _actor uuid, _reason text) TO service_role;


--
-- Name: FUNCTION exit_plan_reminder_plan(_today date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_reminder_plan(_today date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_reminder_plan(_today date) TO service_role;


--
-- Name: FUNCTION exit_plan_reminder_preview(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_reminder_preview() FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_reminder_preview() TO authenticated;
GRANT ALL ON FUNCTION public.exit_plan_reminder_preview() TO service_role;


--
-- Name: FUNCTION exit_plan_reminder_run(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_reminder_run() FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_reminder_run() TO service_role;


--
-- Name: FUNCTION exit_plan_require(_uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_require(_uid uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_require(_uid uuid) TO service_role;


--
-- Name: FUNCTION exit_plan_save(_plan uuid, _p jsonb, _expected_revision integer, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_save(_plan uuid, _p jsonb, _expected_revision integer, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_save(_plan uuid, _p jsonb, _expected_revision integer, _reason text) TO authenticated;
GRANT ALL ON FUNCTION public.exit_plan_save(_plan uuid, _p jsonb, _expected_revision integer, _reason text) TO service_role;


--
-- Name: FUNCTION exit_plan_step_save(_plan uuid, _step uuid, _p jsonb, _expected_revision integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.exit_plan_step_save(_plan uuid, _step uuid, _p jsonb, _expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exit_plan_step_save(_plan uuid, _step uuid, _p jsonb, _expected_revision integer) TO authenticated;
GRANT ALL ON FUNCTION public.exit_plan_step_save(_plan uuid, _step uuid, _p jsonb, _expected_revision integer) TO service_role;


--
-- Name: FUNCTION feature_actor_names(_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_actor_names(_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_actor_names(_ids uuid[]) TO authenticated;
GRANT ALL ON FUNCTION public.feature_actor_names(_ids uuid[]) TO service_role;


--
-- Name: FUNCTION feature_allowed(_key text, _uid uuid, _seen text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_allowed(_key text, _uid uuid, _seen text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_allowed(_key text, _uid uuid, _seen text[]) TO authenticated;
GRANT ALL ON FUNCTION public.feature_allowed(_key text, _uid uuid, _seen text[]) TO service_role;
GRANT ALL ON FUNCTION public.feature_allowed(_key text, _uid uuid, _seen text[]) TO anon;


--
-- Name: FUNCTION feature_enabled(_key text, _seen text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_enabled(_key text, _seen text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_enabled(_key text, _seen text[]) TO authenticated;
GRANT ALL ON FUNCTION public.feature_enabled(_key text, _seen text[]) TO service_role;
GRANT ALL ON FUNCTION public.feature_enabled(_key text, _seen text[]) TO anon;


--
-- Name: FUNCTION feature_event_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_event_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_event_immutable() TO service_role;


--
-- Name: FUNCTION feature_flag_set(_changes jsonb, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_flag_set(_changes jsonb, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_flag_set(_changes jsonb, _reason text) TO authenticated;
GRANT ALL ON FUNCTION public.feature_flag_set(_changes jsonb, _reason text) TO service_role;


--
-- Name: FUNCTION feature_flags_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_flags_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_flags_admin() TO authenticated;
GRANT ALL ON FUNCTION public.feature_flags_admin() TO service_role;


--
-- Name: FUNCTION feature_require(_key text, _uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_require(_key text, _uid uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_require(_key text, _uid uuid) TO authenticated;
GRANT ALL ON FUNCTION public.feature_require(_key text, _uid uuid) TO service_role;
GRANT ALL ON FUNCTION public.feature_require(_key text, _uid uuid) TO anon;


--
-- Name: FUNCTION feature_require_operation(_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_require_operation(_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_require_operation(_key text) TO authenticated;
GRANT ALL ON FUNCTION public.feature_require_operation(_key text) TO service_role;
GRANT ALL ON FUNCTION public.feature_require_operation(_key text) TO anon;


--
-- Name: FUNCTION feature_table_write_gate(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.feature_table_write_gate() FROM PUBLIC;
GRANT ALL ON FUNCTION public.feature_table_write_gate() TO service_role;


--
-- Name: FUNCTION gov_action_progress(_id uuid, _progress integer, _status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_action_progress(_id uuid, _progress integer, _status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_action_progress(_id uuid, _progress integer, _status text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_action_progress(_id uuid, _progress integer, _status text) TO service_role;


--
-- Name: FUNCTION gov_action_save(_id uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_action_save(_id uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_action_save(_id uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_action_save(_id uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_agenda_order(_meeting uuid, _ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_agenda_order(_meeting uuid, _ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_agenda_order(_meeting uuid, _ids uuid[]) TO authenticated;
GRANT ALL ON FUNCTION public.gov_agenda_order(_meeting uuid, _ids uuid[]) TO service_role;


--
-- Name: FUNCTION gov_attendance_set(_meeting uuid, _member uuid, _status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_attendance_set(_meeting uuid, _member uuid, _status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_attendance_set(_meeting uuid, _member uuid, _status text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_attendance_set(_meeting uuid, _member uuid, _status text) TO service_role;


--
-- Name: FUNCTION gov_can_read(_u uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_can_read(_u uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_can_read(_u uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_can_read(_u uuid) TO service_role;


--
-- Name: FUNCTION gov_can_run(_u uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_can_run(_u uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_can_run(_u uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_can_run(_u uuid) TO service_role;


--
-- Name: FUNCTION gov_circulation_open(_item uuid, _days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_circulation_open(_item uuid, _days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_circulation_open(_item uuid, _days integer) TO authenticated;
GRANT ALL ON FUNCTION public.gov_circulation_open(_item uuid, _days integer) TO service_role;


--
-- Name: FUNCTION gov_decide(_item uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_decide(_item uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_decide(_item uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_decide(_item uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_decision_apply(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_decision_apply(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_decision_apply(_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_decision_apply(_id uuid) TO service_role;


--
-- Name: FUNCTION gov_decision_review(_id uuid, _status text, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_decision_review(_id uuid, _status text, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_decision_review(_id uuid, _status text, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_decision_review(_id uuid, _status text, _note text) TO service_role;


--
-- Name: FUNCTION gov_exception_save(_id uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_exception_save(_id uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_exception_save(_id uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_exception_save(_id uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_fast_track(_item uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_fast_track(_item uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_fast_track(_item uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_fast_track(_item uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_is_manager(_u uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_is_manager(_u uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_is_manager(_u uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_is_manager(_u uuid) TO service_role;


--
-- Name: FUNCTION gov_is_recused(_item uuid, _member uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_is_recused(_item uuid, _member uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_is_recused(_item uuid, _member uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_is_recused(_item uuid, _member uuid) TO service_role;


--
-- Name: TABLE gov_members; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_members TO authenticated;
GRANT ALL ON TABLE public.gov_members TO service_role;


--
-- Name: FUNCTION gov_is_voter(m public.gov_members); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_is_voter(m public.gov_members) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_is_voter(m public.gov_members) TO authenticated;
GRANT ALL ON FUNCTION public.gov_is_voter(m public.gov_members) TO service_role;


--
-- Name: FUNCTION gov_item_ai_summary(_id uuid, _text text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_item_ai_summary(_id uuid, _text text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_item_ai_summary(_id uuid, _text text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_item_ai_summary(_id uuid, _text text) TO service_role;


--
-- Name: FUNCTION gov_item_from_request(_request uuid, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_item_from_request(_request uuid, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_item_from_request(_request uuid, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_item_from_request(_request uuid, _note text) TO service_role;


--
-- Name: FUNCTION gov_item_requirement(_id uuid, _key text, _done boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_item_requirement(_id uuid, _key text, _done boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_item_requirement(_id uuid, _key text, _done boolean) TO authenticated;
GRANT ALL ON FUNCTION public.gov_item_requirement(_id uuid, _key text, _done boolean) TO service_role;


--
-- Name: FUNCTION gov_item_save(_id uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_item_save(_id uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_item_save(_id uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_item_save(_id uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_item_schedule(_id uuid, _meeting uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_item_schedule(_id uuid, _meeting uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_item_schedule(_id uuid, _meeting uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_item_schedule(_id uuid, _meeting uuid) TO service_role;


--
-- Name: FUNCTION gov_item_set_status(_id uuid, _status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_item_set_status(_id uuid, _status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_item_set_status(_id uuid, _status text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_item_set_status(_id uuid, _status text) TO service_role;


--
-- Name: FUNCTION gov_meeting_advance(_id uuid, _to text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_meeting_advance(_id uuid, _to text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_meeting_advance(_id uuid, _to text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_meeting_advance(_id uuid, _to text) TO service_role;


--
-- Name: FUNCTION gov_meeting_delete(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_meeting_delete(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_meeting_delete(_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_meeting_delete(_id uuid) TO service_role;


--
-- Name: FUNCTION gov_meeting_save(_id uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_meeting_save(_id uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_meeting_save(_id uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_meeting_save(_id uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_member_of(_u uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_member_of(_u uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_member_of(_u uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_member_of(_u uuid) TO service_role;


--
-- Name: FUNCTION gov_member_save(_id uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_member_save(_id uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_member_save(_id uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_member_save(_id uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_metrics(_from timestamp with time zone, _to timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_metrics(_from timestamp with time zone, _to timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_metrics(_from timestamp with time zone, _to timestamp with time zone) TO authenticated;
GRANT ALL ON FUNCTION public.gov_metrics(_from timestamp with time zone, _to timestamp with time zone) TO service_role;


--
-- Name: FUNCTION gov_minutes_approve(_meeting uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_minutes_approve(_meeting uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_minutes_approve(_meeting uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_minutes_approve(_meeting uuid) TO service_role;


--
-- Name: FUNCTION gov_minutes_save(_meeting uuid, _body text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_minutes_save(_meeting uuid, _body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_minutes_save(_meeting uuid, _body text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_minutes_save(_meeting uuid, _body text) TO service_role;


--
-- Name: FUNCTION gov_public_decisions(_technology text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_public_decisions(_technology text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_public_decisions(_technology text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_public_decisions(_technology text) TO service_role;


--
-- Name: FUNCTION gov_record_decision(_item uuid, _channel text, _p jsonb, _t jsonb, _u uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_record_decision(_item uuid, _channel text, _p jsonb, _t jsonb, _u uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_record_decision(_item uuid, _channel text, _p jsonb, _t jsonb, _u uuid) TO service_role;


--
-- Name: FUNCTION gov_recusal_set(_item uuid, _member uuid, _on boolean, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_recusal_set(_item uuid, _member uuid, _on boolean, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_recusal_set(_item uuid, _member uuid, _on boolean, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_recusal_set(_item uuid, _member uuid, _on boolean, _note text) TO service_role;


--
-- Name: FUNCTION gov_reminder_counts(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_reminder_counts() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_reminder_counts() TO service_role;


--
-- Name: FUNCTION gov_require(_level text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_require(_level text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_require(_level text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_require(_level text) TO service_role;


--
-- Name: FUNCTION gov_requirements_done(_r jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_requirements_done(_r jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_requirements_done(_r jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_requirements_done(_r jsonb) TO service_role;


--
-- Name: FUNCTION gov_requirements_template(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_requirements_template() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_requirements_template() TO service_role;


--
-- Name: FUNCTION gov_self_or_staff(_u uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_self_or_staff(_u uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_self_or_staff(_u uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_self_or_staff(_u uuid) TO service_role;


--
-- Name: FUNCTION gov_settings_save(_p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_settings_save(_p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_settings_save(_p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_settings_save(_p jsonb) TO service_role;


--
-- Name: TABLE gov_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_items TO authenticated;
GRANT ALL ON TABLE public.gov_items TO service_role;


--
-- Name: FUNCTION gov_sync_request(_item public.gov_items, _outcome text, _text text, _actor uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_sync_request(_item public.gov_items, _outcome text, _text text, _actor uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_sync_request(_item public.gov_items, _outcome text, _text text, _actor uuid) TO service_role;


--
-- Name: FUNCTION gov_tally(_item uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_tally(_item uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_tally(_item uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_tally(_item uuid) TO service_role;


--
-- Name: FUNCTION gov_target_delete(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_target_delete(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_target_delete(_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_target_delete(_id uuid) TO service_role;


--
-- Name: FUNCTION gov_target_save(_id uuid, _p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_target_save(_id uuid, _p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_target_save(_id uuid, _p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.gov_target_save(_id uuid, _p jsonb) TO service_role;


--
-- Name: FUNCTION gov_vote_cast(_item uuid, _vote text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_vote_cast(_item uuid, _vote text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_vote_cast(_item uuid, _vote text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_vote_cast(_item uuid, _vote text) TO service_role;


--
-- Name: FUNCTION gov_vote_open(_item uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_vote_open(_item uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_vote_open(_item uuid) TO authenticated;
GRANT ALL ON FUNCTION public.gov_vote_open(_item uuid) TO service_role;


--
-- Name: FUNCTION gov_vote_record(_item uuid, _member uuid, _vote text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_vote_record(_item uuid, _member uuid, _vote text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_vote_record(_item uuid, _member uuid, _vote text) TO authenticated;
GRANT ALL ON FUNCTION public.gov_vote_record(_item uuid, _member uuid, _vote text) TO service_role;


--
-- Name: FUNCTION gov_vote_write(_item uuid, _member uuid, _vote text, _by uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gov_vote_write(_item uuid, _member uuid, _vote text, _by uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_vote_write(_item uuid, _member uuid, _vote text, _by uuid) TO service_role;


--
-- Name: FUNCTION governance_next_stage(_stage text, _financial boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.governance_next_stage(_stage text, _financial boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.governance_next_stage(_stage text, _financial boolean) TO authenticated;
GRANT ALL ON FUNCTION public.governance_next_stage(_stage text, _financial boolean) TO service_role;


--
-- Name: FUNCTION governance_policy_save(_quorum integer, _allow_self_approval boolean, _allow_reopen boolean, _financial_default boolean, _sla_days jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.governance_policy_save(_quorum integer, _allow_self_approval boolean, _allow_reopen boolean, _financial_default boolean, _sla_days jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.governance_policy_save(_quorum integer, _allow_self_approval boolean, _allow_reopen boolean, _financial_default boolean, _sla_days jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.governance_policy_save(_quorum integer, _allow_self_approval boolean, _allow_reopen boolean, _financial_default boolean, _sla_days jsonb) TO service_role;


--
-- Name: FUNCTION governance_reviewers(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.governance_reviewers() FROM PUBLIC;
GRANT ALL ON FUNCTION public.governance_reviewers() TO authenticated;
GRANT ALL ON FUNCTION public.governance_reviewers() TO service_role;


--
-- Name: FUNCTION governance_set_git_sync_mode(_mode text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.governance_set_git_sync_mode(_mode text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.governance_set_git_sync_mode(_mode text) TO authenticated;
GRANT ALL ON FUNCTION public.governance_set_git_sync_mode(_mode text) TO service_role;


--
-- Name: FUNCTION governance_set_static_sync_secret(_allow boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.governance_set_static_sync_secret(_allow boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.governance_set_static_sync_secret(_allow boolean) TO service_role;
GRANT ALL ON FUNCTION public.governance_set_static_sync_secret(_allow boolean) TO authenticated;


--
-- Name: FUNCTION guard_last_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.guard_last_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.guard_last_admin() TO service_role;


--
-- Name: FUNCTION handle_first_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.handle_first_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.handle_first_admin() TO service_role;


--
-- Name: FUNCTION has_role(_user_id uuid, _role public.app_role); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.has_role(_user_id uuid, _role public.app_role) FROM PUBLIC;
GRANT ALL ON FUNCTION public.has_role(_user_id uuid, _role public.app_role) TO authenticated;
GRANT ALL ON FUNCTION public.has_role(_user_id uuid, _role public.app_role) TO service_role;


--
-- Name: FUNCTION history_date(_v text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.history_date(_v text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.history_date(_v text) TO service_role;


--
-- Name: FUNCTION history_keep_latest(_h jsonb, _n integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.history_keep_latest(_h jsonb, _n integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.history_keep_latest(_h jsonb, _n integer) TO service_role;


--
-- Name: FUNCTION hold_compliance_report(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.hold_compliance_report() FROM PUBLIC;
GRANT ALL ON FUNCTION public.hold_compliance_report() TO service_role;
GRANT ALL ON FUNCTION public.hold_compliance_report() TO authenticated;


--
-- Name: FUNCTION home_layout_color_valid(v jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.home_layout_color_valid(v jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.home_layout_color_valid(v jsonb) TO service_role;


--
-- Name: FUNCTION home_layout_default(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.home_layout_default() FROM PUBLIC;
GRANT ALL ON FUNCTION public.home_layout_default() TO service_role;


--
-- Name: FUNCTION home_layout_read(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.home_layout_read() FROM PUBLIC;
GRANT ALL ON FUNCTION public.home_layout_read() TO service_role;
GRANT ALL ON FUNCTION public.home_layout_read() TO authenticated;


--
-- Name: FUNCTION home_layout_save(_layout jsonb, _expected timestamp with time zone, _action text, _version text, _confirmation text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.home_layout_save(_layout jsonb, _expected timestamp with time zone, _action text, _version text, _confirmation text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.home_layout_save(_layout jsonb, _expected timestamp with time zone, _action text, _version text, _confirmation text) TO service_role;
GRANT ALL ON FUNCTION public.home_layout_save(_layout jsonb, _expected timestamp with time zone, _action text, _version text, _confirmation text) TO authenticated;


--
-- Name: FUNCTION home_layout_valid(v jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.home_layout_valid(v jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.home_layout_valid(v jsonb) TO service_role;


--
-- Name: FUNCTION home_layout_write_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.home_layout_write_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.home_layout_write_guard() TO service_role;


--
-- Name: FUNCTION ingest_radar_event(_kind text, _query text, _client text, _results integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ingest_radar_event(_kind text, _query text, _client text, _results integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ingest_radar_event(_kind text, _query text, _client text, _results integer) TO service_role;


--
-- Name: FUNCTION insights_require_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.insights_require_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.insights_require_admin() TO service_role;


--
-- Name: FUNCTION integration_audit(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.integration_audit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.integration_audit() TO service_role;


--
-- Name: FUNCTION integration_connectors_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.integration_connectors_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.integration_connectors_guard() TO service_role;


--
-- Name: FUNCTION is_active_admin(_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_active_admin(_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_active_admin(_user_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_active_admin(_user_id uuid) TO service_role;


--
-- Name: FUNCTION is_cyber_approver(_uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_cyber_approver(_uid uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_cyber_approver(_uid uuid) TO authenticated;


--
-- Name: FUNCTION is_not_suspended(_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_not_suspended(_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_not_suspended(_user_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_not_suspended(_user_id uuid) TO service_role;


--
-- Name: FUNCTION is_role_holder(_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_role_holder(_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_role_holder(_user_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_role_holder(_user_id uuid) TO service_role;


--
-- Name: FUNCTION is_working_day(_d date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_working_day(_d date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_working_day(_d date) TO service_role;


--
-- Name: FUNCTION item_comment_add(_item_id text, _body text, _parent_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.item_comment_add(_item_id text, _body text, _parent_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.item_comment_add(_item_id text, _body text, _parent_id uuid) TO service_role;
GRANT ALL ON FUNCTION public.item_comment_add(_item_id text, _body text, _parent_id uuid) TO authenticated;


--
-- Name: FUNCTION item_comment_edit(_id uuid, _body text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.item_comment_edit(_id uuid, _body text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.item_comment_edit(_id uuid, _body text) TO service_role;
GRANT ALL ON FUNCTION public.item_comment_edit(_id uuid, _body text) TO authenticated;


--
-- Name: FUNCTION item_comment_hide(_id uuid, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.item_comment_hide(_id uuid, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.item_comment_hide(_id uuid, _reason text) TO service_role;
GRANT ALL ON FUNCTION public.item_comment_hide(_id uuid, _reason text) TO authenticated;


--
-- Name: FUNCTION item_comment_notify_mentions(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.item_comment_notify_mentions() FROM PUBLIC;


--
-- Name: FUNCTION item_comment_unhide(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.item_comment_unhide(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.item_comment_unhide(_id uuid) TO service_role;
GRANT ALL ON FUNCTION public.item_comment_unhide(_id uuid) TO authenticated;


--
-- Name: FUNCTION lifecycle_can_edit(_item text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_can_edit(_item text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_can_edit(_item text) TO authenticated;


--
-- Name: FUNCTION lifecycle_claim(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_claim(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_claim(_limit integer) TO service_role;


--
-- Name: FUNCTION lifecycle_eol_plan(_today date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_eol_plan(_today date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_eol_plan(_today date) TO service_role;


--
-- Name: FUNCTION lifecycle_finish(_token uuid, _result jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_finish(_token uuid, _result jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_finish(_token uuid, _result jsonb) TO service_role;


--
-- Name: FUNCTION lifecycle_licence_notices_release(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_licence_notices_release() FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_licence_notices_release() TO service_role;


--
-- Name: FUNCTION lifecycle_may_edit(_uid uuid, _item text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_may_edit(_uid uuid, _item text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_may_edit(_uid uuid, _item text) TO service_role;


--
-- Name: FUNCTION lifecycle_record(_token uuid, _item text, _facts jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_record(_token uuid, _item text, _facts jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_record(_token uuid, _item text, _facts jsonb) TO service_role;


--
-- Name: FUNCTION lifecycle_set_sources(_item text, _eol_product text, _eol_cycle text, _ecosystem text, _package text, _release_notes text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lifecycle_set_sources(_item text, _eol_product text, _eol_cycle text, _ecosystem text, _package text, _release_notes text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.lifecycle_set_sources(_item text, _eol_product text, _eol_cycle text, _ecosystem text, _package text, _release_notes text) TO authenticated;


--
-- Name: FUNCTION log_client_signin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.log_client_signin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_client_signin() TO authenticated;
GRANT ALL ON FUNCTION public.log_client_signin() TO service_role;


--
-- Name: FUNCTION log_radar_change(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.log_radar_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_radar_change() TO service_role;


--
-- Name: FUNCTION log_role_change(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.log_role_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_role_change() TO service_role;


--
-- Name: FUNCTION mentioned_users(_text text, _candidates uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.mentioned_users(_text text, _candidates uuid[]) FROM PUBLIC;


--
-- Name: FUNCTION notification_email_claim(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notification_email_claim(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notification_email_claim(_limit integer) TO service_role;


--
-- Name: FUNCTION notification_email_done(_id bigint, _ok boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notification_email_done(_id bigint, _ok boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notification_email_done(_id bigint, _ok boolean) TO service_role;


--
-- Name: FUNCTION notifications_mark_read(_ids bigint[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notifications_mark_read(_ids bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notifications_mark_read(_ids bigint[]) TO authenticated;
GRANT ALL ON FUNCTION public.notifications_mark_read(_ids bigint[]) TO service_role;


--
-- Name: FUNCTION notify_admins_new_request(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_admins_new_request() FROM PUBLIC;


--
-- Name: FUNCTION notify_enqueue(_key text, _kind text, _item text, _en text, _ar text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_enqueue(_key text, _kind text, _item text, _en text, _ar text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_enqueue(_key text, _kind text, _item text, _en text, _ar text) TO service_role;


--
-- Name: TABLE notification_outbox; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.notification_outbox TO authenticated;
GRANT ALL ON TABLE public.notification_outbox TO service_role;


--
-- Name: FUNCTION notify_fanout(_o public.notification_outbox); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_fanout(_o public.notification_outbox) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_fanout(_o public.notification_outbox) TO service_role;


--
-- Name: FUNCTION notify_on_change_event(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_on_change_event() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_on_change_event() TO service_role;


--
-- Name: FUNCTION notify_on_publication(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_on_publication() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_on_publication() TO service_role;


--
-- Name: FUNCTION notify_process(_o public.notification_outbox); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_process(_o public.notification_outbox) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_process(_o public.notification_outbox) TO service_role;


--
-- Name: TABLE technology_requests; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.technology_requests TO authenticated;
GRANT ALL ON TABLE public.technology_requests TO service_role;


--
-- Name: FUNCTION notify_request_owner(_r public.technology_requests, _key text, _en text, _ar text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_request_owner(_r public.technology_requests, _key text, _en text, _ar text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_request_owner(_r public.technology_requests, _key text, _en text, _ar text) TO service_role;


--
-- Name: FUNCTION notify_request_stage_change_f5(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_request_stage_change_f5() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_request_stage_change_f5() TO service_role;


--
-- Name: FUNCTION notify_retry_pending(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_retry_pending() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_retry_pending() TO service_role;


--
-- Name: FUNCTION notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) TO service_role;


--
-- Name: FUNCTION operational_health(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.operational_health() FROM PUBLIC;
GRANT ALL ON FUNCTION public.operational_health() TO authenticated;
GRANT ALL ON FUNCTION public.operational_health() TO service_role;


--
-- Name: FUNCTION ops_access(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_access() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_access() TO service_role;
GRANT ALL ON FUNCTION public.ops_access() TO authenticated;


--
-- Name: FUNCTION ops_capture_integration_failure(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_capture_integration_failure() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_capture_integration_failure() TO service_role;


--
-- Name: FUNCTION ops_error_record(_fingerprint text, _category text, _severity text, _environment text, _app_version text, _module text, _message text, _stack text, _trust text, _request_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_error_record(_fingerprint text, _category text, _severity text, _environment text, _app_version text, _module text, _message text, _stack text, _trust text, _request_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_error_record(_fingerprint text, _category text, _severity text, _environment text, _app_version text, _module text, _message text, _stack text, _trust text, _request_id text) TO service_role;


--
-- Name: FUNCTION ops_error_set_status(_id uuid, _status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_error_set_status(_id uuid, _status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_error_set_status(_id uuid, _status text) TO service_role;
GRANT ALL ON FUNCTION public.ops_error_set_status(_id uuid, _status text) TO authenticated;


--
-- Name: FUNCTION ops_errors_search(_from timestamp with time zone, _to timestamp with time zone, _severities text[], _categories text[], _statuses text[], _module text, _environment text, _q text, _id uuid, _limit integer, _offset integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_errors_search(_from timestamp with time zone, _to timestamp with time zone, _severities text[], _categories text[], _statuses text[], _module text, _environment text, _q text, _id uuid, _limit integer, _offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_errors_search(_from timestamp with time zone, _to timestamp with time zone, _severities text[], _categories text[], _statuses text[], _module text, _environment text, _q text, _id uuid, _limit integer, _offset integer) TO service_role;
GRANT ALL ON FUNCTION public.ops_errors_search(_from timestamp with time zone, _to timestamp with time zone, _severities text[], _categories text[], _statuses text[], _module text, _environment text, _q text, _id uuid, _limit integer, _offset integer) TO authenticated;


--
-- Name: FUNCTION ops_errors_summary(_from timestamp with time zone, _to timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_errors_summary(_from timestamp with time zone, _to timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_errors_summary(_from timestamp with time zone, _to timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.ops_errors_summary(_from timestamp with time zone, _to timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION ops_health_record(_service text, _status text, _latency integer, _code text, _source text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_health_record(_service text, _status text, _latency integer, _code text, _source text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_health_record(_service text, _status text, _latency integer, _code text, _source text) TO service_role;


--
-- Name: FUNCTION ops_health_summary(_days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_health_summary(_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_health_summary(_days integer) TO service_role;
GRANT ALL ON FUNCTION public.ops_health_summary(_days integer) TO authenticated;


--
-- Name: FUNCTION ops_history_lock(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_history_lock() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_history_lock() TO service_role;


--
-- Name: FUNCTION ops_job_failed(_job text, _detail text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_job_failed(_job text, _detail text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_job_failed(_job text, _detail text) TO service_role;


--
-- Name: FUNCTION ops_monitoring_prune(_dry_run boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_monitoring_prune(_dry_run boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_monitoring_prune(_dry_run boolean) TO service_role;


--
-- Name: FUNCTION ops_monitoring_prune_preview(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_monitoring_prune_preview() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_monitoring_prune_preview() TO service_role;
GRANT ALL ON FUNCTION public.ops_monitoring_prune_preview() TO authenticated;


--
-- Name: FUNCTION ops_notify_admins(_key text, _item text, _text text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_notify_admins(_key text, _item text, _text text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_notify_admins(_key text, _item text, _text text) TO service_role;


--
-- Name: FUNCTION ops_require(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_require() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_require() TO service_role;


--
-- Name: FUNCTION ops_require_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_require_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_require_admin() TO service_role;


--
-- Name: FUNCTION ops_service_config_set(_service text, _interval integer, _timeout integer, _degraded integer, _fail integer, _recover integer, _notify boolean, _enabled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_service_config_set(_service text, _interval integer, _timeout integer, _degraded integer, _fail integer, _recover integer, _notify boolean, _enabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_service_config_set(_service text, _interval integer, _timeout integer, _degraded integer, _fail integer, _recover integer, _notify boolean, _enabled boolean) TO service_role;
GRANT ALL ON FUNCTION public.ops_service_config_set(_service text, _interval integer, _timeout integer, _degraded integer, _fail integer, _recover integer, _notify boolean, _enabled boolean) TO authenticated;


--
-- Name: FUNCTION ops_services_due(_force boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_services_due(_force boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_services_due(_force boolean) TO service_role;


--
-- Name: FUNCTION ops_trends_late_check(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ops_trends_late_check() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ops_trends_late_check() TO service_role;


--
-- Name: FUNCTION perm_can_quadrant(_uid uuid, _q text, _edit boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_can_quadrant(_uid uuid, _q text, _edit boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_can_quadrant(_uid uuid, _q text, _edit boolean) TO service_role;
GRANT ALL ON FUNCTION public.perm_can_quadrant(_uid uuid, _q text, _edit boolean) TO authenticated;


--
-- Name: FUNCTION perm_can_service(_uid uuid, _svc text, _need text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_can_service(_uid uuid, _svc text, _need text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_can_service(_uid uuid, _svc text, _need text) TO service_role;
GRANT ALL ON FUNCTION public.perm_can_service(_uid uuid, _svc text, _need text) TO authenticated;


--
-- Name: FUNCTION perm_can_technology(_uid uuid, _item text, _edit boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_can_technology(_uid uuid, _item text, _edit boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_can_technology(_uid uuid, _item text, _edit boolean) TO service_role;
GRANT ALL ON FUNCTION public.perm_can_technology(_uid uuid, _item text, _edit boolean) TO authenticated;


--
-- Name: FUNCTION perm_categories_sync_trigger(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_categories_sync_trigger() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_categories_sync_trigger() TO service_role;


--
-- Name: FUNCTION perm_group_delete(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_group_delete(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_group_delete(_id uuid) TO service_role;
GRANT ALL ON FUNCTION public.perm_group_delete(_id uuid) TO authenticated;


--
-- Name: FUNCTION perm_group_save(_id uuid, _name text, _description text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_group_save(_id uuid, _name text, _description text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_group_save(_id uuid, _name text, _description text) TO service_role;
GRANT ALL ON FUNCTION public.perm_group_save(_id uuid, _name text, _description text) TO authenticated;


--
-- Name: FUNCTION perm_group_set_members(_group uuid, _users uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_group_set_members(_group uuid, _users uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_group_set_members(_group uuid, _users uuid[]) TO service_role;
GRANT ALL ON FUNCTION public.perm_group_set_members(_group uuid, _users uuid[]) TO authenticated;


--
-- Name: FUNCTION perm_level_rank(_l text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_level_rank(_l text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_level_rank(_l text) TO service_role;
GRANT ALL ON FUNCTION public.perm_level_rank(_l text) TO authenticated;


--
-- Name: FUNCTION perm_live(_exp timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_live(_exp timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_live(_exp timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.perm_live(_exp timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION perm_my_denied_services(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_my_denied_services() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_my_denied_services() TO service_role;
GRANT ALL ON FUNCTION public.perm_my_denied_services() TO authenticated;


--
-- Name: FUNCTION perm_my_locked_technologies(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_my_locked_technologies() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_my_locked_technologies() TO service_role;
GRANT ALL ON FUNCTION public.perm_my_locked_technologies() TO authenticated;


--
-- Name: FUNCTION perm_my_services(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_my_services() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_my_services() TO service_role;
GRANT ALL ON FUNCTION public.perm_my_services() TO authenticated;


--
-- Name: FUNCTION perm_radar_items_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_radar_items_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_radar_items_guard() TO service_role;


--
-- Name: FUNCTION perm_requests_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_requests_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_requests_guard() TO service_role;


--
-- Name: FUNCTION perm_require_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_require_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_require_admin() TO service_role;


--
-- Name: FUNCTION perm_require_service(_svc text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_require_service(_svc text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_require_service(_svc text) TO service_role;
GRANT ALL ON FUNCTION public.perm_require_service(_svc text) TO authenticated;


--
-- Name: FUNCTION perm_service_denied(_uid uuid, _svc text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_service_denied(_uid uuid, _svc text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_service_denied(_uid uuid, _svc text) TO service_role;


--
-- Name: FUNCTION perm_service_level(_uid uuid, _svc text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_service_level(_uid uuid, _svc text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_service_level(_uid uuid, _svc text) TO service_role;
GRANT ALL ON FUNCTION public.perm_service_level(_uid uuid, _svc text) TO authenticated;


--
-- Name: FUNCTION perm_set_quadrant_grant(_subject_type text, _subject uuid, _quadrant text, _level text, _expires timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_set_quadrant_grant(_subject_type text, _subject uuid, _quadrant text, _level text, _expires timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_set_quadrant_grant(_subject_type text, _subject uuid, _quadrant text, _level text, _expires timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.perm_set_quadrant_grant(_subject_type text, _subject uuid, _quadrant text, _level text, _expires timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION perm_set_service_grant(_subject_type text, _subject uuid, _service text, _level text, _expires timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_set_service_grant(_subject_type text, _subject uuid, _service text, _level text, _expires timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_set_service_grant(_subject_type text, _subject uuid, _service text, _level text, _expires timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.perm_set_service_grant(_subject_type text, _subject uuid, _service text, _level text, _expires timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION perm_set_technology_grant(_subject_type text, _subject uuid, _item text, _level text, _expires timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_set_technology_grant(_subject_type text, _subject uuid, _item text, _level text, _expires timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_set_technology_grant(_subject_type text, _subject uuid, _item text, _level text, _expires timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.perm_set_technology_grant(_subject_type text, _subject uuid, _item text, _level text, _expires timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION perm_set_user_groups(_user uuid, _groups uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_set_user_groups(_user uuid, _groups uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_set_user_groups(_user uuid, _groups uuid[]) TO service_role;
GRANT ALL ON FUNCTION public.perm_set_user_groups(_user uuid, _groups uuid[]) TO authenticated;


--
-- Name: FUNCTION perm_sync_quadrant_groups(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_sync_quadrant_groups() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_sync_quadrant_groups() TO service_role;
GRANT ALL ON FUNCTION public.perm_sync_quadrant_groups() TO authenticated;


--
-- Name: FUNCTION perm_sync_quadrant_groups_core(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_sync_quadrant_groups_core() FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_sync_quadrant_groups_core() TO service_role;


--
-- Name: FUNCTION perm_technology_locked(_uid uuid, _item text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.perm_technology_locked(_uid uuid, _item text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.perm_technology_locked(_uid uuid, _item text) TO service_role;


--
-- Name: FUNCTION public_holiday_remove(_day date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.public_holiday_remove(_day date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.public_holiday_remove(_day date) TO authenticated;
GRANT ALL ON FUNCTION public.public_holiday_remove(_day date) TO service_role;


--
-- Name: FUNCTION public_holiday_save(_day date, _name text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.public_holiday_save(_day date, _name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.public_holiday_save(_day date, _name text) TO authenticated;
GRANT ALL ON FUNCTION public.public_holiday_save(_day date, _name text) TO service_role;


--
-- Name: FUNCTION quarterly_report_schedule_get(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.quarterly_report_schedule_get() FROM PUBLIC;
GRANT ALL ON FUNCTION public.quarterly_report_schedule_get() TO authenticated;
GRANT ALL ON FUNCTION public.quarterly_report_schedule_get() TO service_role;


--
-- Name: FUNCTION quarterly_report_schedule_recipients(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.quarterly_report_schedule_recipients() FROM PUBLIC;
GRANT ALL ON FUNCTION public.quarterly_report_schedule_recipients() TO service_role;


--
-- Name: FUNCTION quarterly_report_schedule_save(_enabled boolean, _recipients text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.quarterly_report_schedule_save(_enabled boolean, _recipients text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.quarterly_report_schedule_save(_enabled boolean, _recipients text[]) TO authenticated;
GRANT ALL ON FUNCTION public.quarterly_report_schedule_save(_enabled boolean, _recipients text[]) TO service_role;


--
-- Name: FUNCTION r11_may_inspect(_target uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.r11_may_inspect(_target uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.r11_may_inspect(_target uuid) TO service_role;


--
-- Name: FUNCTION radar_change_events_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_change_events_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_change_events_immutable() TO service_role;


--
-- Name: FUNCTION radar_config_public(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_config_public() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_config_public() TO authenticated;
GRANT ALL ON FUNCTION public.radar_config_public() TO service_role;
GRANT ALL ON FUNCTION public.radar_config_public() TO anon;


--
-- Name: FUNCTION radar_config_validate_logo(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_config_validate_logo() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_config_validate_logo() TO service_role;


--
-- Name: FUNCTION radar_create_draft(_title text, _release_date date, _changelog text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_create_draft(_title text, _release_date date, _changelog text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_create_draft(_title text, _release_date date, _changelog text) TO service_role;


--
-- Name: FUNCTION radar_current_publication_refresh(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_current_publication_refresh() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_current_publication_refresh() TO service_role;


--
-- Name: FUNCTION radar_discard_draft(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_discard_draft(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_discard_draft(_id uuid) TO service_role;


--
-- Name: FUNCTION radar_import_batch(_mode text, _items jsonb, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_import_batch(_mode text, _items jsonb, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_import_batch(_mode text, _items jsonb, _reason text) TO authenticated;
GRANT ALL ON FUNCTION public.radar_import_batch(_mode text, _items jsonb, _reason text) TO service_role;


--
-- Name: FUNCTION radar_item_status_dates(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_item_status_dates() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_item_status_dates() TO service_role;
GRANT ALL ON FUNCTION public.radar_item_status_dates() TO anon;
GRANT ALL ON FUNCTION public.radar_item_status_dates() TO authenticated;


--
-- Name: FUNCTION radar_items_adopt_gate(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_items_adopt_gate() FROM PUBLIC;


--
-- Name: FUNCTION radar_items_bump_revision(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_items_bump_revision() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_items_bump_revision() TO service_role;


--
-- Name: FUNCTION radar_items_exit_plan_on_hold(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_items_exit_plan_on_hold() FROM PUBLIC;


--
-- Name: FUNCTION radar_items_quadrant_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_items_quadrant_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_items_quadrant_guard() TO service_role;


--
-- Name: FUNCTION radar_items_record_event(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_items_record_event() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_items_record_event() TO service_role;


--
-- Name: FUNCTION radar_logo_valid(_logo jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_logo_valid(_logo jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_logo_valid(_logo jsonb) TO service_role;
GRANT ALL ON FUNCTION public.radar_logo_valid(_logo jsonb) TO authenticated;


--
-- Name: FUNCTION radar_metrics(_from date, _to date, _tz text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_metrics(_from date, _to date, _tz text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_metrics(_from date, _to date, _tz text) TO authenticated;
GRANT ALL ON FUNCTION public.radar_metrics(_from date, _to date, _tz text) TO service_role;


--
-- Name: FUNCTION radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text) TO service_role;
GRANT ALL ON FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text) TO authenticated;


--
-- Name: FUNCTION radar_prepublish_check(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_prepublish_check() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_prepublish_check() TO authenticated;
GRANT ALL ON FUNCTION public.radar_prepublish_check() TO service_role;


--
-- Name: FUNCTION radar_publications_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_publications_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_publications_immutable() TO service_role;


--
-- Name: FUNCTION radar_publish(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_publish(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_publish(_id uuid) TO service_role;


--
-- Name: FUNCTION radar_refresh_public(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_refresh_public() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_refresh_public() TO service_role;


--
-- Name: FUNCTION radar_relations_public(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_relations_public() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_relations_public() TO service_role;
GRANT ALL ON FUNCTION public.radar_relations_public() TO anon;
GRANT ALL ON FUNCTION public.radar_relations_public() TO authenticated;


--
-- Name: FUNCTION radar_replace_all(_operation text, _items jsonb, _categories jsonb, _settings jsonb, _idempotency_key text, _simulate_failure boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_replace_all(_operation text, _items jsonb, _categories jsonb, _settings jsonb, _idempotency_key text, _simulate_failure boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_replace_all(_operation text, _items jsonb, _categories jsonb, _settings jsonb, _idempotency_key text, _simulate_failure boolean) TO authenticated;
GRANT ALL ON FUNCTION public.radar_replace_all(_operation text, _items jsonb, _categories jsonb, _settings jsonb, _idempotency_key text, _simulate_failure boolean) TO service_role;


--
-- Name: FUNCTION radar_restore_snapshot(_snapshot_id uuid, _idempotency_key text, _simulate_failure boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_restore_snapshot(_snapshot_id uuid, _idempotency_key text, _simulate_failure boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_restore_snapshot(_snapshot_id uuid, _idempotency_key text, _simulate_failure boolean) TO authenticated;
GRANT ALL ON FUNCTION public.radar_restore_snapshot(_snapshot_id uuid, _idempotency_key text, _simulate_failure boolean) TO service_role;


--
-- Name: FUNCTION radar_scheduled_backup(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_scheduled_backup() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_scheduled_backup() TO service_role;


--
-- Name: FUNCTION radar_set_current_edition(_id uuid, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_set_current_edition(_id uuid, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_set_current_edition(_id uuid, _reason text) TO service_role;


--
-- Name: FUNCTION radar_set_publish_policy(_approved_only boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_set_publish_policy(_approved_only boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_set_publish_policy(_approved_only boolean) TO authenticated;
GRANT ALL ON FUNCTION public.radar_set_publish_policy(_approved_only boolean) TO service_role;


--
-- Name: FUNCTION radar_sso_domain(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_sso_domain() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_sso_domain() TO service_role;


--
-- Name: FUNCTION radar_sync_batch(_items jsonb, _reason text, _ref text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_sync_batch(_items jsonb, _reason text, _ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_sync_batch(_items jsonb, _reason text, _ref text) TO service_role;


--
-- Name: FUNCTION radar_sync_git(_items jsonb, _reason text, _ref text, _remove_missing boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_sync_git(_items jsonb, _reason text, _ref text, _remove_missing boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_sync_git(_items jsonb, _reason text, _ref text, _remove_missing boolean) TO service_role;


--
-- Name: FUNCTION radar_validate_item_fields(_data jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_validate_item_fields(_data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_validate_item_fields(_data jsonb) TO service_role;


--
-- Name: FUNCTION recovery_admin_eligible(_uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.recovery_admin_eligible(_uid uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.recovery_admin_eligible(_uid uuid) TO service_role;


--
-- Name: FUNCTION recovery_attempt_hit(_client text, _scope text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.recovery_attempt_hit(_client text, _scope text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.recovery_attempt_hit(_client text, _scope text) TO service_role;


--
-- Name: FUNCTION release_drift_facts(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.release_drift_facts() FROM PUBLIC;
GRANT ALL ON FUNCTION public.release_drift_facts() TO service_role;


--
-- Name: FUNCTION reply_technology_request(_id uuid, _message text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.reply_technology_request(_id uuid, _message text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reply_technology_request(_id uuid, _message text) TO authenticated;
GRANT ALL ON FUNCTION public.reply_technology_request(_id uuid, _message text) TO service_role;


--
-- Name: FUNCTION request_act(_id uuid, _action text, _reason text, _expected_revision integer, _assignee uuid, _financial boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_act(_id uuid, _action text, _reason text, _expected_revision integer, _assignee uuid, _financial boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_act(_id uuid, _action text, _reason text, _expected_revision integer, _assignee uuid, _financial boolean) TO authenticated;
GRANT ALL ON FUNCTION public.request_act(_id uuid, _action text, _reason text, _expected_revision integer, _assignee uuid, _financial boolean) TO service_role;


--
-- Name: FUNCTION request_assignment_cover(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_assignment_cover() FROM PUBLIC;


--
-- Name: FUNCTION request_comment_access(_request uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_comment_access(_request uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_comment_access(_request uuid) TO authenticated;


--
-- Name: FUNCTION request_comment_add(_request uuid, _parent uuid, _body text, _mentions uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_comment_add(_request uuid, _parent uuid, _body text, _mentions uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_comment_add(_request uuid, _parent uuid, _body text, _mentions uuid[]) TO authenticated;


--
-- Name: FUNCTION request_comment_people(_request uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_comment_people(_request uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_comment_people(_request uuid) TO authenticated;


--
-- Name: FUNCTION request_comment_resolve(_comment uuid, _resolved boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_comment_resolve(_comment uuid, _resolved boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_comment_resolve(_comment uuid, _resolved boolean) TO authenticated;


--
-- Name: FUNCTION request_decide(_id uuid, _action text, _reason text, _expected_revision integer, _changes jsonb, _missing text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_decide(_id uuid, _action text, _reason text, _expected_revision integer, _changes jsonb, _missing text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_decide(_id uuid, _action text, _reason text, _expected_revision integer, _changes jsonb, _missing text[]) TO authenticated;
GRANT ALL ON FUNCTION public.request_decide(_id uuid, _action text, _reason text, _expected_revision integer, _changes jsonb, _missing text[]) TO service_role;


--
-- Name: FUNCTION request_decisions_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_decisions_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_decisions_immutable() TO service_role;


--
-- Name: FUNCTION request_escalate_overdue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_escalate_overdue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_escalate_overdue() TO authenticated;
GRANT ALL ON FUNCTION public.request_escalate_overdue() TO service_role;


--
-- Name: FUNCTION request_notify_mentions(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_notify_mentions() FROM PUBLIC;


--
-- Name: FUNCTION request_owner_eligible(_uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_owner_eligible(_uid uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_owner_eligible(_uid uuid) TO service_role;
GRANT ALL ON FUNCTION public.request_owner_eligible(_uid uuid) TO authenticated;


--
-- Name: FUNCTION request_payload_check(_kind text, _item_id text, _payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_payload_check(_kind text, _item_id text, _payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_payload_check(_kind text, _item_id text, _payload jsonb) TO service_role;


--
-- Name: FUNCTION request_reply_authors(_request_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_reply_authors(_request_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_reply_authors(_request_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.request_reply_authors(_request_id uuid) TO service_role;


--
-- Name: FUNCTION request_review_mark(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_review_mark() FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_review_mark() TO service_role;


--
-- Name: FUNCTION request_review_started(_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_review_started(_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_review_started(_ids uuid[]) TO service_role;
GRANT ALL ON FUNCTION public.request_review_started(_ids uuid[]) TO authenticated;


--
-- Name: FUNCTION request_sla_get(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_sla_get() FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_sla_get() TO service_role;
GRANT ALL ON FUNCTION public.request_sla_get() TO authenticated;


--
-- Name: FUNCTION request_sla_save(_submitted integer, _in_review integer, _committee integer, _due_soon integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_sla_save(_submitted integer, _in_review integer, _committee integer, _due_soon integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_sla_save(_submitted integer, _in_review integer, _committee integer, _due_soon integer) TO service_role;
GRANT ALL ON FUNCTION public.request_sla_save(_submitted integer, _in_review integer, _committee integer, _due_soon integer) TO authenticated;


--
-- Name: FUNCTION request_stage_entered_at(_r public.technology_requests); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_stage_entered_at(_r public.technology_requests) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_stage_entered_at(_r public.technology_requests) TO service_role;


--
-- Name: FUNCTION request_track_announce(_r public.technology_requests, _stage text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_track_announce(_r public.technology_requests, _stage text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_track_announce(_r public.technology_requests, _stage text) TO service_role;


--
-- Name: FUNCTION request_track_notify(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_track_notify() FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_track_notify() TO service_role;


--
-- Name: FUNCTION request_track_stage(_r public.technology_requests); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_track_stage(_r public.technology_requests) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_track_stage(_r public.technology_requests) TO service_role;


--
-- Name: FUNCTION request_update(_id uuid, _payload jsonb, _expected_revision integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_update(_id uuid, _payload jsonb, _expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_update(_id uuid, _payload jsonb, _expected_revision integer) TO service_role;
GRANT ALL ON FUNCTION public.request_update(_id uuid, _payload jsonb, _expected_revision integer) TO authenticated;


--
-- Name: FUNCTION request_update_email_claim(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_update_email_claim(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_update_email_claim(_limit integer) TO service_role;


--
-- Name: FUNCTION request_update_email_enqueue(_r public.technology_requests, _stage_key text, _title text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_update_email_enqueue(_r public.technology_requests, _stage_key text, _title text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_update_email_enqueue(_r public.technology_requests, _stage_key text, _title text) TO service_role;


--
-- Name: FUNCTION request_withdraw(_id uuid, _reason text, _expected_revision integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_withdraw(_id uuid, _reason text, _expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_withdraw(_id uuid, _reason text, _expected_revision integer) TO service_role;
GRANT ALL ON FUNCTION public.request_withdraw(_id uuid, _reason text, _expected_revision integer) TO authenticated;


--
-- Name: FUNCTION retention_prune(_dry_run boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.retention_prune(_dry_run boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.retention_prune(_dry_run boolean) TO service_role;


--
-- Name: FUNCTION review_complete(_item text, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_complete(_item text, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_complete(_item text, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.review_complete(_item text, _note text) TO service_role;


--
-- Name: FUNCTION review_cover_for(_uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_cover_for(_uid uuid) FROM PUBLIC;


--
-- Name: FUNCTION review_cover_set(_backup uuid, _starts date, _ends date, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_cover_set(_backup uuid, _starts date, _ends date, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_cover_set(_backup uuid, _starts date, _ends date, _note text) TO authenticated;


--
-- Name: FUNCTION review_cycle_set(_ring text, _criticality text, _days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer) TO authenticated;
GRANT ALL ON FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer) TO service_role;


--
-- Name: FUNCTION review_date_from_assessment(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_date_from_assessment() FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_date_from_assessment() TO service_role;


--
-- Name: FUNCTION review_date_from_item(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_date_from_item() FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_date_from_item() TO service_role;


--
-- Name: FUNCTION review_date_from_stewardship(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_date_from_stewardship() FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_date_from_stewardship() TO service_role;


--
-- Name: FUNCTION review_events_append_only(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_events_append_only() FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_events_append_only() TO service_role;


--
-- Name: FUNCTION review_extend(_item text, _new date, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_extend(_item text, _new date, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_extend(_item text, _new date, _reason text) TO authenticated;
GRANT ALL ON FUNCTION public.review_extend(_item text, _new date, _reason text) TO service_role;


--
-- Name: FUNCTION review_notify_overdue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_notify_overdue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_notify_overdue() TO authenticated;
GRANT ALL ON FUNCTION public.review_notify_overdue() TO service_role;


--
-- Name: FUNCTION review_technology_request(_id uuid, _decision text, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_technology_request(_id uuid, _decision text, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_technology_request(_id uuid, _decision text, _note text) TO service_role;


--
-- Name: FUNCTION revoke_user_sessions(_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.revoke_user_sessions(_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.revoke_user_sessions(_user_id uuid) TO service_role;


--
-- Name: FUNCTION ring_rank(_ring text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ring_rank(_ring text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ring_rank(_ring text) TO authenticated;
GRANT ALL ON FUNCTION public.ring_rank(_ring text) TO service_role;


--
-- Name: FUNCTION sanitize_radar_item(_data jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sanitize_radar_item(_data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sanitize_radar_item(_data jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.sanitize_radar_item(_data jsonb) TO service_role;


--
-- Name: FUNCTION saved_views_audit(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.saved_views_audit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.saved_views_audit() TO service_role;


--
-- Name: FUNCTION saved_views_touch(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.saved_views_touch() FROM PUBLIC;
GRANT ALL ON FUNCTION public.saved_views_touch() TO service_role;


--
-- Name: FUNCTION search_query_normalize(_q text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.search_query_normalize(_q text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.search_query_normalize(_q text) TO service_role;


--
-- Name: FUNCTION search_query_storable(_q text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.search_query_storable(_q text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.search_query_storable(_q text) TO service_role;


--
-- Name: FUNCTION security_access(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_access() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_access() TO service_role;
GRANT ALL ON FUNCTION public.security_access() TO authenticated;


--
-- Name: FUNCTION security_compliance_overview(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_compliance_overview() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_compliance_overview() TO authenticated;
GRANT ALL ON FUNCTION public.security_compliance_overview() TO service_role;


--
-- Name: FUNCTION security_event_record(_category text, _severity text, _action text, _resource text, _request_id text, _user uuid, _ip_hash text, _trust text, _details text, _source text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_event_record(_category text, _severity text, _action text, _resource text, _request_id text, _user uuid, _ip_hash text, _trust text, _details text, _source text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_event_record(_category text, _severity text, _action text, _resource text, _request_id text, _user uuid, _ip_hash text, _trust text, _details text, _source text) TO service_role;


--
-- Name: FUNCTION security_event_source(_from timestamp with time zone, _to timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_event_source(_from timestamp with time zone, _to timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_event_source(_from timestamp with time zone, _to timestamp with time zone) TO service_role;


--
-- Name: FUNCTION security_events_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_events_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_events_immutable() TO service_role;


--
-- Name: FUNCTION security_events_prune(_dry_run boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_events_prune(_dry_run boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_events_prune(_dry_run boolean) TO service_role;


--
-- Name: FUNCTION security_events_search(_from timestamp with time zone, _to timestamp with time zone, _categories text[], _severities text[], _user uuid, _resource text, _q text, _event_id text, _limit integer, _offset integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_events_search(_from timestamp with time zone, _to timestamp with time zone, _categories text[], _severities text[], _user uuid, _resource text, _q text, _event_id text, _limit integer, _offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_events_search(_from timestamp with time zone, _to timestamp with time zone, _categories text[], _severities text[], _user uuid, _resource text, _q text, _event_id text, _limit integer, _offset integer) TO service_role;
GRANT ALL ON FUNCTION public.security_events_search(_from timestamp with time zone, _to timestamp with time zone, _categories text[], _severities text[], _user uuid, _resource text, _q text, _event_id text, _limit integer, _offset integer) TO authenticated;


--
-- Name: FUNCTION security_is_viewer(_uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_is_viewer(_uid uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_is_viewer(_uid uuid) TO service_role;


--
-- Name: FUNCTION security_mask_email(_email text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_mask_email(_email text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_mask_email(_email text) TO service_role;


--
-- Name: FUNCTION security_require(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_require() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_require() TO service_role;


--
-- Name: FUNCTION security_setting_keys(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_setting_keys() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_setting_keys() TO service_role;
GRANT ALL ON FUNCTION public.security_setting_keys() TO authenticated;


--
-- Name: FUNCTION security_settings_actor(_reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_actor(_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_actor(_reason text) TO service_role;


--
-- Name: FUNCTION security_settings_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_guard() TO service_role;


--
-- Name: FUNCTION security_settings_pending(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_pending() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_pending() TO service_role;
GRANT ALL ON FUNCTION public.security_settings_pending() TO authenticated;


--
-- Name: FUNCTION security_settings_projection(_v jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_projection(_v jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_projection(_v jsonb) TO service_role;
GRANT ALL ON FUNCTION public.security_settings_projection(_v jsonb) TO authenticated;


--
-- Name: FUNCTION security_settings_request(_changes jsonb, _reason text, _expected timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_request(_changes jsonb, _reason text, _expected timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_request(_changes jsonb, _reason text, _expected timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.security_settings_request(_changes jsonb, _reason text, _expected timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION security_settings_restore_preserve(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_restore_preserve() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_restore_preserve() TO service_role;


--
-- Name: FUNCTION security_settings_review(_id uuid, _approve boolean, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_review(_id uuid, _approve boolean, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_review(_id uuid, _approve boolean, _reason text) TO service_role;
GRANT ALL ON FUNCTION public.security_settings_review(_id uuid, _approve boolean, _reason text) TO authenticated;


--
-- Name: FUNCTION security_settings_update(_changes jsonb, _reason text, _expected timestamp with time zone, _review uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_update(_changes jsonb, _reason text, _expected timestamp with time zone, _review uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_update(_changes jsonb, _reason text, _expected timestamp with time zone, _review uuid) TO service_role;
GRANT ALL ON FUNCTION public.security_settings_update(_changes jsonb, _reason text, _expected timestamp with time zone, _review uuid) TO authenticated;


--
-- Name: FUNCTION security_settings_validate(_changes jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_validate(_changes jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_validate(_changes jsonb) TO service_role;


--
-- Name: FUNCTION security_settings_weakens(_old jsonb, _new jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_settings_weakens(_old jsonb, _new jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_settings_weakens(_old jsonb, _new jsonb) TO service_role;


--
-- Name: FUNCTION security_signup_rank(_v jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_signup_rank(_v jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_signup_rank(_v jsonb) TO service_role;


--
-- Name: FUNCTION security_summary(_from timestamp with time zone, _to timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_summary(_from timestamp with time zone, _to timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_summary(_from timestamp with time zone, _to timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.security_summary(_from timestamp with time zone, _to timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION security_viewer_set(_user uuid, _grant boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_viewer_set(_user uuid, _grant boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_viewer_set(_user uuid, _grant boolean) TO service_role;
GRANT ALL ON FUNCTION public.security_viewer_set(_user uuid, _grant boolean) TO authenticated;


--
-- Name: FUNCTION security_viewers_list(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_viewers_list() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_viewers_list() TO service_role;
GRANT ALL ON FUNCTION public.security_viewers_list() TO authenticated;


--
-- Name: FUNCTION session_policy_ok(_user_id uuid, _role public.app_role); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.session_policy_ok(_user_id uuid, _role public.app_role) FROM PUBLIC;
GRANT ALL ON FUNCTION public.session_policy_ok(_user_id uuid, _role public.app_role) TO authenticated;
GRANT ALL ON FUNCTION public.session_policy_ok(_user_id uuid, _role public.app_role) TO service_role;


--
-- Name: FUNCTION set_user_role(_target uuid, _role public.app_role); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_user_role(_target uuid, _role public.app_role) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_user_role(_target uuid, _role public.app_role) TO authenticated;
GRANT ALL ON FUNCTION public.set_user_role(_target uuid, _role public.app_role) TO service_role;


--
-- Name: FUNCTION signup_email_allowed(_email text, _confirmed boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.signup_email_allowed(_email text, _confirmed boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.signup_email_allowed(_email text, _confirmed boolean) TO service_role;


--
-- Name: FUNCTION stewardship_upsert(_item text, _p jsonb, _expected_revision integer, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.stewardship_upsert(_item text, _p jsonb, _expected_revision integer, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.stewardship_upsert(_item text, _p jsonb, _expected_revision integer, _reason text) TO authenticated;
GRANT ALL ON FUNCTION public.stewardship_upsert(_item text, _p jsonb, _expected_revision integer, _reason text) TO service_role;


--
-- Name: FUNCTION submit_technology_request(_kind text, _item_id text, _payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.submit_technology_request(_kind text, _item_id text, _payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.submit_technology_request(_kind text, _item_id text, _payload jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.submit_technology_request(_kind text, _item_id text, _payload jsonb) TO service_role;


--
-- Name: FUNCTION sync_radar_item_public(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sync_radar_item_public() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_radar_item_public() TO service_role;


--
-- Name: FUNCTION team_owners_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.team_owners_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_owners_admin() TO service_role;
GRANT ALL ON FUNCTION public.team_owners_admin() TO authenticated;


--
-- Name: FUNCTION team_upsert(_id uuid, _name text, _owner uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.team_upsert(_id uuid, _name text, _owner uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_upsert(_id uuid, _name text, _owner uuid) TO service_role;
GRANT ALL ON FUNCTION public.team_upsert(_id uuid, _name text, _owner uuid) TO authenticated;


--
-- Name: FUNCTION team_usage_hold_notify(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.team_usage_hold_notify() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_usage_hold_notify() TO service_role;


--
-- Name: FUNCTION team_usage_set(_team uuid, _item text, _status text, _since date, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.team_usage_set(_team uuid, _item text, _status text, _since date, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_usage_set(_team uuid, _item text, _status text, _since date, _note text) TO service_role;
GRANT ALL ON FUNCTION public.team_usage_set(_team uuid, _item text, _status text, _since date, _note text) TO authenticated;


--
-- Name: FUNCTION team_usage_suggestions(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.team_usage_suggestions() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_usage_suggestions() TO service_role;
GRANT ALL ON FUNCTION public.team_usage_suggestions() TO authenticated;


--
-- Name: FUNCTION team_webhook_enqueue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.team_webhook_enqueue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_webhook_enqueue() TO service_role;


--
-- Name: FUNCTION tech_feedback_report(_days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tech_feedback_report(_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.tech_feedback_report(_days integer) TO service_role;
GRANT ALL ON FUNCTION public.tech_feedback_report(_days integer) TO authenticated;


--
-- Name: FUNCTION tech_feedback_submit(_item text, _helpful boolean, _reasons text[], _comment text, _browser text, _user uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tech_feedback_submit(_item text, _helpful boolean, _reasons text[], _comment text, _browser text, _user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.tech_feedback_submit(_item text, _helpful boolean, _reasons text[], _comment text, _browser text, _user uuid) TO service_role;


--
-- Name: FUNCTION tech_feedback_summary_plan(_from timestamp with time zone, _to timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tech_feedback_summary_plan(_from timestamp with time zone, _to timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.tech_feedback_summary_plan(_from timestamp with time zone, _to timestamp with time zone) TO service_role;


--
-- Name: FUNCTION tech_feedback_summary_preview(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tech_feedback_summary_preview() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tech_feedback_summary_preview() TO service_role;
GRANT ALL ON FUNCTION public.tech_feedback_summary_preview() TO authenticated;


--
-- Name: FUNCTION tech_feedback_summary_run(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tech_feedback_summary_run() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tech_feedback_summary_run() TO service_role;


--
-- Name: FUNCTION technology_access_state_on_item(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_access_state_on_item() FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_access_state_on_item() TO service_role;


--
-- Name: FUNCTION technology_baseline_date(_item text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_baseline_date(_item text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_baseline_date(_item text) TO service_role;


--
-- Name: FUNCTION technology_cybersecurity_set(_user uuid, _grant boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_cybersecurity_set(_user uuid, _grant boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_cybersecurity_set(_user uuid, _grant boolean) TO service_role;
GRANT ALL ON FUNCTION public.technology_cybersecurity_set(_user uuid, _grant boolean) TO authenticated;


--
-- Name: FUNCTION technology_cycle_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_cycle_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_cycle_guard() TO service_role;


--
-- Name: FUNCTION technology_explicit_quadrant(_uid uuid, _quadrant text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_explicit_quadrant(_uid uuid, _quadrant text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_explicit_quadrant(_uid uuid, _quadrant text) TO service_role;


--
-- Name: FUNCTION technology_item_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_item_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_item_guard() TO service_role;


--
-- Name: FUNCTION technology_metadata_allowed(_uid uuid, _id text, _quadrant text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_metadata_allowed(_uid uuid, _id text, _quadrant text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_metadata_allowed(_uid uuid, _id text, _quadrant text) TO service_role;


--
-- Name: FUNCTION technology_mutate_base(_op text, _item jsonb, _expected_revision integer, _reason text, _source text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_mutate_base(_op text, _item jsonb, _expected_revision integer, _reason text, _source text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_mutate_base(_op text, _item jsonb, _expected_revision integer, _reason text, _source text) TO service_role;


--
-- Name: FUNCTION technology_owner_set(_item text, _owner uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_owner_set(_item text, _owner uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_owner_set(_item text, _owner uuid) TO service_role;
GRANT ALL ON FUNCTION public.technology_owner_set(_item text, _owner uuid) TO authenticated;


--
-- Name: FUNCTION technology_patch(_item text, _patch jsonb, _revision integer, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_patch(_item text, _patch jsonb, _revision integer, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_patch(_item text, _patch jsonb, _revision integer, _reason text) TO service_role;
GRANT ALL ON FUNCTION public.technology_patch(_item text, _patch jsonb, _revision integer, _reason text) TO authenticated;


--
-- Name: FUNCTION technology_policy_status(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_policy_status() FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_policy_status() TO service_role;
GRANT ALL ON FUNCTION public.technology_policy_status() TO authenticated;


--
-- Name: FUNCTION technology_request_apply(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_request_apply(_id uuid) FROM PUBLIC;


--
-- Name: FUNCTION technology_requests_defaults(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_requests_defaults() FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_requests_defaults() TO service_role;


--
-- Name: FUNCTION technology_requests_move_reason(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_requests_move_reason() FROM PUBLIC;


--
-- Name: FUNCTION technology_requests_notify_cyber(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_requests_notify_cyber() FROM PUBLIC;


--
-- Name: FUNCTION technology_requests_sla_freeze(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_requests_sla_freeze() FROM PUBLIC;


--
-- Name: FUNCTION technology_review_baseline(_item text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_review_baseline(_item text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_review_baseline(_item text) TO service_role;


--
-- Name: FUNCTION technology_review_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_review_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_review_guard() TO service_role;


--
-- Name: FUNCTION technology_security_allowed(_uid uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_security_allowed(_uid uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_security_allowed(_uid uuid) TO service_role;


--
-- Name: FUNCTION technology_validate_review(_item text, _date date, _completed date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_validate_review(_item text, _date date, _completed date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_validate_review(_item text, _date date, _completed date) TO service_role;


--
-- Name: TABLE ticket_queue; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ticket_queue TO authenticated;
GRANT ALL ON TABLE public.ticket_queue TO service_role;


--
-- Name: FUNCTION ticket_claim_batch(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_claim_batch(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_claim_batch(_limit integer) TO service_role;


--
-- Name: FUNCTION ticket_connector_save(_p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_connector_save(_p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_connector_save(_p jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.ticket_connector_save(_p jsonb) TO service_role;


--
-- Name: FUNCTION ticket_connector_test_result(_actor uuid, _ok boolean, _error text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_connector_test_result(_actor uuid, _ok boolean, _error text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_connector_test_result(_actor uuid, _ok boolean, _error text) TO service_role;


--
-- Name: FUNCTION ticket_discard(_id bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_discard(_id bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_discard(_id bigint) TO authenticated;
GRANT ALL ON FUNCTION public.ticket_discard(_id bigint) TO service_role;


--
-- Name: FUNCTION ticket_on_gov_decision(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_on_gov_decision() FROM PUBLIC;


--
-- Name: FUNCTION ticket_on_ring_hold(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_on_ring_hold() FROM PUBLIC;


--
-- Name: FUNCTION ticket_record_result(_id bigint, _ok boolean, _error text, _key text, _url text, _status text, _retry_seconds integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_record_result(_id bigint, _ok boolean, _error text, _key text, _url text, _status text, _retry_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_record_result(_id bigint, _ok boolean, _error text, _key text, _url text, _status text, _retry_seconds integer) TO service_role;


--
-- Name: FUNCTION ticket_retry(_id bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_retry(_id bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_retry(_id bigint) TO authenticated;
GRANT ALL ON FUNCTION public.ticket_retry(_id bigint) TO service_role;


--
-- Name: FUNCTION ticket_set_status(_id bigint, _status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_set_status(_id bigint, _status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_set_status(_id bigint, _status text) TO service_role;


--
-- Name: FUNCTION ticket_status_due(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_status_due(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_status_due(_limit integer) TO service_role;


--
-- Name: FUNCTION ticket_wants(_event text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_wants(_event text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_wants(_event text) TO service_role;


--
-- Name: FUNCTION unmet_search_dismiss(_query text, _reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.unmet_search_dismiss(_query text, _reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unmet_search_dismiss(_query text, _reason text) TO service_role;
GRANT ALL ON FUNCTION public.unmet_search_dismiss(_query text, _reason text) TO authenticated;


--
-- Name: FUNCTION unmet_search_restore(_query text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.unmet_search_restore(_query text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unmet_search_restore(_query text) TO service_role;
GRANT ALL ON FUNCTION public.unmet_search_restore(_query text) TO authenticated;


--
-- Name: FUNCTION unmet_searches_report(_days integer, _show_all boolean, _include_dismissed boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.unmet_searches_report(_days integer, _show_all boolean, _include_dismissed boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.unmet_searches_report(_days integer, _show_all boolean, _include_dismissed boolean) TO service_role;
GRANT ALL ON FUNCTION public.unmet_searches_report(_days integer, _show_all boolean, _include_dismissed boolean) TO authenticated;


--
-- Name: FUNCTION usage_alias_remove(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_alias_remove(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_alias_remove(_id uuid) TO authenticated;


--
-- Name: FUNCTION usage_alias_save(_item_id text, _ecosystem text, _alias text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_alias_save(_item_id text, _ecosystem text, _alias text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_alias_save(_item_id text, _ecosystem text, _alias text) TO authenticated;


--
-- Name: FUNCTION usage_lease_check(_org_id uuid, _lease uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_lease_check(_org_id uuid, _lease uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_lease_check(_org_id uuid, _lease uuid) TO service_role;


--
-- Name: FUNCTION usage_norm(_s text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_norm(_s text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_norm(_s text) TO service_role;


--
-- Name: FUNCTION usage_org_remove(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_org_remove(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_org_remove(_id uuid) TO authenticated;


--
-- Name: FUNCTION usage_org_save(_org text, _token_secret text, _enabled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_org_save(_org text, _token_secret text, _enabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_org_save(_org text, _token_secret text, _enabled boolean) TO authenticated;


--
-- Name: FUNCTION usage_report(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_report() FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_report() TO authenticated;


--
-- Name: FUNCTION usage_require(_admin boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_require(_admin boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_require(_admin boolean) TO service_role;


--
-- Name: FUNCTION usage_scan_claim(_lease_seconds integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_scan_claim(_lease_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_scan_claim(_lease_seconds integer) TO service_role;


--
-- Name: FUNCTION usage_scan_finish(_org_id uuid, _lease uuid, _status text, _error text, _seen text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_scan_finish(_org_id uuid, _lease uuid, _status text, _error text, _seen text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_scan_finish(_org_id uuid, _lease uuid, _status text, _error text, _seen text[]) TO service_role;


--
-- Name: FUNCTION usage_scan_request(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_scan_request(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_scan_request(_id uuid) TO authenticated;


--
-- Name: FUNCTION usage_scan_store_repo(_org_id uuid, _lease uuid, _repo jsonb, _findings jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usage_scan_store_repo(_org_id uuid, _lease uuid, _repo jsonb, _findings jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usage_scan_store_repo(_org_id uuid, _lease uuid, _repo jsonb, _findings jsonb) TO service_role;


--
-- Name: FUNCTION webhook_assessment_enqueue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_assessment_enqueue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_assessment_enqueue() TO service_role;


--
-- Name: TABLE team_webhook_queue; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.team_webhook_queue TO service_role;


--
-- Name: FUNCTION webhook_claim_batch(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_claim_batch(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_claim_batch(_limit integer) TO service_role;


--
-- Name: FUNCTION webhook_evaluation_enqueue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_evaluation_enqueue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_evaluation_enqueue() TO service_role;


--
-- Name: FUNCTION webhook_request_enqueue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_request_enqueue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_request_enqueue() TO service_role;


--
-- Name: FUNCTION webhook_retry_dead(_queue_id bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_retry_dead(_queue_id bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_retry_dead(_queue_id bigint) TO authenticated;
GRANT ALL ON FUNCTION public.webhook_retry_dead(_queue_id bigint) TO service_role;


--
-- Name: FUNCTION webhook_wants(_event text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_wants(_event text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_wants(_event text) TO service_role;


--
-- Name: FUNCTION weekly_preference_feature_gate(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.weekly_preference_feature_gate() FROM PUBLIC;
GRANT ALL ON FUNCTION public.weekly_preference_feature_gate() TO service_role;


--
-- Name: TABLE admin_account_action_requests; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.admin_account_action_requests TO authenticated;
GRANT ALL ON TABLE public.admin_account_action_requests TO service_role;


--
-- Name: TABLE admin_activity; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.admin_activity TO authenticated;
GRANT ALL ON TABLE public.admin_activity TO service_role;


--
-- Name: TABLE admin_bootstrap; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.admin_bootstrap TO service_role;


--
-- Name: TABLE admin_change_reviews; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.admin_change_reviews TO authenticated;
GRANT ALL ON TABLE public.admin_change_reviews TO service_role;


--
-- Name: TABLE admin_identity_executions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.admin_identity_executions TO service_role;


--
-- Name: TABLE admin_identity_reconciliations; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.admin_identity_reconciliations TO service_role;


--
-- Name: TABLE admin_identity_rollout; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.admin_identity_rollout TO service_role;


--
-- Name: TABLE adopt_clearances; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.adopt_clearances TO authenticated;
GRANT ALL ON TABLE public.adopt_clearances TO service_role;


--
-- Name: TABLE adopt_security_reviews; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.adopt_security_reviews TO authenticated;


--
-- Name: TABLE ai_account_blocks; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ai_account_blocks TO authenticated;
GRANT ALL ON TABLE public.ai_account_blocks TO service_role;


--
-- Name: TABLE ai_block_history; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ai_block_history TO authenticated;
GRANT ALL ON TABLE public.ai_block_history TO service_role;


--
-- Name: TABLE ai_dashboard_panel_pins; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ai_dashboard_panel_pins TO authenticated;
GRANT ALL ON TABLE public.ai_dashboard_panel_pins TO service_role;


--
-- Name: TABLE ai_dashboard_panels; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ai_dashboard_panels TO authenticated;
GRANT ALL ON TABLE public.ai_dashboard_panels TO service_role;


--
-- Name: TABLE ai_provider_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_provider_settings TO service_role;


--
-- Name: TABLE ai_security_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ai_security_events TO authenticated;
GRANT ALL ON TABLE public.ai_security_events TO service_role;


--
-- Name: TABLE ai_suggestion_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_suggestion_requests TO service_role;


--
-- Name: TABLE ai_suggestions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ai_suggestions TO authenticated;
GRANT ALL ON TABLE public.ai_suggestions TO service_role;


--
-- Name: TABLE ai_trends_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_trends_requests TO service_role;


--
-- Name: TABLE ai_trends_state; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_trends_state TO service_role;


--
-- Name: TABLE ai_usage; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ai_usage TO authenticated;
GRANT ALL ON TABLE public.ai_usage TO service_role;


--
-- Name: TABLE ai_user_limits; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ai_user_limits TO service_role;


--
-- Name: TABLE api_keys; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_keys TO service_role;


--
-- Name: TABLE api_rate_limits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.api_rate_limits TO service_role;


--
-- Name: TABLE architecture_snapshots; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.architecture_snapshots TO authenticated;
GRANT ALL ON TABLE public.architecture_snapshots TO service_role;


--
-- Name: TABLE assessment_criteria; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.assessment_criteria TO authenticated;
GRANT ALL ON TABLE public.assessment_criteria TO service_role;


--
-- Name: TABLE assistant_logs; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.assistant_logs TO authenticated;
GRANT ALL ON TABLE public.assistant_logs TO service_role;


--
-- Name: TABLE demo_snapshots; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.demo_snapshots TO authenticated;
GRANT ALL ON TABLE public.demo_snapshots TO service_role;


--
-- Name: TABLE dependency_advisories; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.dependency_advisories TO service_role;


--
-- Name: TABLE dependency_ingest_nonces; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.dependency_ingest_nonces TO service_role;


--
-- Name: TABLE dependency_monitor_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.dependency_monitor_settings TO service_role;


--
-- Name: TABLE dependency_scan_reports; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.dependency_scan_reports TO service_role;


--
-- Name: SEQUENCE dependency_scan_reports_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.dependency_scan_reports_id_seq TO anon;
GRANT ALL ON SEQUENCE public.dependency_scan_reports_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.dependency_scan_reports_id_seq TO service_role;


--
-- Name: TABLE digest_email_sends; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.digest_email_sends TO service_role;


--
-- Name: TABLE editor_quadrants; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.editor_quadrants TO authenticated;
GRANT ALL ON TABLE public.editor_quadrants TO service_role;


--
-- Name: TABLE email_topics; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.email_topics TO authenticated;


--
-- Name: TABLE evaluation_reminder_email_sends; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.evaluation_reminder_email_sends TO service_role;


--
-- Name: TABLE evaluation_reminder_runs; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.evaluation_reminder_runs TO authenticated;
GRANT ALL ON TABLE public.evaluation_reminder_runs TO service_role;


--
-- Name: TABLE evaluation_reminder_settings; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.evaluation_reminder_settings TO authenticated;
GRANT ALL ON TABLE public.evaluation_reminder_settings TO service_role;


--
-- Name: TABLE exit_plan_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.exit_plan_events TO authenticated;
GRANT ALL ON TABLE public.exit_plan_events TO service_role;


--
-- Name: TABLE exit_plan_reminder_runs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.exit_plan_reminder_runs TO service_role;


--
-- Name: TABLE exit_plan_steps; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.exit_plan_steps TO authenticated;
GRANT ALL ON TABLE public.exit_plan_steps TO service_role;


--
-- Name: TABLE external_references; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.external_references TO authenticated;
GRANT ALL ON TABLE public.external_references TO service_role;


--
-- Name: TABLE feature_flag_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.feature_flag_events TO authenticated;
GRANT ALL ON TABLE public.feature_flag_events TO service_role;


--
-- Name: SEQUENCE feature_flag_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.feature_flag_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.feature_flag_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.feature_flag_events_id_seq TO service_role;


--
-- Name: TABLE feature_flags; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.feature_flags TO service_role;


--
-- Name: COLUMN feature_flags.key; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(key) ON TABLE public.feature_flags TO anon;
GRANT SELECT(key) ON TABLE public.feature_flags TO authenticated;


--
-- Name: COLUMN feature_flags.enabled; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(enabled) ON TABLE public.feature_flags TO anon;
GRANT SELECT(enabled) ON TABLE public.feature_flags TO authenticated;


--
-- Name: COLUMN feature_flags.audience; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(audience) ON TABLE public.feature_flags TO anon;
GRANT SELECT(audience) ON TABLE public.feature_flags TO authenticated;


--
-- Name: TABLE feature_flags_public; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.feature_flags_public TO anon;
GRANT SELECT ON TABLE public.feature_flags_public TO authenticated;
GRANT ALL ON TABLE public.feature_flags_public TO service_role;


--
-- Name: TABLE feature_registry; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.feature_registry TO authenticated;
GRANT ALL ON TABLE public.feature_registry TO service_role;


--
-- Name: TABLE feature_registry_defaults; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.feature_registry_defaults TO service_role;


--
-- Name: TABLE gov_actions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_actions TO authenticated;
GRANT ALL ON TABLE public.gov_actions TO service_role;


--
-- Name: TABLE gov_attendance; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_attendance TO authenticated;
GRANT ALL ON TABLE public.gov_attendance TO service_role;


--
-- Name: TABLE gov_circulations; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_circulations TO authenticated;
GRANT ALL ON TABLE public.gov_circulations TO service_role;


--
-- Name: TABLE gov_decisions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_decisions TO authenticated;
GRANT ALL ON TABLE public.gov_decisions TO service_role;


--
-- Name: TABLE gov_exceptions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_exceptions TO authenticated;
GRANT ALL ON TABLE public.gov_exceptions TO service_role;


--
-- Name: TABLE gov_meetings; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_meetings TO authenticated;
GRANT ALL ON TABLE public.gov_meetings TO service_role;


--
-- Name: TABLE gov_minutes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_minutes TO authenticated;
GRANT ALL ON TABLE public.gov_minutes TO service_role;


--
-- Name: TABLE gov_recusals; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_recusals TO authenticated;
GRANT ALL ON TABLE public.gov_recusals TO service_role;


--
-- Name: TABLE gov_settings; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_settings TO authenticated;
GRANT ALL ON TABLE public.gov_settings TO service_role;


--
-- Name: TABLE gov_targets; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_targets TO authenticated;
GRANT ALL ON TABLE public.gov_targets TO service_role;


--
-- Name: TABLE gov_votes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.gov_votes TO authenticated;
GRANT ALL ON TABLE public.gov_votes TO service_role;


--
-- Name: TABLE governance_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.governance_policy TO authenticated;
GRANT ALL ON TABLE public.governance_policy TO service_role;


--
-- Name: TABLE integration_connectors; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,UPDATE ON TABLE public.integration_connectors TO authenticated;
GRANT ALL ON TABLE public.integration_connectors TO service_role;


--
-- Name: TABLE item_comments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.item_comments TO authenticated;
GRANT ALL ON TABLE public.item_comments TO service_role;


--
-- Name: TABLE lifecycle_licence_notice_queue; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.lifecycle_licence_notice_queue TO service_role;


--
-- Name: TABLE lifecycle_state; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.lifecycle_state TO service_role;


--
-- Name: SEQUENCE notification_outbox_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.notification_outbox_id_seq TO anon;
GRANT ALL ON SEQUENCE public.notification_outbox_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.notification_outbox_id_seq TO service_role;


--
-- Name: TABLE notification_preferences; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.notification_preferences TO authenticated;
GRANT ALL ON TABLE public.notification_preferences TO service_role;


--
-- Name: TABLE notifications; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;


--
-- Name: SEQUENCE notifications_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.notifications_id_seq TO anon;
GRANT ALL ON SEQUENCE public.notifications_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.notifications_id_seq TO service_role;


--
-- Name: TABLE ops_error_daily; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ops_error_daily TO service_role;


--
-- Name: TABLE ops_error_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ops_error_groups TO service_role;


--
-- Name: TABLE ops_health_checks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ops_health_checks TO service_role;


--
-- Name: SEQUENCE ops_health_checks_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.ops_health_checks_id_seq TO anon;
GRANT ALL ON SEQUENCE public.ops_health_checks_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.ops_health_checks_id_seq TO service_role;


--
-- Name: TABLE ops_incidents; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ops_incidents TO service_role;


--
-- Name: TABLE ops_service_state; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ops_service_state TO service_role;


--
-- Name: TABLE ops_services; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ops_services TO service_role;


--
-- Name: TABLE perm_audit; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_audit TO authenticated;
GRANT ALL ON TABLE public.perm_audit TO service_role;


--
-- Name: SEQUENCE perm_audit_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.perm_audit_id_seq TO service_role;


--
-- Name: TABLE perm_group_members; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_group_members TO authenticated;
GRANT ALL ON TABLE public.perm_group_members TO service_role;


--
-- Name: TABLE perm_group_quadrants; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_group_quadrants TO authenticated;
GRANT ALL ON TABLE public.perm_group_quadrants TO service_role;


--
-- Name: TABLE perm_group_technologies; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_group_technologies TO authenticated;
GRANT ALL ON TABLE public.perm_group_technologies TO service_role;


--
-- Name: TABLE perm_groups; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_groups TO authenticated;
GRANT ALL ON TABLE public.perm_groups TO service_role;


--
-- Name: TABLE perm_service_grants; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_service_grants TO authenticated;
GRANT ALL ON TABLE public.perm_service_grants TO service_role;


--
-- Name: TABLE perm_services; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_services TO authenticated;
GRANT ALL ON TABLE public.perm_services TO service_role;


--
-- Name: TABLE perm_user_quadrants; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_user_quadrants TO authenticated;
GRANT ALL ON TABLE public.perm_user_quadrants TO service_role;


--
-- Name: TABLE perm_user_technologies; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.perm_user_technologies TO authenticated;
GRANT ALL ON TABLE public.perm_user_technologies TO service_role;


--
-- Name: TABLE public_holidays; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.public_holidays TO service_role;


--
-- Name: TABLE quarterly_report_schedule; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.quarterly_report_schedule TO service_role;


--
-- Name: TABLE radar_analytics_salt; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_analytics_salt TO service_role;


--
-- Name: TABLE radar_change_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_change_events TO authenticated;
GRANT ALL ON TABLE public.radar_change_events TO service_role;


--
-- Name: SEQUENCE radar_change_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.radar_change_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.radar_change_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.radar_change_events_id_seq TO service_role;


--
-- Name: TABLE radar_config; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.radar_config TO authenticated;
GRANT ALL ON TABLE public.radar_config TO service_role;


--
-- Name: TABLE radar_current_publication; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_current_publication TO anon;
GRANT SELECT ON TABLE public.radar_current_publication TO authenticated;
GRANT ALL ON TABLE public.radar_current_publication TO service_role;


--
-- Name: TABLE radar_event_daily; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_event_daily TO authenticated;
GRANT ALL ON TABLE public.radar_event_daily TO service_role;


--
-- Name: TABLE radar_event_hourly; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_event_hourly TO service_role;


--
-- Name: TABLE radar_event_limits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_event_limits TO service_role;


--
-- Name: TABLE radar_event_visitors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_event_visitors TO service_role;


--
-- Name: TABLE radar_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_events TO authenticated;
GRANT ALL ON TABLE public.radar_events TO service_role;


--
-- Name: TABLE radar_item_daily; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_item_daily TO service_role;


--
-- Name: TABLE radar_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_items TO authenticated;
GRANT ALL ON TABLE public.radar_items TO service_role;


--
-- Name: TABLE radar_items_public; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_items_public TO anon;
GRANT SELECT ON TABLE public.radar_items_public TO authenticated;
GRANT ALL ON TABLE public.radar_items_public TO service_role;


--
-- Name: TABLE radar_publication_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_publication_items TO anon;
GRANT SELECT ON TABLE public.radar_publication_items TO authenticated;
GRANT ALL ON TABLE public.radar_publication_items TO service_role;


--
-- Name: TABLE radar_publications; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_publications TO anon;
GRANT SELECT ON TABLE public.radar_publications TO authenticated;
GRANT ALL ON TABLE public.radar_publications TO service_role;


--
-- Name: TABLE radar_publish_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_publish_policy TO anon;
GRANT SELECT ON TABLE public.radar_publish_policy TO authenticated;
GRANT ALL ON TABLE public.radar_publish_policy TO service_role;


--
-- Name: TABLE radar_replace_ops; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_replace_ops TO service_role;


--
-- Name: TABLE radar_search_miss_dismissals; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_search_miss_dismissals TO service_role;


--
-- Name: TABLE radar_search_misses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_search_misses TO service_role;


--
-- Name: TABLE radar_snapshots; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.radar_snapshots TO authenticated;
GRANT ALL ON TABLE public.radar_snapshots TO service_role;


--
-- Name: TABLE request_assignments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.request_assignments TO authenticated;
GRANT ALL ON TABLE public.request_assignments TO service_role;


--
-- Name: TABLE request_comments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.request_comments TO authenticated;


--
-- Name: TABLE request_decisions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.request_decisions TO authenticated;
GRANT ALL ON TABLE public.request_decisions TO service_role;


--
-- Name: SEQUENCE request_decisions_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.request_decisions_id_seq TO anon;
GRANT ALL ON SEQUENCE public.request_decisions_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.request_decisions_id_seq TO service_role;


--
-- Name: TABLE request_review_cover; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.request_review_cover TO authenticated;
GRANT ALL ON TABLE public.request_review_cover TO service_role;


--
-- Name: TABLE request_review_marks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.request_review_marks TO service_role;


--
-- Name: TABLE request_tracking_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.request_tracking_settings TO service_role;


--
-- Name: TABLE request_update_email_sends; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.request_update_email_sends TO service_role;


--
-- Name: TABLE review_cycle_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.review_cycle_policy TO authenticated;
GRANT ALL ON TABLE public.review_cycle_policy TO service_role;


--
-- Name: SEQUENCE review_cycle_policy_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.review_cycle_policy_id_seq TO anon;
GRANT ALL ON SEQUENCE public.review_cycle_policy_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.review_cycle_policy_id_seq TO service_role;


--
-- Name: TABLE review_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.review_events TO authenticated;
GRANT ALL ON TABLE public.review_events TO service_role;


--
-- Name: SEQUENCE review_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.review_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.review_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.review_events_id_seq TO service_role;


--
-- Name: TABLE saved_views; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.saved_views TO authenticated;
GRANT ALL ON TABLE public.saved_views TO service_role;


--
-- Name: TABLE security_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.security_events TO service_role;


--
-- Name: TABLE security_events_archive; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.security_events_archive TO service_role;


--
-- Name: TABLE security_setting_reviews; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.security_setting_reviews TO service_role;


--
-- Name: TABLE security_viewers; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.security_viewers TO authenticated;
GRANT ALL ON TABLE public.security_viewers TO service_role;


--
-- Name: TABLE team_usage; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.team_usage TO authenticated;
GRANT ALL ON TABLE public.team_usage TO service_role;


--
-- Name: TABLE team_usage_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.team_usage_events TO authenticated;
GRANT ALL ON TABLE public.team_usage_events TO service_role;


--
-- Name: SEQUENCE team_usage_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.team_usage_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.team_usage_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.team_usage_events_id_seq TO service_role;


--
-- Name: SEQUENCE team_webhook_queue_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.team_webhook_queue_id_seq TO anon;
GRANT ALL ON SEQUENCE public.team_webhook_queue_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.team_webhook_queue_id_seq TO service_role;


--
-- Name: TABLE teams; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.teams TO service_role;


--
-- Name: COLUMN teams.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.teams TO authenticated;


--
-- Name: COLUMN teams.name; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(name) ON TABLE public.teams TO authenticated;


--
-- Name: COLUMN teams.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.teams TO authenticated;


--
-- Name: TABLE tech_assessment_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.tech_assessment_events TO authenticated;
GRANT ALL ON TABLE public.tech_assessment_events TO service_role;


--
-- Name: SEQUENCE tech_assessment_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.tech_assessment_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.tech_assessment_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.tech_assessment_events_id_seq TO service_role;


--
-- Name: TABLE tech_assessment_scores; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.tech_assessment_scores TO authenticated;
GRANT ALL ON TABLE public.tech_assessment_scores TO service_role;


--
-- Name: TABLE tech_assessments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.tech_assessments TO authenticated;
GRANT ALL ON TABLE public.tech_assessments TO service_role;


--
-- Name: TABLE tech_feedback; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tech_feedback TO service_role;


--
-- Name: TABLE tech_feedback_salt; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tech_feedback_salt TO service_role;


--
-- Name: TABLE tech_feedback_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tech_feedback_settings TO service_role;


--
-- Name: TABLE tech_feedback_summary_runs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tech_feedback_summary_runs TO service_role;


--
-- Name: TABLE technology_access_state; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.technology_access_state TO authenticated;
GRANT ALL ON TABLE public.technology_access_state TO service_role;


--
-- Name: TABLE technology_cybersecurity_grants; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.technology_cybersecurity_grants TO authenticated;
GRANT ALL ON TABLE public.technology_cybersecurity_grants TO service_role;


--
-- Name: TABLE technology_lifecycle; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.technology_lifecycle TO authenticated;
GRANT ALL ON TABLE public.technology_lifecycle TO service_role;


--
-- Name: TABLE technology_review_receipts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.technology_review_receipts TO service_role;


--
-- Name: SEQUENCE technology_review_receipts_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.technology_review_receipts_id_seq TO service_role;


--
-- Name: TABLE technology_stewardship; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.technology_stewardship TO authenticated;
GRANT ALL ON TABLE public.technology_stewardship TO service_role;


--
-- Name: TABLE ticket_connector; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ticket_connector TO authenticated;
GRANT ALL ON TABLE public.ticket_connector TO service_role;


--
-- Name: TABLE usage_aliases; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.usage_aliases TO service_role;


--
-- Name: TABLE usage_findings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.usage_findings TO service_role;


--
-- Name: TABLE usage_orgs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.usage_orgs TO service_role;


--
-- Name: TABLE usage_repos; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.usage_repos TO service_role;


--
-- Name: TABLE user_follow_scopes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.user_follow_scopes TO authenticated;
GRANT ALL ON TABLE public.user_follow_scopes TO service_role;


--
-- Name: TABLE user_follows; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.user_follows TO authenticated;
GRANT ALL ON TABLE public.user_follows TO service_role;


--
-- Name: TABLE user_roles; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.user_roles TO authenticated;
GRANT ALL ON TABLE public.user_roles TO service_role;


--
-- Name: TABLE webhook_channels; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.webhook_channels TO service_role;


--
-- Name: TABLE webhook_deliveries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.webhook_deliveries TO service_role;


--
-- PostgreSQL database dump complete
--


