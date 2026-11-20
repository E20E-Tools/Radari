--
-- PostgreSQL database dump
--


-- Dumped from database version 17.11
-- Dumped by pg_dump version 17.9

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'SQL_ASCII';
SET standard_conforming_strings = off;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET escape_string_warning = off;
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
-- Name: ai_begin(uuid, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer) RETURNS jsonb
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
 _result := public.ai_begin_budget_core(_user,_kind,_key,_input_chars);
 IF _result->>'code' IN ('rate_limited','busy') THEN
  IF public.ai_security_record(_user,_result->>'code')->>'code'='temporarily_blocked' THEN RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',900); END IF;
 END IF;
 RETURN _result;
END $$;


--
-- Name: ai_begin_budget_core(uuid, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE OR REPLACE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _now timestamptz := now(); _day timestamptz := date_trunc('day', now()); _month timestamptz := date_trunc('month', now());
  _code text; _retry int := 0; _id uuid; _n int; _staff boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
  SELECT * INTO s FROM public.ai_budget_settings WHERE id = 1;
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user AND r.role::text IN ('admin','editor')
      AND (u.banned_until IS NULL OR u.banned_until <= _now)
      AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)) INTO _staff;
  UPDATE public.ai_usage SET status = 'timeout', finished_at = _now, error_code = 'abandoned'
    WHERE status = 'running' AND started_at < _now - make_interval(secs => s.timeout_ms / 1000.0 + 30);
  IF _key IS NULL OR length(_key) NOT BETWEEN 8 AND 80 THEN _code := 'bad_request';
  ELSIF EXISTS (SELECT 1 FROM public.ai_usage WHERE user_id = _user AND request_key = _key) THEN _code := 'duplicate';
  ELSIF _input_chars > s.max_input_chars THEN _code := 'too_long';
  ELSIF s.breaker_open_until IS NOT NULL AND s.breaker_open_until > _now THEN _code := 'provider_unavailable'; _retry := ceil(extract(epoch FROM s.breaker_open_until - _now));
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND status = 'running') >= s.user_concurrent THEN _code := 'busy'; _retry := 5;
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE status = 'running') >= s.org_concurrent THEN _code := 'busy'; _retry := 5;
  ELSIF NOT _staff AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at > _now - interval '1 minute') >= s.user_per_minute THEN _code := 'rate_limited'; _retry := 60;
  ELSIF NOT _staff AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at >= _day) >= s.user_daily THEN _code := 'user_daily_quota'; _retry := ceil(extract(epoch FROM _day + interval '1 day' - _now));
  ELSIF NOT _staff AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at >= _month) >= s.user_monthly THEN _code := 'user_monthly_quota'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE started_at >= _day) >= s.org_daily THEN _code := 'org_daily_quota'; _retry := ceil(extract(epoch FROM _day + interval '1 day' - _now));
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE started_at >= _month) >= s.org_monthly THEN _code := 'org_monthly_quota'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  ELSIF s.org_monthly_usd > 0 AND (SELECT coalesce(sum(cost_usd), 0) FROM public.ai_usage WHERE started_at >= _month) >= s.org_monthly_usd THEN _code := 'org_spend_limit'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  END IF;
  IF _code IS NOT NULL THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (_now::date, _code, 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    RETURN jsonb_build_object('ok', false, 'code', _code, 'retry_after', _retry);
  END IF;
  INSERT INTO public.ai_usage(user_id, kind, request_key, input_chars) VALUES (_user, _kind, _key, _input_chars) RETURNING id INTO _id;
  SELECT count(*) INTO _n FROM public.ai_usage WHERE user_id = _user AND started_at >= _day;
  RETURN jsonb_build_object('ok', true, 'id', _id, 'max_output_tokens', s.max_output_tokens, 'timeout_ms', s.timeout_ms,
    'log_prompts', s.log_prompts, 'remaining_today', CASE WHEN _staff THEN -1 ELSE s.user_daily - _n END);
END $function$;



--
-- Name: ai_begin_scheduled(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer) RETURNS jsonb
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
 RETURN public.ai_begin_budget_core('00000000-0000-0000-0000-000000000000','assistant',_key,_input_chars);
END $_$;


--
-- Name: ai_finish(uuid, text, integer, integer, integer, integer, numeric, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.ai_budget_settings; _provider_fail boolean := _status IN ('error','timeout') AND coalesce(_error, '') NOT IN ('client_cancelled');
BEGIN
  UPDATE ai_usage SET status = _status, finished_at = now(), latency_ms = _latency, output_chars = _output_chars,
    tokens_in = _tokens_in, tokens_out = _tokens_out, cost_usd = _cost, error_code = left(_error, 400)
    WHERE id = _id AND status = 'running';
  SELECT * INTO s FROM ai_budget_settings WHERE id = 1 FOR UPDATE;
  IF _status = 'ok' THEN
    UPDATE ai_budget_settings SET consecutive_failures = 0, breaker_open_until = NULL WHERE id = 1;
  ELSIF _provider_fail THEN
    UPDATE ai_budget_settings SET consecutive_failures = consecutive_failures + 1,
      breaker_open_until = CASE WHEN consecutive_failures + 1 >= s.breaker_failures THEN now() + make_interval(secs => s.breaker_cooldown_s) ELSE breaker_open_until END
      WHERE id = 1;
  END IF;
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
-- Name: ai_save_budget(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_save_budget(_s jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  UPDATE ai_budget_settings SET
    user_per_minute = coalesce((_s->>'user_per_minute')::int, user_per_minute),
    user_daily = coalesce((_s->>'user_daily')::int, user_daily),
    user_monthly = coalesce((_s->>'user_monthly')::int, user_monthly),
    org_daily = coalesce((_s->>'org_daily')::int, org_daily),
    org_monthly = coalesce((_s->>'org_monthly')::int, org_monthly),
    org_monthly_usd = coalesce((_s->>'org_monthly_usd')::numeric, org_monthly_usd),
    user_concurrent = coalesce((_s->>'user_concurrent')::int, user_concurrent),
    org_concurrent = coalesce((_s->>'org_concurrent')::int, org_concurrent),
    max_input_chars = coalesce((_s->>'max_input_chars')::int, max_input_chars),
    max_output_tokens = coalesce((_s->>'max_output_tokens')::int, max_output_tokens),
    timeout_ms = coalesce((_s->>'timeout_ms')::int, timeout_ms),
    alert_pct = coalesce((_s->>'alert_pct')::int, alert_pct),
    breaker_failures = coalesce((_s->>'breaker_failures')::int, breaker_failures),
    breaker_cooldown_s = coalesce((_s->>'breaker_cooldown_s')::int, breaker_cooldown_s),
    log_prompts = coalesce((_s->>'log_prompts')::boolean, log_prompts),
    breaker_open_until = CASE WHEN (_s->>'reset_breaker')::boolean THEN NULL ELSE breaker_open_until END,
    consecutive_failures = CASE WHEN (_s->>'reset_breaker')::boolean THEN 0 ELSE consecutive_failures END,
    updated_at = now(), updated_by = auth.uid()
  WHERE id = 1;
  INSERT INTO admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'ai_budget_change', 'ai_budget_settings', left(_s::text, 1000));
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
BEGIN
 PERFORM public.feature_require_operation('ai_monthly_review');
  IF auth.uid() IS NULL OR NOT can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $$;


--
-- Name: ai_usage_summary(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ai_usage_summary() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s public.ai_budget_settings; _day timestamptz := date_trunc('day', now()); _month timestamptz := date_trunc('month', now()); _r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM ai_budget_settings WHERE id = 1;
  SELECT jsonb_build_object(
    'settings', to_jsonb(s) - 'updated_by',
    'today', (SELECT jsonb_build_object('requests', count(*), 'errors', count(*) FILTER (WHERE status IN ('error','timeout')), 'cost_usd', coalesce(sum(cost_usd),0),
              'avg_latency_ms', coalesce(round(avg(latency_ms) FILTER (WHERE status='ok')),0), 'tokens', coalesce(sum(coalesce(tokens_in,0)+coalesce(tokens_out,0)),0)) FROM ai_usage WHERE started_at >= _day),
    'month', (SELECT jsonb_build_object('requests', count(*), 'errors', count(*) FILTER (WHERE status IN ('error','timeout')), 'cost_usd', coalesce(sum(cost_usd),0),
              'cost_known', count(*) FILTER (WHERE cost_usd IS NOT NULL)) FROM ai_usage WHERE started_at >= _month),
    'running', (SELECT count(*) FROM ai_usage WHERE status = 'running'),
    'blocked_today', (SELECT coalesce(jsonb_object_agg(code, hits), '{}'::jsonb) FROM ai_usage_blocked WHERE day = current_date),
    'errors_recent', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', started_at, 'kind', kind, 'status', status, 'code', error_code) ORDER BY started_at DESC), '[]'::jsonb)
              FROM (SELECT * FROM ai_usage WHERE status IN ('error','timeout') ORDER BY started_at DESC LIMIT 10) e)
  ) INTO _r;
  RETURN _r;
END $$;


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
  IF random() < 0.02 THEN DELETE FROM api_rate_limits WHERE window_start < now() - interval '1 day'; END IF;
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
  IF auth.uid() IS NULL OR NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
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
 SELECT _uid IS NOT NULL AND (public.can_edit_items(_uid) OR EXISTS (SELECT 1 FROM public.technology_requests WHERE id=_id AND user_id=_uid))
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
  select exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role::text in ('admin','editor')
                 and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$$;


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
DECLARE r public.admin_credential_requests;
BEGIN
  SELECT * INTO r FROM public.admin_credential_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'not_pending'; END IF;
  IF r.expires_at <= now() THEN
    UPDATE public.admin_credential_requests SET status = 'expired' WHERE id = _id;
    RAISE EXCEPTION 'expired';
  END IF;
  IF _actor = r.requested_by OR _actor = r.target_user THEN RAISE EXCEPTION 'self'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
     WHERE ur.user_id = _actor AND ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now()))
  THEN RAISE EXCEPTION 'forbidden'; END IF;
  UPDATE public.admin_credential_requests
    SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = _actor, decided_at = now()
    WHERE id = _id RETURNING * INTO r;
  RETURN r;
END $$;


--
-- Name: decision_cite(uuid, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.decision_cite(_pub uuid, _item text, _kind text, _title text, _en text, _ar text, _adr text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE ed integer; ps text; r text; prev text; cid text; base text; i integer := 1;
BEGIN
 PERFORM public.feature_require_operation('decision_links');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  SELECT edition, status INTO ed, ps FROM public.radar_publications WHERE id = _pub;
  IF ps IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'edition must be published'; END IF;
  SELECT ring INTO r FROM public.radar_publication_items WHERE publication_id = _pub AND item_id = _item;
  IF r IS NULL THEN RAISE EXCEPTION 'technology is not in this edition'; END IF;
  IF length(trim(coalesce(_en,''))) < 10 OR length(trim(coalesce(_ar,''))) < 5 THEN RAISE EXCEPTION 'public rationale required in English and Arabic'; END IF;
  SELECT pi.ring INTO prev FROM public.radar_publication_items pi JOIN public.radar_publications p ON p.id = pi.publication_id
   WHERE pi.item_id = _item AND p.status = 'published' AND p.edition < ed ORDER BY p.edition DESC LIMIT 1;
  base := left(regexp_replace(lower(_kind || '-' || ed || '-' || _item), '[^a-z0-9-]+', '-', 'g'), 70);
  cid := base;
  WHILE EXISTS (SELECT 1 FROM public.decision_citations WHERE id = cid) LOOP i := i + 1; cid := base || '-' || i; END LOOP;
  INSERT INTO public.decision_citations(id, publication_id, item_id, kind, title, ring, previous_ring, rationale_en, rationale_ar, adr_url, created_by)
  VALUES (cid, _pub, _item, _kind, _title, r, prev, _en, _ar, nullif(_adr,''), auth.uid());
  RETURN cid;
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
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
     and public.is_not_suspended(_user_id)
     and public.session_policy_ok(_user_id, _role)
$$;


--
-- Name: ingest_radar_event(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ingest_radar_event(_kind text, _query text, _client text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions', 'pg_temp'
    AS $$
declare
  _day date := (now() at time zone 'utc')::date;
  _hour timestamptz := date_trunc('hour', now());
  _salt text; _fp text; _hits int; _new int; _q text := nullif(trim(coalesce(_query, '')), '');
begin
  insert into public.radar_event_daily(day) values (_day) on conflict (day) do nothing;
  if _kind is null or _kind not in ('view', 'search', 'tech')
     or (_kind = 'view' and _q is not null)
     or (_kind = 'search' and (_q is null or length(_q) > 200))
     or (_kind = 'tech' and (_q is null or length(_q) > 120 or not exists (select 1 from public.radar_items_public where id = _q)))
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

  if random() < 0.05 then
    delete from public.radar_events where created_at < now() - interval '30 days';
    delete from public.radar_event_limits where window_start < now() - interval '1 hour';
    delete from public.radar_event_visitors where day < _day - 1;
    delete from public.radar_analytics_salt where day < _day - 1;
  end if;
  return 'accepted';
end $$;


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
  select exists (
    select 1 from public.user_roles r join auth.users u on u.id = r.user_id
    where r.user_id = _user_id and r.role = 'admin'
      and (u.banned_until is null or u.banned_until <= now())
  ) and public.session_policy_ok(_user_id, 'admin')
$$;


--
-- Name: is_not_suspended(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_not_suspended(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select not exists (select 1 from auth.users u where u.id = _user_id and u.banned_until is not null and u.banned_until > now())
$$;


--
-- Name: is_role_holder(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_role_holder(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select exists (select 1 from public.user_roles r where r.user_id = _user_id and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$$;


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
      ELSE
        _details := CASE WHEN OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN 'quadrant: '||coalesce(OLD.data->>'quadrant','')||' → '||coalesce(NEW.data->>'quadrant','') END;
      END IF;
    END IF;
  ELSE
    _target := CASE WHEN TG_OP = 'DELETE' THEN OLD.key ELSE NEW.key END;
    IF TG_OP = 'UPDATE' AND OLD.value = NEW.value THEN RETURN NEW; END IF;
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
DECLARE _n integer;
BEGIN
  INSERT INTO notifications(user_id, outbox_id, dedupe_key, kind, item_id, title_en, title_ar, delivery, email_status)
  SELECT f.user_id, _o.id, _o.event_key, _o.kind, _o.item_id,
         left(_o.payload->>'title_en', 300), left(_o.payload->>'title_ar', 300),
         CASE WHEN COALESCE(p.instant, true) THEN 'instant' ELSE 'digest' END,
         CASE WHEN COALESCE(p.email_requested, false) THEN 'unavailable' ELSE 'not_requested' END
  FROM user_follows f
  JOIN user_roles r ON r.user_id = f.user_id
  LEFT JOIN notification_preferences p ON p.user_id = f.user_id
  WHERE (_o.kind = 'edition' OR _o.item_id = ANY(f.item_ids))
    AND NOT COALESCE(p.unsubscribed_all, false)
    AND (p.user_id IS NULL OR _o.kind = ANY(p.kinds))
    AND (_o.item_id IS NULL OR p.user_id IS NULL OR NOT (_o.item_id = ANY(p.muted_item_ids)))
    AND (_o.kind = 'edition' OR cardinality(f.item_ids) > 0)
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
-- Name: notify_request_stage_change_f5(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_request_stage_change_f5() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE _users uuid[]; _en text; _ar text; _kind_en text; _kind_ar text;
BEGIN
 IF NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 SELECT array_agg(DISTINCT recipient) INTO _users FROM (
   SELECT NEW.user_id AS recipient
   UNION SELECT reviewer_id FROM public.request_assignments WHERE request_id=NEW.id AND stage=NEW.stage
 ) recipients WHERE public.can_access_request(recipient,NEW.id);
 _kind_en := CASE NEW.kind WHEN 'move' THEN 'Technology move request' ELSE 'Technology addition request' END;
 _kind_ar := CASE NEW.kind WHEN 'move' THEN 'طلب نقل تقنية' ELSE 'طلب إضافة تقنية' END;
 _en := CASE NEW.stage WHEN 'triage' THEN 'Triage' WHEN 'architecture' THEN 'Architecture review' WHEN 'security' THEN 'Security review' WHEN 'financial' THEN 'Financial / commercial review' WHEN 'committee' THEN 'Committee decision' ELSE 'Decided' END;
 _ar := CASE NEW.stage WHEN 'triage' THEN 'الفرز' WHEN 'architecture' THEN 'مراجعة البنية المؤسسية' WHEN 'security' THEN 'المراجعة الأمنية' WHEN 'financial' THEN 'المراجعة المالية والتجارية' WHEN 'committee' THEN 'قرار اللجنة' ELSE 'تم القرار' END;
 PERFORM public.notify_users(_users,'request-stage:'||NEW.id::text||':'||NEW.revision::text,'request_stage',NULL,
   _kind_en||' updated — '||_en,_kind_ar||' تم تحديثه — '||_ar);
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
 IF _kind NOT IN ('request_stage','account_security','board') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
 INSERT INTO public.notification_outbox(event_key,kind,item_id,payload,processed_at,attempts)
 VALUES (_key,_kind,_item,jsonb_build_object('title_en',left(_en,300),'title_ar',left(_ar,300)),now(),1)
 ON CONFLICT(event_key) DO NOTHING RETURNING id INTO _outbox;
 IF _outbox IS NULL THEN
   SELECT id INTO _outbox FROM public.notification_outbox WHERE event_key=_key;
 END IF;
 INSERT INTO public.notifications(user_id,outbox_id,dedupe_key,kind,item_id,title_en,title_ar,delivery,email_status)
 SELECT DISTINCT u.id,_outbox,_key,_kind,_item,left(_en,300),left(_ar,300),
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
    AS $$
  SELECT c.key,
    CASE WHEN c.key = 'settings' AND jsonb_typeof(c.value) = 'object' THEN
      jsonb_strip_nulls(jsonb_build_object(
        'title', c.value->'title', 'titleAr', c.value->'titleAr', 'logo', c.value->'logo',
        'size', c.value->'size', 'colorTheme', c.value->'colorTheme', 'fontTheme', c.value->'fontTheme',
        'footerFirst', c.value->'footerFirst', 'footerSecond', c.value->'footerSecond',
        'navMenu', c.value->'navMenu', 'guestEntryEnabled', c.value->'guestEntryEnabled',
        'ssoEnabled', to_jsonb(coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'ssoEnforced', to_jsonb(coalesce((c.value->>'ssoEnforced')::boolean, false)
                       AND coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> '')))
    ELSE c.value END,
    c.updated_at
  FROM public.radar_config c
  WHERE c.key IN ('categories', 'settings');
$$;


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
-- Name: radar_items_bump_revision(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.radar_items_bump_revision() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN NEW.revision := OLD.revision + 1; RETURN NEW; END $$;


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
    _new := _item || jsonb_build_object('status', 'new', 'history', jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)));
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
    COALESCE(_cur.data->'history', '[]'::jsonb) || CASE WHEN _moved THEN jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)) ELSE '[]'::jsonb END);
  UPDATE public.radar_items SET data = _new, updated_at = now() WHERE id = _id RETURNING revision INTO _rev;
  RETURN jsonb_build_object('id', _id, 'operation', _op, 'revision', _rev, 'item', _new);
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
    AND e.type IN ('depends_on', 'replaces', 'integrates_with')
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
-- Name: release_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.release_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_TABLE_NAME = 'release_notes' THEN
    IF OLD.status = 'published' THEN RAISE EXCEPTION 'published notes are immutable' USING ERRCODE = '42501'; END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;


--
-- Name: release_note_act(uuid, text, jsonb, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.release_note_act(_pub uuid, _action text, _p jsonb, _expected_revision integer, _comment text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE n public.release_notes; pub_status text; old_s text; new_s text; rev integer;
BEGIN
 PERFORM public.feature_require_operation('whats_new');
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  SELECT status INTO pub_status FROM public.radar_publications WHERE id = _pub;
  IF pub_status IS NULL THEN RAISE EXCEPTION 'unknown edition'; END IF;
  INSERT INTO public.release_notes(publication_id, last_editor) VALUES (_pub, auth.uid()) ON CONFLICT DO NOTHING;
  INSERT INTO public.release_notes_internal(publication_id) VALUES (_pub) ON CONFLICT DO NOTHING;
  SELECT * INTO n FROM public.release_notes WHERE publication_id = _pub FOR UPDATE;
  IF n.revision <> coalesce(_expected_revision, n.revision) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001'; END IF;
  old_s := n.status;
  IF _action = 'save' THEN
    IF n.status NOT IN ('draft') THEN RAISE EXCEPTION 'only drafts can be edited'; END IF;
    UPDATE public.release_notes SET public_en = coalesce(_p->>'public_en', public_en), public_ar = coalesce(_p->>'public_ar', public_ar),
      last_editor = auth.uid(), revision = revision + 1, updated_at = now() WHERE publication_id = _pub;
    UPDATE public.release_notes_internal SET internal_notes = coalesce(_p->>'internal_notes', internal_notes), updated_at = now() WHERE publication_id = _pub;
    new_s := 'draft';
  ELSIF _action = 'submit' THEN
    IF n.status <> 'draft' THEN RAISE EXCEPTION 'only drafts can be submitted'; END IF;
    IF length(trim(n.public_en)) = 0 OR length(trim(n.public_ar)) = 0 THEN RAISE EXCEPTION 'both English and Arabic public notes are required'; END IF;
    new_s := 'in_review';
  ELSIF _action IN ('approve','request_changes','publish') THEN
    IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
    IF _action = 'approve' THEN
      IF n.status <> 'in_review' THEN RAISE EXCEPTION 'not in review'; END IF;
      IF n.last_editor = auth.uid() THEN RAISE EXCEPTION 'the last editor cannot approve their own notes'; END IF;
      new_s := 'approved';
    ELSIF _action = 'request_changes' THEN
      IF n.status NOT IN ('in_review','approved') THEN RAISE EXCEPTION 'nothing to send back'; END IF;
      IF length(trim(coalesce(_comment,''))) < 5 THEN RAISE EXCEPTION 'a comment is required'; END IF;
      new_s := 'draft';
    ELSE
      IF n.status <> 'approved' THEN RAISE EXCEPTION 'notes must be approved first'; END IF;
      IF pub_status <> 'published' THEN RAISE EXCEPTION 'publish the edition first'; END IF;
      new_s := 'published';
    END IF;
  ELSE RAISE EXCEPTION 'unknown action';
  END IF;
  IF _action <> 'save' THEN
    UPDATE public.release_notes SET status = new_s, revision = revision + 1, updated_at = now(),
      approved_by = CASE WHEN new_s = 'approved' THEN auth.uid() WHEN new_s = 'draft' THEN NULL ELSE approved_by END,
      approved_at = CASE WHEN new_s = 'approved' THEN now() WHEN new_s = 'draft' THEN NULL ELSE approved_at END,
      published_at = CASE WHEN new_s = 'published' THEN now() ELSE published_at END
    WHERE publication_id = _pub;
  END IF;
  SELECT revision INTO rev FROM public.release_notes WHERE publication_id = _pub;
  INSERT INTO public.release_note_events(publication_id, action, from_status, to_status, comment, actor)
  VALUES (_pub, _action, old_s, new_s, coalesce(_comment,''), auth.uid());
  RETURN rev;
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
 is_admin boolean; is_member boolean; is_owner boolean; assigned uuid; why text := trim(coalesce(_reason,''));
 nxt text; votes integer; applied text; next_status text; next_stage text;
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
END $$;


--
-- Name: request_decisions_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_decisions_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN RAISE EXCEPTION 'Decision records are immutable'; END $$;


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
-- Name: review_complete(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_complete(_item text, _note text) RETURNS date
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r text; crit text; days integer; old_d date; nxt date;
BEGIN
 PERFORM public.feature_require_operation('reviews');
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  SELECT data->>'ring' INTO r FROM public.radar_items WHERE id = _item;
  IF r IS NULL THEN RAISE EXCEPTION 'unknown technology'; END IF;
  INSERT INTO public.technology_stewardship(item_id, updated_by) VALUES (_item, auth.uid()) ON CONFLICT (item_id) DO NOTHING;
  SELECT criticality, next_review INTO crit, old_d FROM public.technology_stewardship WHERE item_id = _item FOR UPDATE;
  SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring = r AND criticality = crit;
  IF days IS NULL THEN SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring = r AND criticality = 'normal'; END IF;
  days := coalesce(days, CASE r WHEN 'adopt' THEN 365 WHEN 'trial' THEN 180 WHEN 'assess' THEN 90 ELSE 180 END);
  IF crit = 'critical' THEN days := least(days, 90); END IF;
  nxt := current_date + days;
  UPDATE public.technology_stewardship SET last_reviewed = current_date, next_review = nxt, revision = revision + 1, updated_at = now(), updated_by = auth.uid() WHERE item_id = _item;
  INSERT INTO public.review_events(item_id, kind, old_date, new_date, reason, actor) VALUES (_item, 'reviewed', old_d, nxt, coalesce(_note,''), auth.uid());
  RETURN nxt;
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
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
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
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _role not in ('admin','editor','viewer') then raise exception 'invalid_role'; end if;
  perform pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
  if not exists (select 1 from auth.users where id = _target) then raise exception 'not_found'; end if;
  insert into public.user_roles(user_id, role) values (_target, _role)
  on conflict (user_id) do update set role = excluded.role
  where public.user_roles.role is distinct from excluded.role;
end $$;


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
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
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
       OR coalesce(rel->>'type', '') NOT IN ('depends_on','replaces','integrates_with')
       OR jsonb_typeof(rel->'note') IS DISTINCT FROM 'string'
       OR length(rel->>'note') > 280
       OR NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = rel->>'target') THEN
      RAISE EXCEPTION 'invalid relation';
    END IF;
  END LOOP;
  IF rels IS DISTINCT FROM coalesce(nullif(cur.relations, '[]'::jsonb),
      (SELECT coalesce(jsonb_agg(jsonb_build_object('target', d, 'type', 'depends_on', 'note', '')), '[]'::jsonb) FROM unnest(cur.dependencies) d))
      AND length(trim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'a reason is required to change relations'; END IF;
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
DECLARE rid uuid; current_item jsonb; cats jsonb;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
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
END; $$;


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
-- Name: technology_request_apply(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.technology_request_apply(_id uuid) RETURNS text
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
    CONSTRAINT team_webhook_queue_event_check CHECK ((event = ANY (ARRAY['ring_move'::text, 'added'::text, 'removed'::text, 'assessment_approved'::text])))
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
-- Name: weekly_preference_feature_gate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.weekly_preference_feature_gate() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN IF NEW.weekly_digest AND (TG_OP='INSERT' OR NEW.weekly_digest IS DISTINCT FROM OLD.weekly_digest) THEN PERFORM public.feature_require_operation('weekly_digest'); END IF; RETURN NEW; END $$;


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
-- Name: ai_budget_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_budget_settings (
    id smallint DEFAULT 1 NOT NULL,
    user_per_minute integer DEFAULT 6 NOT NULL,
    user_daily integer DEFAULT 100 NOT NULL,
    user_monthly integer DEFAULT 1500 NOT NULL,
    org_daily integer DEFAULT 1000 NOT NULL,
    org_monthly integer DEFAULT 20000 NOT NULL,
    org_monthly_usd numeric(10,2) DEFAULT 20 NOT NULL,
    user_concurrent integer DEFAULT 2 NOT NULL,
    org_concurrent integer DEFAULT 10 NOT NULL,
    max_input_chars integer DEFAULT 12000 NOT NULL,
    max_output_tokens integer DEFAULT 800 NOT NULL,
    timeout_ms integer DEFAULT 30000 NOT NULL,
    alert_pct integer DEFAULT 80 NOT NULL,
    breaker_failures integer DEFAULT 5 NOT NULL,
    breaker_cooldown_s integer DEFAULT 120 NOT NULL,
    log_prompts boolean DEFAULT false NOT NULL,
    consecutive_failures integer DEFAULT 0 NOT NULL,
    breaker_open_until timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT ai_budget_settings_alert_pct_check CHECK (((alert_pct >= 10) AND (alert_pct <= 100))),
    CONSTRAINT ai_budget_settings_breaker_cooldown_s_check CHECK (((breaker_cooldown_s >= 10) AND (breaker_cooldown_s <= 3600))),
    CONSTRAINT ai_budget_settings_breaker_failures_check CHECK (((breaker_failures >= 1) AND (breaker_failures <= 100))),
    CONSTRAINT ai_budget_settings_id_check CHECK ((id = 1)),
    CONSTRAINT ai_budget_settings_max_input_chars_check CHECK (((max_input_chars >= 500) AND (max_input_chars <= 100000))),
    CONSTRAINT ai_budget_settings_max_output_tokens_check CHECK (((max_output_tokens >= 50) AND (max_output_tokens <= 4000))),
    CONSTRAINT ai_budget_settings_org_concurrent_check CHECK (((org_concurrent >= 1) AND (org_concurrent <= 200))),
    CONSTRAINT ai_budget_settings_org_daily_check CHECK (((org_daily >= 1) AND (org_daily <= 1000000))),
    CONSTRAINT ai_budget_settings_org_monthly_check CHECK (((org_monthly >= 1) AND (org_monthly <= 10000000))),
    CONSTRAINT ai_budget_settings_org_monthly_usd_check CHECK ((org_monthly_usd >= (0)::numeric)),
    CONSTRAINT ai_budget_settings_timeout_ms_check CHECK (((timeout_ms >= 3000) AND (timeout_ms <= 120000))),
    CONSTRAINT ai_budget_settings_user_concurrent_check CHECK (((user_concurrent >= 1) AND (user_concurrent <= 10))),
    CONSTRAINT ai_budget_settings_user_daily_check CHECK (((user_daily >= 1) AND (user_daily <= 100000))),
    CONSTRAINT ai_budget_settings_user_monthly_check CHECK (((user_monthly >= 1) AND (user_monthly <= 1000000))),
    CONSTRAINT ai_budget_settings_user_per_minute_check CHECK (((user_per_minute >= 1) AND (user_per_minute <= 120)))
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
    cost_usd numeric(12,6),
    error_code text,
    CONSTRAINT ai_usage_kind_check CHECK ((kind = ANY (ARRAY['assistant'::text, 'classify'::text]))),
    CONSTRAINT ai_usage_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ok'::text, 'error'::text, 'timeout'::text, 'cancelled'::text])))
);


--
-- Name: ai_usage_blocked; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_usage_blocked (
    day date NOT NULL,
    code text NOT NULL,
    hits integer DEFAULT 0 NOT NULL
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
-- Name: decision_citations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.decision_citations (
    id text NOT NULL,
    publication_id uuid NOT NULL,
    item_id text NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    ring text,
    previous_ring text,
    rationale_en text DEFAULT ''::text NOT NULL,
    rationale_ar text DEFAULT ''::text NOT NULL,
    adr_url text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    board_decision_id uuid,
    CONSTRAINT decision_citations_adr_url_check CHECK (((adr_url IS NULL) OR (adr_url ~ '^https://[^\s]+$'::text))),
    CONSTRAINT decision_citations_id_check CHECK ((id ~ '^[a-z0-9-]{3,80}$'::text)),
    CONSTRAINT decision_citations_kind_check CHECK ((kind = ANY (ARRAY['decision'::text, 'adr'::text]))),
    CONSTRAINT decision_citations_rationale_ar_check CHECK ((length(rationale_ar) <= 4000)),
    CONSTRAINT decision_citations_rationale_en_check CHECK ((length(rationale_en) <= 4000)),
    CONSTRAINT decision_citations_title_check CHECK (((length(title) >= 3) AND (length(title) <= 200)))
);


--
-- Name: email_server_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_server_settings (
    id boolean DEFAULT true NOT NULL,
    from_email text DEFAULT ''::text NOT NULL,
    from_name text DEFAULT ''::text NOT NULL,
    smtp_host text DEFAULT ''::text NOT NULL,
    smtp_port integer DEFAULT 587 NOT NULL,
    encryption text DEFAULT 'starttls'::text NOT NULL,
    username text DEFAULT ''::text NOT NULL,
    password text,
    enabled boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT email_server_settings_encryption_check CHECK ((encryption = ANY (ARRAY['starttls'::text, 'ssl'::text, 'none'::text]))),
    CONSTRAINT email_server_settings_id_check CHECK (id),
    CONSTRAINT email_server_settings_no_password CHECK (((password IS NULL) OR (password = ''::text))),
    CONSTRAINT email_server_settings_smtp_port_check CHECK (((smtp_port >= 1) AND (smtp_port <= 65535)))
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

CREATE VIEW public.feature_registry_defaults AS
 SELECT key,
    core,
    true AS default_on,
    depends_on,
    depends_on_any
   FROM ( VALUES ('radar_home'::text,true,'{}'::text[],'{}'::text[]), ('tech_detail'::text,true,'{}'::text[],'{}'::text[]), ('technologies_list'::text,false,'{}'::text[],'{}'::text[]), ('sections'::text,false,'{}'::text[],'{}'::text[]), ('search_palette'::text,false,'{}'::text[],'{}'::text[]), ('compare'::text,false,'{}'::text[],'{}'::text[]), ('inspector'::text,false,'{}'::text[],'{}'::text[]), ('follows'::text,false,'{}'::text[],'{}'::text[]), ('history'::text,false,'{}'::text[],'{}'::text[]), ('timeline'::text,false,'{}'::text[],'{}'::text[]), ('decision_links'::text,false,'{}'::text[],'{}'::text[]), ('trends'::text,false,'{}'::text[],'{}'::text[]), ('requests'::text,false,'{}'::text[],'{}'::text[]), ('assessments'::text,false,'{}'::text[],'{}'::text[]), ('reviews'::text,false,'{}'::text[],'{}'::text[]), ('dashboard'::text,false,'{}'::text[],'{}'::text[]), ('saved_views'::text,false,'{dashboard}'::text[],'{}'::text[]), ('dependencies'::text,false,'{}'::text[],'{}'::text[]), ('governance_center'::text,true,'{}'::text[],'{}'::text[]), ('ai'::text,false,'{}'::text[],'{}'::text[]), ('ai_assistant'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_analyst'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_monthly_review'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_classify'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_insights'::text,false,'{ai}'::text[],'{}'::text[]), ('excel_import'::text,false,'{}'::text[],'{}'::text[]), ('git_sync'::text,false,'{}'::text[],'{}'::text[]), ('reports_activity'::text,false,'{}'::text[],'{}'::text[]), ('appearance'::text,true,'{}'::text[],'{}'::text[]), ('backups'::text,true,'{}'::text[],'{}'::text[]), ('public_api'::text,false,'{}'::text[],'{}'::text[]), ('public_export_feed'::text,false,'{}'::text[],'{}'::text[]), ('embed'::text,false,'{}'::text[],'{}'::text[]), ('integrations_center'::text,false,'{}'::text[],'{}'::text[]), ('webhooks'::text,false,'{}'::text[],'{}'::text[]), ('adr_viewer'::text,false,'{}'::text[],'{}'::text[]), ('sso'::text,false,'{}'::text[],'{}'::text[]), ('api_keys'::text,false,'{}'::text[],'{public_api,git_sync}'::text[]), ('weekly_digest'::text,false,'{follows}'::text[],'{}'::text[]), ('qr_share'::text,false,'{}'::text[],'{}'::text[]), ('print_pdf'::text,false,'{}'::text[],'{}'::text[]), ('intro_video'::text,false,'{}'::text[],'{}'::text[]), ('help_booklet'::text,false,'{}'::text[],'{}'::text[]), ('visitor_analytics'::text,false,'{}'::text[],'{}'::text[])) v(key, core, depends_on, depends_on_any);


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
    CONSTRAINT notifications_delivery_check CHECK ((delivery = ANY (ARRAY['instant'::text, 'digest'::text]))),
    CONSTRAINT notifications_email_status_check CHECK ((email_status = ANY (ARRAY['not_requested'::text, 'unavailable'::text])))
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
-- Name: release_note_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.release_note_events (
    id bigint NOT NULL,
    publication_id uuid NOT NULL,
    action text NOT NULL,
    from_status text,
    to_status text,
    comment text DEFAULT ''::text NOT NULL,
    actor uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: release_note_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.release_note_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: release_note_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.release_note_events_id_seq OWNED BY public.release_note_events.id;


--
-- Name: release_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.release_notes (
    publication_id uuid NOT NULL,
    public_en text DEFAULT ''::text NOT NULL,
    public_ar text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    last_editor uuid,
    approved_by uuid,
    approved_at timestamp with time zone,
    published_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT release_notes_public_ar_check CHECK ((length(public_ar) <= 8000)),
    CONSTRAINT release_notes_public_en_check CHECK ((length(public_en) <= 8000)),
    CONSTRAINT release_notes_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'in_review'::text, 'approved'::text, 'published'::text])))
);


--
-- Name: release_notes_internal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.release_notes_internal (
    publication_id uuid NOT NULL,
    internal_notes text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT release_notes_internal_internal_notes_check CHECK ((length(internal_notes) <= 20000))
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
    CONSTRAINT request_decisions_action_check CHECK ((action = ANY (ARRAY['comment'::text, 'assign'::text, 'set_financial'::text, 'advance'::text, 'approve'::text, 'needs_info'::text, 'reject'::text, 'publish'::text, 'reopen'::text, 'attach'::text, 'reply'::text]))),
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
-- Name: team_webhooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_webhooks (
    id smallint DEFAULT 1 NOT NULL,
    slack_url text DEFAULT ''::text NOT NULL,
    teams_url text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT team_webhooks_id_check CHECK ((id = 1))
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
    CONSTRAINT technology_requests_kind_check CHECK ((kind = ANY (ARRAY['add'::text, 'move'::text, 'remove'::text]))),
    CONSTRAINT technology_requests_stage_check CHECK ((stage = ANY (ARRAY['triage'::text, 'architecture'::text, 'security'::text, 'financial'::text, 'committee'::text, 'decided'::text]))),
    CONSTRAINT technology_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'needs_info'::text, 'approved'::text, 'rejected'::text])))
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
    CONSTRAINT webhook_channels_events_check CHECK ((events <@ ARRAY['ring_move'::text, 'added'::text, 'removed'::text, 'assessment_approved'::text])),
    CONSTRAINT webhook_channels_kind_check CHECK ((kind = ANY (ARRAY['slack'::text, 'teams'::text]))),
    CONSTRAINT webhook_channels_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 100)))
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
-- Name: release_note_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.release_note_events ALTER COLUMN id SET DEFAULT nextval('public.release_note_events_id_seq'::regclass);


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
-- Name: ai_budget_settings ai_budget_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_budget_settings
    ADD CONSTRAINT ai_budget_settings_pkey PRIMARY KEY (id);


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
-- Name: ai_suggestions ai_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_suggestions
    ADD CONSTRAINT ai_suggestions_pkey PRIMARY KEY (id);


--
-- Name: ai_usage_blocked ai_usage_blocked_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage_blocked
    ADD CONSTRAINT ai_usage_blocked_pkey PRIMARY KEY (day, code);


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
-- Name: decision_citations decision_citations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.decision_citations
    ADD CONSTRAINT decision_citations_pkey PRIMARY KEY (id);


--
-- Name: email_server_settings email_server_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_server_settings
    ADD CONSTRAINT email_server_settings_pkey PRIMARY KEY (id);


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
-- Name: radar_snapshots radar_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.radar_snapshots
    ADD CONSTRAINT radar_snapshots_pkey PRIMARY KEY (id);


--
-- Name: release_note_events release_note_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.release_note_events
    ADD CONSTRAINT release_note_events_pkey PRIMARY KEY (id);


--
-- Name: release_notes_internal release_notes_internal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.release_notes_internal
    ADD CONSTRAINT release_notes_internal_pkey PRIMARY KEY (publication_id);


--
-- Name: release_notes release_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.release_notes
    ADD CONSTRAINT release_notes_pkey PRIMARY KEY (publication_id);


--
-- Name: request_assignments request_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_assignments
    ADD CONSTRAINT request_assignments_pkey PRIMARY KEY (request_id, stage);


--
-- Name: request_decisions request_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_decisions
    ADD CONSTRAINT request_decisions_pkey PRIMARY KEY (id);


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
-- Name: team_webhooks team_webhooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_webhooks
    ADD CONSTRAINT team_webhooks_pkey PRIMARY KEY (id);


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
-- Name: technology_requests technology_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_requests
    ADD CONSTRAINT technology_requests_pkey PRIMARY KEY (id);


--
-- Name: technology_stewardship technology_stewardship_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.technology_stewardship
    ADD CONSTRAINT technology_stewardship_pkey PRIMARY KEY (item_id);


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
-- Name: ai_block_history_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_block_history_user_time ON public.ai_block_history USING btree (user_id, blocked_at DESC);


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
-- Name: assistant_logs_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assistant_logs_created_idx ON public.assistant_logs USING btree (created_at DESC);


--
-- Name: decision_citations_one_board_decision; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX decision_citations_one_board_decision ON public.decision_citations USING btree (board_decision_id) WHERE (board_decision_id IS NOT NULL);


--
-- Name: notifications_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_idx ON public.notifications USING btree (user_id, created_at DESC);


--
-- Name: radar_change_events_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX radar_change_events_item_idx ON public.radar_change_events USING btree (item_id, created_at DESC);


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
-- Name: tech_assessments_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tech_assessments_item_idx ON public.tech_assessments USING btree (item_id, created_at DESC);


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
-- Name: user_roles_one_role_per_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_roles_one_role_per_user ON public.user_roles USING btree (user_id);


--
-- Name: admin_activity admin_activity_no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER admin_activity_no_change BEFORE DELETE OR UPDATE ON public.admin_activity FOR EACH ROW EXECUTE FUNCTION public.admin_activity_immutable();


--
-- Name: admin_activity admin_activity_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER admin_activity_no_truncate BEFORE TRUNCATE ON public.admin_activity FOR EACH STATEMENT EXECUTE FUNCTION public.admin_activity_no_truncate();


--
-- Name: decision_citations decision_citations_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER decision_citations_immutable BEFORE DELETE OR UPDATE ON public.decision_citations FOR EACH ROW EXECUTE FUNCTION public.release_immutable();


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
-- Name: radar_current_publication radar_current_publication_refresh; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_current_publication_refresh AFTER INSERT OR UPDATE ON public.radar_current_publication FOR EACH ROW EXECUTE FUNCTION public.radar_current_publication_refresh();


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
-- Name: radar_items radar_items_revision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER radar_items_revision BEFORE UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.radar_items_bump_revision();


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
-- Name: release_note_events release_note_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER release_note_events_immutable BEFORE DELETE OR UPDATE ON public.release_note_events FOR EACH ROW EXECUTE FUNCTION public.release_immutable();


--
-- Name: release_notes release_notes_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER release_notes_immutable BEFORE DELETE OR UPDATE ON public.release_notes FOR EACH ROW EXECUTE FUNCTION public.release_immutable();


--
-- Name: request_decisions request_decisions_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER request_decisions_no_truncate BEFORE TRUNCATE ON public.request_decisions FOR EACH STATEMENT EXECUTE FUNCTION public.request_decisions_immutable();


--
-- Name: request_decisions request_decisions_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER request_decisions_no_update BEFORE DELETE OR UPDATE ON public.request_decisions FOR EACH ROW WHEN ((pg_trigger_depth() < 1)) EXECUTE FUNCTION public.request_decisions_immutable();


--
-- Name: review_events review_events_no_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER review_events_no_change BEFORE DELETE OR UPDATE ON public.review_events FOR EACH ROW EXECUTE FUNCTION public.review_events_append_only();


--
-- Name: saved_views saved_views_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER saved_views_audit AFTER INSERT OR DELETE OR UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION public.saved_views_audit();


--
-- Name: saved_views saved_views_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER saved_views_touch BEFORE UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION public.saved_views_touch();


--
-- Name: saved_views saved_views_feature_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER saved_views_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('saved_views');


--
-- Name: tech_assessment_events tech_assessment_events_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER tech_assessment_events_no_update BEFORE DELETE OR UPDATE OR TRUNCATE ON public.tech_assessment_events FOR EACH STATEMENT EXECUTE FUNCTION public.assessment_events_immutable();


--
-- Name: tech_assessments tech_assessments_webhook; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER tech_assessments_webhook AFTER UPDATE OF status ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION public.webhook_assessment_enqueue();


--
-- Name: technology_requests technology_requests_defaults; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_defaults BEFORE INSERT OR UPDATE ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.technology_requests_defaults();


--
-- Name: technology_requests technology_requests_notify_stage_f5; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER technology_requests_notify_stage_f5 AFTER UPDATE OF stage, status ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION public.notify_request_stage_change_f5();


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
-- Name: decision_citations decision_citations_publication_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.decision_citations
    ADD CONSTRAINT decision_citations_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.radar_publications(id);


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
-- Name: notifications notifications_outbox_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_outbox_id_fkey FOREIGN KEY (outbox_id) REFERENCES public.notification_outbox(id) ON DELETE CASCADE;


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
-- Name: release_notes_internal release_notes_internal_publication_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.release_notes_internal
    ADD CONSTRAINT release_notes_internal_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.radar_publications(id);


--
-- Name: release_notes release_notes_publication_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.release_notes
    ADD CONSTRAINT release_notes_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES public.radar_publications(id);


--
-- Name: request_assignments request_assignments_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_assignments
    ADD CONSTRAINT request_assignments_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.technology_requests(id) ON DELETE CASCADE;


--
-- Name: request_decisions request_decisions_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_decisions
    ADD CONSTRAINT request_decisions_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.technology_requests(id) ON DELETE CASCADE;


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

CREATE POLICY "Active admins read credential requests" ON public.admin_credential_requests FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: radar_change_events Admins and editors read change events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins and editors read change events" ON public.radar_change_events FOR SELECT TO authenticated USING (public.can_edit_items(auth.uid()));


--
-- Name: radar_config Admins delete config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins delete config" ON public.radar_config FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: external_references Admins delete refs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins delete refs" ON public.external_references FOR DELETE TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: radar_config Admins insert config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins insert config" ON public.radar_config FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ai_account_blocks Admins read AI account blocks; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read AI account blocks" ON public.ai_account_blocks FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: ai_block_history Admins read AI block history; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read AI block history" ON public.ai_block_history FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: ai_security_events Admins read AI security events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read AI security events" ON public.ai_security_events FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: admin_activity Admins read activity; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read activity" ON public.admin_activity FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ai_usage_blocked Admins read ai blocks; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read ai blocks" ON public.ai_usage_blocked FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ai_usage Admins read ai usage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read ai usage" ON public.ai_usage FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: assistant_logs Admins read assistant logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read assistant logs" ON public.assistant_logs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: admin_change_reviews Admins read change reviews; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read change reviews" ON public.admin_change_reviews FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: integration_connectors Admins read connectors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read connectors" ON public.integration_connectors FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: radar_event_daily Admins read daily analytics; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read daily analytics" ON public.radar_event_daily FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: radar_events Admins read events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read events" ON public.radar_events FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: notification_outbox Admins read outbox; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read outbox" ON public.notification_outbox FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: radar_snapshots Admins read snapshots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read snapshots" ON public.radar_snapshots FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: external_references Admins review refs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins review refs" ON public.external_references FOR UPDATE TO authenticated USING (public.is_active_admin(auth.uid())) WITH CHECK (public.is_active_admin(auth.uid()));


--
-- Name: radar_config Admins update config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins update config" ON public.radar_config FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: integration_connectors Admins update connectors; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins update connectors" ON public.integration_connectors FOR UPDATE TO authenticated USING (public.is_active_admin(auth.uid())) WITH CHECK (public.is_active_admin(auth.uid()));


--
-- Name: radar_items_public Anyone can view published items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone can view published items" ON public.radar_items_public FOR SELECT TO authenticated, anon USING (((data ? 'name'::text) AND (data ? 'ring'::text)));


--
-- Name: radar_publish_policy Anyone reads publish policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone reads publish policy" ON public.radar_publish_policy FOR SELECT TO authenticated, anon USING ((id = 1));


--
-- Name: decision_citations Citations are public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Citations are public" ON public.decision_citations FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.radar_publications p
  WHERE ((p.id = decision_citations.publication_id) AND (p.status = 'published'::text)))));


--
-- Name: technology_requests Committee members read requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Committee members read requests" ON public.technology_requests FOR SELECT TO authenticated USING (public.can_edit_items(auth.uid()));


--
-- Name: ai_suggestions Committee reads AI drafts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Committee reads AI drafts" ON public.ai_suggestions FOR SELECT TO authenticated USING (public.can_edit_items(auth.uid()));


--
-- Name: saved_views Create own views; only admins share; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Create own views; only admins share" ON public.saved_views FOR INSERT TO authenticated WITH CHECK (((owner_id = auth.uid()) AND ((NOT shared) OR public.is_active_admin(auth.uid()))));


--
-- Name: radar_current_publication Current edition pointer is public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Current edition pointer is public" ON public.radar_current_publication FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.radar_publications p
  WHERE ((p.id = radar_current_publication.publication_id) AND (p.status = 'published'::text)))));


--
-- Name: saved_views Delete own views or admins delete shared; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Delete own views or admins delete shared" ON public.saved_views FOR DELETE TO authenticated USING (((owner_id = auth.uid()) OR (shared AND public.is_active_admin(auth.uid()))));


--
-- Name: saved_views Edit own views or admins edit shared; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Edit own views or admins edit shared" ON public.saved_views FOR UPDATE TO authenticated USING (((owner_id = auth.uid()) OR (shared AND public.is_active_admin(auth.uid())))) WITH CHECK ((((owner_id = auth.uid()) OR public.is_active_admin(auth.uid())) AND ((NOT shared) OR public.is_active_admin(auth.uid()))));


--
-- Name: radar_items Editors delete items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Editors delete items" ON public.radar_items FOR DELETE TO authenticated USING (public.can_edit_items(auth.uid()));


--
-- Name: radar_items Editors insert items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Editors insert items" ON public.radar_items FOR INSERT TO authenticated WITH CHECK (public.can_edit_items(auth.uid()));


--
-- Name: external_references Editors propose refs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Editors propose refs" ON public.external_references FOR INSERT TO authenticated WITH CHECK ((public.can_edit_items(auth.uid()) AND (status = 'pending'::text) AND (approved_by IS NULL) AND (created_by = auth.uid())));


--
-- Name: release_notes_internal Editors read internal notes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Editors read internal notes" ON public.release_notes_internal FOR SELECT TO authenticated USING (public.can_edit_items(auth.uid()));


--
-- Name: release_note_events Editors read note events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Editors read note events" ON public.release_note_events FOR SELECT TO authenticated USING (public.can_edit_items(auth.uid()));


--
-- Name: radar_items Editors update items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Editors update items" ON public.radar_items FOR UPDATE TO authenticated USING (public.can_edit_items(auth.uid())) WITH CHECK (public.can_edit_items(auth.uid()));


--
-- Name: user_follows Own follows insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own follows insert" ON public.user_follows FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));


--
-- Name: user_follows Own follows read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own follows read" ON public.user_follows FOR SELECT TO authenticated USING ((user_id = auth.uid()));


--
-- Name: user_follows Own follows update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own follows update" ON public.user_follows FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));


--
-- Name: notifications Own notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own notifications" ON public.notifications FOR SELECT TO authenticated USING ((user_id = auth.uid()));


--
-- Name: notification_preferences Own prefs insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own prefs insert" ON public.notification_preferences FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));


--
-- Name: notification_preferences Own prefs read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own prefs read" ON public.notification_preferences FOR SELECT TO authenticated USING ((user_id = auth.uid()));


--
-- Name: notification_preferences Own prefs update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Own prefs update" ON public.notification_preferences FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));


--
-- Name: technology_requests Owners and admins read requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Owners and admins read requests" ON public.technology_requests FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)));


--
-- Name: saved_views Read own or shared views; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Read own or shared views" ON public.saved_views FOR SELECT TO authenticated USING ((((owner_id = auth.uid()) AND public.is_not_suspended(auth.uid())) OR (shared AND public.is_role_holder(auth.uid()))));


--
-- Name: request_assignments Request participants read assignments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Request participants read assignments" ON public.request_assignments FOR SELECT TO authenticated USING (public.can_access_request(auth.uid(), request_id));


--
-- Name: request_decisions Request participants read decisions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Request participants read decisions" ON public.request_decisions FOR SELECT TO authenticated USING (public.can_access_request(auth.uid(), request_id));


--
-- Name: external_references Role holders read approved refs, admins all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read approved refs, admins all" ON public.external_references FOR SELECT TO authenticated USING ((((status = 'approved'::text) AND public.can_edit_items(auth.uid())) OR public.is_active_admin(auth.uid())));


--
-- Name: review_cycle_policy Role holders read cycles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read cycles" ON public.review_cycle_policy FOR SELECT TO authenticated USING (public.is_role_holder(auth.uid()));


--
-- Name: review_events Role holders read review events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read review events" ON public.review_events FOR SELECT TO authenticated USING (public.is_role_holder(auth.uid()));


--
-- Name: technology_stewardship Role holders read stewardship; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read stewardship" ON public.technology_stewardship FOR SELECT TO authenticated USING (public.is_role_holder(auth.uid()));


--
-- Name: radar_change_events Role holders read trends; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders read trends" ON public.radar_change_events FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'editor'::public.app_role) OR public.has_role(auth.uid(), 'viewer'::public.app_role)));


--
-- Name: radar_config Role holders view config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders view config" ON public.radar_config FOR SELECT TO authenticated USING (public.is_role_holder(auth.uid()));


--
-- Name: radar_items Role holders view items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Role holders view items" ON public.radar_items FOR SELECT TO authenticated USING (public.is_role_holder(auth.uid()));


--
-- Name: governance_policy Signed-in read governance policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Signed-in read governance policy" ON public.governance_policy FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'editor'::public.app_role) OR public.has_role(auth.uid(), 'viewer'::public.app_role)));


--
-- Name: user_roles Users read own roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read own roles" ON public.user_roles FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)));


--
-- Name: release_notes Users read published notes or editors all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read published notes or editors all" ON public.release_notes FOR SELECT TO authenticated USING (((status = 'published'::text) OR public.can_edit_items(auth.uid())));


--
-- Name: radar_publication_items Users read published or admin draft items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read published or admin draft items" ON public.radar_publication_items FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.radar_publications p
  WHERE ((p.id = radar_publication_items.publication_id) AND ((p.status = 'published'::text) OR public.has_role(auth.uid(), 'admin'::public.app_role))))));


--
-- Name: radar_publications Users read published or admin drafts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read published or admin drafts" ON public.radar_publications FOR SELECT TO authenticated USING (((status = 'published'::text) OR public.has_role(auth.uid(), 'admin'::public.app_role)));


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
-- Name: release_notes Visitors read published notes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Visitors read published notes" ON public.release_notes FOR SELECT TO anon USING ((status = 'published'::text));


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
-- Name: ai_account_blocks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_account_blocks ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_block_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_block_history ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_budget_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_budget_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_provider_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_provider_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_security_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_security_events ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_suggestions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_suggestions ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_usage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_usage_blocked; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_usage_blocked ENABLE ROW LEVEL SECURITY;

--
-- Name: api_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: api_keys api_keys_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY api_keys_admin_read ON public.api_keys FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: api_rate_limits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

--
-- Name: assessment_criteria; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.assessment_criteria ENABLE ROW LEVEL SECURITY;

--
-- Name: assessment_criteria assessment_criteria_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY assessment_criteria_read ON public.assessment_criteria FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'editor'::public.app_role) OR public.has_role(auth.uid(), 'viewer'::public.app_role)));


--
-- Name: assistant_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.assistant_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: decision_citations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.decision_citations ENABLE ROW LEVEL SECURITY;

--
-- Name: email_server_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_server_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: external_references; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.external_references ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_flag_events feature_event_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_event_admin_read ON public.feature_flag_events FOR SELECT TO authenticated USING (public.is_active_admin(auth.uid()));


--
-- Name: feature_flag_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feature_flag_events ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_flags; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_flags feature_flags_realtime_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_flags_realtime_read ON public.feature_flags FOR SELECT TO authenticated, anon USING (true);


--
-- Name: feature_registry; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feature_registry ENABLE ROW LEVEL SECURITY;

--
-- Name: feature_registry feature_registry_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_registry_read ON public.feature_registry FOR SELECT TO authenticated, anon USING (true);


--
-- Name: assessment_criteria feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.assessment_criteria AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('assessments'::text, auth.uid()));


--
-- Name: external_references feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.external_references AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('integrations_center'::text, auth.uid()));


--
-- Name: integration_connectors feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.integration_connectors AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('integrations_center'::text, auth.uid()));


--
-- Name: notifications feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.notifications AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('follows'::text, auth.uid()));


--
-- Name: request_assignments feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.request_assignments AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('requests'::text, auth.uid()));


--
-- Name: request_decisions feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.request_decisions AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('requests'::text, auth.uid()));


--
-- Name: tech_assessment_events feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.tech_assessment_events AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('assessments'::text, auth.uid()));


--
-- Name: tech_assessment_scores feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.tech_assessment_scores AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('assessments'::text, auth.uid()));


--
-- Name: tech_assessments feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.tech_assessments AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('assessments'::text, auth.uid()));


--
-- Name: technology_requests feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.technology_requests AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('requests'::text, auth.uid()));


--
-- Name: user_follows feature_service_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feature_service_read ON public.user_follows AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.feature_allowed('follows'::text, auth.uid()));


--
-- Name: governance_policy; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.governance_policy ENABLE ROW LEVEL SECURITY;

--
-- Name: integration_connectors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.integration_connectors ENABLE ROW LEVEL SECURITY;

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
-- Name: radar_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.radar_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: release_note_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.release_note_events ENABLE ROW LEVEL SECURITY;

--
-- Name: release_notes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.release_notes ENABLE ROW LEVEL SECURITY;

--
-- Name: release_notes_internal; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.release_notes_internal ENABLE ROW LEVEL SECURITY;

--
-- Name: request_assignments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: request_decisions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.request_decisions ENABLE ROW LEVEL SECURITY;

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
-- Name: team_webhook_queue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.team_webhook_queue ENABLE ROW LEVEL SECURITY;

--
-- Name: team_webhooks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.team_webhooks ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_assessment_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_assessment_events ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_assessment_events tech_assessment_events_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tech_assessment_events_read ON public.tech_assessment_events FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'editor'::public.app_role) OR public.has_role(auth.uid(), 'viewer'::public.app_role)));


--
-- Name: tech_assessment_scores; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_assessment_scores ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_assessment_scores tech_assessment_scores_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tech_assessment_scores_read ON public.tech_assessment_scores FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'editor'::public.app_role) OR public.has_role(auth.uid(), 'viewer'::public.app_role)));


--
-- Name: tech_assessments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tech_assessments ENABLE ROW LEVEL SECURITY;

--
-- Name: tech_assessments tech_assessments_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tech_assessments_read ON public.tech_assessments FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'editor'::public.app_role) OR public.has_role(auth.uid(), 'viewer'::public.app_role)));


--
-- Name: technology_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: technology_stewardship; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.technology_stewardship ENABLE ROW LEVEL SECURITY;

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

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION active_admin_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.active_admin_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.active_admin_ids() TO service_role;


--
-- Name: FUNCTION admin_activity_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_activity_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_activity_immutable() TO authenticated;
GRANT ALL ON FUNCTION public.admin_activity_immutable() TO service_role;


--
-- Name: FUNCTION admin_activity_no_truncate(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_activity_no_truncate() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_activity_no_truncate() TO authenticated;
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
-- Name: FUNCTION admin_list_users(_search text, _role text, _limit integer, _offset integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_list_users(_search text, _role text, _limit integer, _offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_list_users(_search text, _role text, _limit integer, _offset integer) TO authenticated;
GRANT ALL ON FUNCTION public.admin_list_users(_search text, _role text, _limit integer, _offset integer) TO service_role;


--
-- Name: FUNCTION ai_begin(_user uuid, _kind text, _key text, _input_chars integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer) TO authenticated;
GRANT ALL ON FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer) TO service_role;


--
-- Name: FUNCTION ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer) TO service_role;


--
-- Name: FUNCTION ai_begin_scheduled(_key text, _input_chars integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer) TO service_role;


--
-- Name: FUNCTION ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text) TO authenticated;
GRANT ALL ON FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text) TO service_role;


--
-- Name: FUNCTION ai_release_block(_user uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_release_block(_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_release_block(_user uuid) TO authenticated;
GRANT ALL ON FUNCTION public.ai_release_block(_user uuid) TO service_role;


--
-- Name: FUNCTION ai_save_budget(_s jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_save_budget(_s jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_save_budget(_s jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.ai_save_budget(_s jsonb) TO service_role;


--
-- Name: FUNCTION ai_security_record(_user uuid, _code text, _confidence text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ai_security_record(_user uuid, _code text, _confidence text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_security_record(_user uuid, _code text, _confidence text) TO service_role;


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
GRANT ALL ON FUNCTION public.assessment_events_immutable() TO authenticated;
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
-- Name: TABLE admin_credential_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.admin_credential_requests TO authenticated;
GRANT ALL ON TABLE public.admin_credential_requests TO service_role;


--
-- Name: FUNCTION credential_request_decide(_id uuid, _actor uuid, _approve boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.credential_request_decide(_id uuid, _actor uuid, _approve boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.credential_request_decide(_id uuid, _actor uuid, _approve boolean) TO service_role;


--
-- Name: FUNCTION decision_cite(_pub uuid, _item text, _kind text, _title text, _en text, _ar text, _adr text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.decision_cite(_pub uuid, _item text, _kind text, _title text, _en text, _ar text, _adr text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.decision_cite(_pub uuid, _item text, _kind text, _title text, _en text, _ar text, _adr text) TO authenticated;
GRANT ALL ON FUNCTION public.decision_cite(_pub uuid, _item text, _kind text, _title text, _en text, _ar text, _adr text) TO service_role;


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
-- Name: FUNCTION guard_last_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.guard_last_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.guard_last_admin() TO authenticated;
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
-- Name: FUNCTION ingest_radar_event(_kind text, _query text, _client text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ingest_radar_event(_kind text, _query text, _client text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ingest_radar_event(_kind text, _query text, _client text) TO service_role;


--
-- Name: FUNCTION integration_audit(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.integration_audit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.integration_audit() TO authenticated;
GRANT ALL ON FUNCTION public.integration_audit() TO service_role;


--
-- Name: FUNCTION integration_connectors_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.integration_connectors_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.integration_connectors_guard() TO authenticated;
GRANT ALL ON FUNCTION public.integration_connectors_guard() TO service_role;


--
-- Name: FUNCTION is_active_admin(_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_active_admin(_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_active_admin(_user_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_active_admin(_user_id uuid) TO service_role;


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
-- Name: FUNCTION log_client_signin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.log_client_signin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_client_signin() TO authenticated;
GRANT ALL ON FUNCTION public.log_client_signin() TO service_role;


--
-- Name: FUNCTION log_radar_change(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.log_radar_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_radar_change() TO authenticated;
GRANT ALL ON FUNCTION public.log_radar_change() TO service_role;


--
-- Name: FUNCTION log_role_change(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.log_role_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_role_change() TO authenticated;
GRANT ALL ON FUNCTION public.log_role_change() TO service_role;


--
-- Name: FUNCTION notifications_mark_read(_ids bigint[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notifications_mark_read(_ids bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notifications_mark_read(_ids bigint[]) TO authenticated;
GRANT ALL ON FUNCTION public.notifications_mark_read(_ids bigint[]) TO service_role;


--
-- Name: FUNCTION notify_enqueue(_key text, _kind text, _item text, _en text, _ar text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_enqueue(_key text, _kind text, _item text, _en text, _ar text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_enqueue(_key text, _kind text, _item text, _en text, _ar text) TO authenticated;
GRANT ALL ON FUNCTION public.notify_enqueue(_key text, _kind text, _item text, _en text, _ar text) TO service_role;


--
-- Name: TABLE notification_outbox; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.notification_outbox TO anon;
GRANT ALL ON TABLE public.notification_outbox TO authenticated;
GRANT ALL ON TABLE public.notification_outbox TO service_role;


--
-- Name: FUNCTION notify_fanout(_o public.notification_outbox); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_fanout(_o public.notification_outbox) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_fanout(_o public.notification_outbox) TO authenticated;
GRANT ALL ON FUNCTION public.notify_fanout(_o public.notification_outbox) TO service_role;


--
-- Name: FUNCTION notify_on_change_event(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_on_change_event() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_on_change_event() TO authenticated;
GRANT ALL ON FUNCTION public.notify_on_change_event() TO service_role;


--
-- Name: FUNCTION notify_on_publication(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_on_publication() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_on_publication() TO authenticated;
GRANT ALL ON FUNCTION public.notify_on_publication() TO service_role;


--
-- Name: FUNCTION notify_process(_o public.notification_outbox); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_process(_o public.notification_outbox) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_process(_o public.notification_outbox) TO service_role;


--
-- Name: FUNCTION notify_request_stage_change_f5(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.notify_request_stage_change_f5() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_request_stage_change_f5() TO authenticated;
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
GRANT ALL ON FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) TO authenticated;
GRANT ALL ON FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) TO service_role;


--
-- Name: FUNCTION operational_health(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.operational_health() FROM PUBLIC;
GRANT ALL ON FUNCTION public.operational_health() TO authenticated;
GRANT ALL ON FUNCTION public.operational_health() TO service_role;


--
-- Name: FUNCTION radar_change_events_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_change_events_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_change_events_immutable() TO authenticated;
GRANT ALL ON FUNCTION public.radar_change_events_immutable() TO service_role;


--
-- Name: FUNCTION radar_config_public(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_config_public() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_config_public() TO authenticated;
GRANT ALL ON FUNCTION public.radar_config_public() TO service_role;
GRANT ALL ON FUNCTION public.radar_config_public() TO anon;


--
-- Name: FUNCTION radar_create_draft(_title text, _release_date date, _changelog text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_create_draft(_title text, _release_date date, _changelog text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_create_draft(_title text, _release_date date, _changelog text) TO service_role;


--
-- Name: FUNCTION radar_current_publication_refresh(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_current_publication_refresh() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_current_publication_refresh() TO authenticated;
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
-- Name: FUNCTION radar_items_bump_revision(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_items_bump_revision() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_items_bump_revision() TO authenticated;
GRANT ALL ON FUNCTION public.radar_items_bump_revision() TO service_role;


--
-- Name: FUNCTION radar_items_record_event(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_items_record_event() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_items_record_event() TO authenticated;
GRANT ALL ON FUNCTION public.radar_items_record_event() TO service_role;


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
GRANT ALL ON FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text) TO authenticated;
GRANT ALL ON FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text) TO service_role;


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
GRANT ALL ON FUNCTION public.radar_publications_immutable() TO authenticated;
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
GRANT ALL ON FUNCTION public.radar_refresh_public() TO authenticated;
GRANT ALL ON FUNCTION public.radar_refresh_public() TO service_role;


--
-- Name: FUNCTION radar_relations_public(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.radar_relations_public() FROM PUBLIC;
GRANT ALL ON FUNCTION public.radar_relations_public() TO anon;
GRANT ALL ON FUNCTION public.radar_relations_public() TO authenticated;
GRANT ALL ON FUNCTION public.radar_relations_public() TO service_role;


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
-- Name: FUNCTION release_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.release_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.release_immutable() TO authenticated;
GRANT ALL ON FUNCTION public.release_immutable() TO service_role;


--
-- Name: FUNCTION release_note_act(_pub uuid, _action text, _p jsonb, _expected_revision integer, _comment text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.release_note_act(_pub uuid, _action text, _p jsonb, _expected_revision integer, _comment text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.release_note_act(_pub uuid, _action text, _p jsonb, _expected_revision integer, _comment text) TO service_role;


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
-- Name: FUNCTION request_decisions_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_decisions_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_decisions_immutable() TO authenticated;
GRANT ALL ON FUNCTION public.request_decisions_immutable() TO service_role;


--
-- Name: FUNCTION request_reply_authors(_request_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.request_reply_authors(_request_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_reply_authors(_request_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.request_reply_authors(_request_id uuid) TO service_role;


--
-- Name: FUNCTION review_complete(_item text, _note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_complete(_item text, _note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_complete(_item text, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.review_complete(_item text, _note text) TO service_role;


--
-- Name: FUNCTION review_cycle_set(_ring text, _criticality text, _days integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer) TO authenticated;
GRANT ALL ON FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer) TO service_role;


--
-- Name: FUNCTION review_events_append_only(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.review_events_append_only() FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_events_append_only() TO authenticated;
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
GRANT ALL ON FUNCTION public.review_technology_request(_id uuid, _decision text, _note text) TO authenticated;
GRANT ALL ON FUNCTION public.review_technology_request(_id uuid, _decision text, _note text) TO service_role;


--
-- Name: FUNCTION revoke_user_sessions(_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.revoke_user_sessions(_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.revoke_user_sessions(_user_id uuid) TO authenticated;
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
GRANT ALL ON FUNCTION public.saved_views_audit() TO authenticated;
GRANT ALL ON FUNCTION public.saved_views_audit() TO service_role;


--
-- Name: FUNCTION saved_views_touch(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.saved_views_touch() FROM PUBLIC;
GRANT ALL ON FUNCTION public.saved_views_touch() TO authenticated;
GRANT ALL ON FUNCTION public.saved_views_touch() TO service_role;


--
-- Name: FUNCTION security_compliance_overview(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.security_compliance_overview() FROM PUBLIC;
GRANT ALL ON FUNCTION public.security_compliance_overview() TO authenticated;
GRANT ALL ON FUNCTION public.security_compliance_overview() TO service_role;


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
GRANT ALL ON FUNCTION public.sync_radar_item_public() TO authenticated;
GRANT ALL ON FUNCTION public.sync_radar_item_public() TO service_role;


--
-- Name: FUNCTION team_webhook_enqueue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.team_webhook_enqueue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_webhook_enqueue() TO authenticated;
GRANT ALL ON FUNCTION public.team_webhook_enqueue() TO service_role;


--
-- Name: FUNCTION technology_request_apply(_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_request_apply(_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_request_apply(_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.technology_request_apply(_id uuid) TO service_role;


--
-- Name: FUNCTION technology_requests_defaults(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.technology_requests_defaults() FROM PUBLIC;
GRANT ALL ON FUNCTION public.technology_requests_defaults() TO authenticated;
GRANT ALL ON FUNCTION public.technology_requests_defaults() TO service_role;


--
-- Name: FUNCTION webhook_assessment_enqueue(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_assessment_enqueue() FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_assessment_enqueue() TO authenticated;
GRANT ALL ON FUNCTION public.webhook_assessment_enqueue() TO service_role;


--
-- Name: TABLE team_webhook_queue; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.team_webhook_queue TO authenticated;
GRANT ALL ON TABLE public.team_webhook_queue TO service_role;


--
-- Name: FUNCTION webhook_claim_batch(_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_claim_batch(_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_claim_batch(_limit integer) TO service_role;


--
-- Name: FUNCTION webhook_retry_dead(_queue_id bigint); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.webhook_retry_dead(_queue_id bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.webhook_retry_dead(_queue_id bigint) TO authenticated;
GRANT ALL ON FUNCTION public.webhook_retry_dead(_queue_id bigint) TO service_role;


--
-- Name: FUNCTION weekly_preference_feature_gate(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.weekly_preference_feature_gate() FROM PUBLIC;
GRANT ALL ON FUNCTION public.weekly_preference_feature_gate() TO service_role;


--
-- Name: TABLE admin_activity; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.admin_activity TO authenticated;
GRANT ALL ON TABLE public.admin_activity TO service_role;


--
-- Name: TABLE admin_bootstrap; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.admin_bootstrap TO service_role;


--
-- Name: TABLE admin_change_reviews; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.admin_change_reviews TO anon;
GRANT ALL ON TABLE public.admin_change_reviews TO authenticated;
GRANT ALL ON TABLE public.admin_change_reviews TO service_role;


--
-- Name: TABLE ai_account_blocks; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ai_account_blocks TO anon;
GRANT ALL ON TABLE public.ai_account_blocks TO authenticated;
GRANT ALL ON TABLE public.ai_account_blocks TO service_role;


--
-- Name: TABLE ai_block_history; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ai_block_history TO anon;
GRANT ALL ON TABLE public.ai_block_history TO authenticated;
GRANT ALL ON TABLE public.ai_block_history TO service_role;


--
-- Name: TABLE ai_budget_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_budget_settings TO authenticated;
GRANT ALL ON TABLE public.ai_budget_settings TO service_role;


--
-- Name: TABLE ai_provider_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ai_provider_settings TO service_role;


--
-- Name: TABLE ai_security_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ai_security_events TO anon;
GRANT ALL ON TABLE public.ai_security_events TO authenticated;
GRANT ALL ON TABLE public.ai_security_events TO service_role;


--
-- Name: TABLE ai_suggestions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ai_suggestions TO anon;
GRANT ALL ON TABLE public.ai_suggestions TO authenticated;
GRANT ALL ON TABLE public.ai_suggestions TO service_role;


--
-- Name: TABLE ai_usage; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ai_usage TO anon;
GRANT ALL ON TABLE public.ai_usage TO authenticated;
GRANT ALL ON TABLE public.ai_usage TO service_role;


--
-- Name: TABLE ai_usage_blocked; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ai_usage_blocked TO anon;
GRANT ALL ON TABLE public.ai_usage_blocked TO authenticated;
GRANT ALL ON TABLE public.ai_usage_blocked TO service_role;


--
-- Name: TABLE api_keys; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.api_keys TO anon;
GRANT ALL ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_keys TO service_role;


--
-- Name: TABLE api_rate_limits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.api_rate_limits TO authenticated;
GRANT ALL ON TABLE public.api_rate_limits TO service_role;


--
-- Name: TABLE assessment_criteria; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.assessment_criteria TO anon;
GRANT ALL ON TABLE public.assessment_criteria TO authenticated;
GRANT ALL ON TABLE public.assessment_criteria TO service_role;


--
-- Name: TABLE assistant_logs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.assistant_logs TO authenticated;
GRANT ALL ON TABLE public.assistant_logs TO service_role;


--
-- Name: TABLE decision_citations; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.decision_citations TO anon;
GRANT ALL ON TABLE public.decision_citations TO authenticated;
GRANT ALL ON TABLE public.decision_citations TO service_role;


--
-- Name: TABLE email_server_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.email_server_settings TO authenticated;
GRANT ALL ON TABLE public.email_server_settings TO service_role;


--
-- Name: TABLE external_references; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.external_references TO anon;
GRANT ALL ON TABLE public.external_references TO authenticated;
GRANT ALL ON TABLE public.external_references TO service_role;


--
-- Name: TABLE feature_flag_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.feature_flag_events TO service_role;
GRANT SELECT ON TABLE public.feature_flag_events TO authenticated;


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

GRANT ALL ON TABLE public.feature_flags_public TO service_role;
GRANT SELECT ON TABLE public.feature_flags_public TO anon;
GRANT SELECT ON TABLE public.feature_flags_public TO authenticated;


--
-- Name: TABLE feature_registry; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.feature_registry TO service_role;
GRANT SELECT ON TABLE public.feature_registry TO anon;
GRANT SELECT ON TABLE public.feature_registry TO authenticated;


--
-- Name: TABLE feature_registry_defaults; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.feature_registry_defaults TO service_role;


--
-- Name: TABLE governance_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.governance_policy TO anon;
GRANT ALL ON TABLE public.governance_policy TO authenticated;
GRANT ALL ON TABLE public.governance_policy TO service_role;


--
-- Name: TABLE integration_connectors; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.integration_connectors TO anon;
GRANT ALL ON TABLE public.integration_connectors TO authenticated;
GRANT ALL ON TABLE public.integration_connectors TO service_role;


--
-- Name: SEQUENCE notification_outbox_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.notification_outbox_id_seq TO anon;
GRANT ALL ON SEQUENCE public.notification_outbox_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.notification_outbox_id_seq TO service_role;


--
-- Name: TABLE notification_preferences; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.notification_preferences TO anon;
GRANT ALL ON TABLE public.notification_preferences TO authenticated;
GRANT ALL ON TABLE public.notification_preferences TO service_role;


--
-- Name: TABLE notifications; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.notifications TO anon;
GRANT ALL ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;


--
-- Name: SEQUENCE notifications_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.notifications_id_seq TO anon;
GRANT ALL ON SEQUENCE public.notifications_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.notifications_id_seq TO service_role;


--
-- Name: TABLE radar_analytics_salt; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_analytics_salt TO authenticated;
GRANT ALL ON TABLE public.radar_analytics_salt TO service_role;


--
-- Name: TABLE radar_change_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_change_events TO anon;
GRANT ALL ON TABLE public.radar_change_events TO authenticated;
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

GRANT REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_config TO anon;
GRANT ALL ON TABLE public.radar_config TO authenticated;
GRANT ALL ON TABLE public.radar_config TO service_role;


--
-- Name: TABLE radar_current_publication; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_current_publication TO anon;
GRANT ALL ON TABLE public.radar_current_publication TO authenticated;
GRANT ALL ON TABLE public.radar_current_publication TO service_role;


--
-- Name: TABLE radar_event_daily; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_event_daily TO anon;
GRANT ALL ON TABLE public.radar_event_daily TO authenticated;
GRANT ALL ON TABLE public.radar_event_daily TO service_role;


--
-- Name: TABLE radar_event_hourly; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_event_hourly TO authenticated;
GRANT ALL ON TABLE public.radar_event_hourly TO service_role;


--
-- Name: TABLE radar_event_limits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_event_limits TO authenticated;
GRANT ALL ON TABLE public.radar_event_limits TO service_role;


--
-- Name: TABLE radar_event_visitors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_event_visitors TO authenticated;
GRANT ALL ON TABLE public.radar_event_visitors TO service_role;


--
-- Name: TABLE radar_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_events TO anon;
GRANT ALL ON TABLE public.radar_events TO authenticated;
GRANT ALL ON TABLE public.radar_events TO service_role;


--
-- Name: TABLE radar_item_daily; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_item_daily TO authenticated;
GRANT ALL ON TABLE public.radar_item_daily TO service_role;


--
-- Name: TABLE radar_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_items TO authenticated;
GRANT ALL ON TABLE public.radar_items TO service_role;


--
-- Name: TABLE radar_items_public; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_items_public TO anon;
GRANT ALL ON TABLE public.radar_items_public TO authenticated;
GRANT ALL ON TABLE public.radar_items_public TO service_role;


--
-- Name: TABLE radar_publication_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_publication_items TO anon;
GRANT ALL ON TABLE public.radar_publication_items TO authenticated;
GRANT ALL ON TABLE public.radar_publication_items TO service_role;


--
-- Name: TABLE radar_publications; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_publications TO anon;
GRANT ALL ON TABLE public.radar_publications TO authenticated;
GRANT ALL ON TABLE public.radar_publications TO service_role;


--
-- Name: TABLE radar_publish_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_publish_policy TO anon;
GRANT ALL ON TABLE public.radar_publish_policy TO authenticated;
GRANT ALL ON TABLE public.radar_publish_policy TO service_role;


--
-- Name: TABLE radar_replace_ops; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.radar_replace_ops TO authenticated;
GRANT ALL ON TABLE public.radar_replace_ops TO service_role;


--
-- Name: TABLE radar_snapshots; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.radar_snapshots TO anon;
GRANT ALL ON TABLE public.radar_snapshots TO authenticated;
GRANT ALL ON TABLE public.radar_snapshots TO service_role;


--
-- Name: TABLE release_note_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.release_note_events TO anon;
GRANT ALL ON TABLE public.release_note_events TO authenticated;
GRANT ALL ON TABLE public.release_note_events TO service_role;


--
-- Name: SEQUENCE release_note_events_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.release_note_events_id_seq TO anon;
GRANT ALL ON SEQUENCE public.release_note_events_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.release_note_events_id_seq TO service_role;


--
-- Name: TABLE release_notes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.release_notes TO anon;
GRANT ALL ON TABLE public.release_notes TO authenticated;
GRANT ALL ON TABLE public.release_notes TO service_role;


--
-- Name: TABLE release_notes_internal; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.release_notes_internal TO anon;
GRANT ALL ON TABLE public.release_notes_internal TO authenticated;
GRANT ALL ON TABLE public.release_notes_internal TO service_role;


--
-- Name: TABLE request_assignments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.request_assignments TO anon;
GRANT ALL ON TABLE public.request_assignments TO authenticated;
GRANT ALL ON TABLE public.request_assignments TO service_role;


--
-- Name: TABLE request_decisions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.request_decisions TO anon;
GRANT ALL ON TABLE public.request_decisions TO authenticated;
GRANT ALL ON TABLE public.request_decisions TO service_role;


--
-- Name: SEQUENCE request_decisions_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.request_decisions_id_seq TO anon;
GRANT ALL ON SEQUENCE public.request_decisions_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.request_decisions_id_seq TO service_role;


--
-- Name: TABLE review_cycle_policy; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.review_cycle_policy TO anon;
GRANT ALL ON TABLE public.review_cycle_policy TO authenticated;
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

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.review_events TO anon;
GRANT ALL ON TABLE public.review_events TO authenticated;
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

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.saved_views TO anon;
GRANT ALL ON TABLE public.saved_views TO authenticated;
GRANT ALL ON TABLE public.saved_views TO service_role;


--
-- Name: SEQUENCE team_webhook_queue_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.team_webhook_queue_id_seq TO anon;
GRANT ALL ON SEQUENCE public.team_webhook_queue_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.team_webhook_queue_id_seq TO service_role;


--
-- Name: TABLE team_webhooks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.team_webhooks TO authenticated;
GRANT ALL ON TABLE public.team_webhooks TO service_role;


--
-- Name: TABLE tech_assessment_events; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tech_assessment_events TO anon;
GRANT ALL ON TABLE public.tech_assessment_events TO authenticated;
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

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tech_assessment_scores TO anon;
GRANT ALL ON TABLE public.tech_assessment_scores TO authenticated;
GRANT ALL ON TABLE public.tech_assessment_scores TO service_role;


--
-- Name: TABLE tech_assessments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tech_assessments TO anon;
GRANT ALL ON TABLE public.tech_assessments TO authenticated;
GRANT ALL ON TABLE public.tech_assessments TO service_role;


--
-- Name: TABLE technology_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.technology_requests TO authenticated;
GRANT ALL ON TABLE public.technology_requests TO service_role;


--
-- Name: TABLE technology_stewardship; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.technology_stewardship TO anon;
GRANT ALL ON TABLE public.technology_stewardship TO authenticated;
GRANT ALL ON TABLE public.technology_stewardship TO service_role;


--
-- Name: TABLE user_follows; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_follows TO authenticated;
GRANT ALL ON TABLE public.user_follows TO service_role;


--
-- Name: TABLE user_roles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.user_roles TO authenticated;
GRANT ALL ON TABLE public.user_roles TO service_role;


--
-- Name: TABLE webhook_channels; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.webhook_channels TO authenticated;
GRANT ALL ON TABLE public.webhook_channels TO service_role;


--
-- Name: TABLE webhook_deliveries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.webhook_deliveries TO authenticated;
GRANT ALL ON TABLE public.webhook_deliveries TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--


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
COMMENT ON COLUMN public.governance_policy.quorum IS 'DEPRECATED: committee review retired Oct 2026';CREATE TABLE public.editor_quadrants (
  user_id uuid NOT NULL,
  quadrant text NOT NULL,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quadrant)
);
GRANT SELECT ON public.editor_quadrants TO authenticated;
GRANT ALL ON public.editor_quadrants TO service_role;
ALTER TABLE public.editor_quadrants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own or admin can read quadrant scope" ON public.editor_quadrants
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_active_admin(auth.uid()));

-- Admins edit everything. An editor with no assigned quadrants keeps access to all quadrants;
-- once quadrants are assigned, the editor may only add/edit/move/delete inside them.
CREATE OR REPLACE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_role(_uid, 'admin')
      OR NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid AND quadrant = _quadrant);
$$;
REVOKE ALL ON FUNCTION public.can_edit_quadrant(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_quadrant(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.radar_items_quadrant_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
CREATE TRIGGER radar_items_quadrant_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.radar_items
  FOR EACH ROW EXECUTE FUNCTION public.radar_items_quadrant_guard();

CREATE OR REPLACE FUNCTION public.editor_quadrants_set(_user uuid, _quadrants text[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
REVOKE ALL ON FUNCTION public.editor_quadrants_set(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editor_quadrants_set(uuid, text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.radar_items_quadrant_guard() FROM PUBLIC, anon, authenticated;REVOKE ALL ON public.editor_quadrants FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.editor_quadrants FROM authenticated;
GRANT SELECT ON public.editor_quadrants TO authenticated;
-- AI lifecycle permissions and public safe-limit projection (0037).
REVOKE ALL ON FUNCTION public.ai_begin(uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin(uuid,text,text,integer) TO service_role;
REVOKE ALL ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) TO service_role;
REVOKE ALL ON TABLE public.ai_usage, public.ai_usage_blocked, public.ai_budget_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ai_usage, public.ai_usage_blocked TO authenticated;
GRANT ALL ON TABLE public.ai_usage, public.ai_usage_blocked, public.ai_budget_settings TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_usage_policy()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object('user_per_minute',user_per_minute,'user_daily',user_daily,'user_monthly',user_monthly,
    'org_daily',org_daily,'org_monthly',org_monthly,'org_monthly_usd',org_monthly_usd,
    'user_concurrent',user_concurrent,'org_concurrent',org_concurrent,'max_input_chars',max_input_chars,
    'max_output_tokens',max_output_tokens,'timeout_ms',timeout_ms,'breaker_failures',breaker_failures,
    'breaker_cooldown_s',breaker_cooldown_s,'log_prompts',log_prompts)
  FROM public.ai_budget_settings WHERE id=1
$function$;
REVOKE ALL ON FUNCTION public.ai_usage_policy() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_usage_policy() TO anon, authenticated, service_role;
-- Governance committee (0055).
-- Governance committee module (feature `governance_committee`). Reads via RLS for
-- admins + committee managers only; every write goes through definer functions.

-- Registry: add the new switch (default on).
CREATE OR REPLACE VIEW public.feature_registry_defaults AS
SELECT v.key, v.core, true AS default_on, v.depends_on, v.depends_on_any
FROM (VALUES
 ('radar_home',true,'{}'::text[],'{}'::text[]),('tech_detail',true,'{}','{}'),
 ('technologies_list',false,'{}','{}'),('sections',false,'{}','{}'),('search_palette',false,'{}','{}'),
 ('compare',false,'{}','{}'),('inspector',false,'{}','{}'),('follows',false,'{}','{}'),
 ('history',false,'{}','{}'),('timeline',false,'{}','{}'),('decision_links',false,'{}','{}'),
 ('trends',false,'{}','{}'),('requests',false,'{}','{}'),('assessments',false,'{}','{}'),
 ('reviews',false,'{}','{}'),('dashboard',false,'{}','{}'),('dependencies',false,'{}','{}'),
 ('governance_center',true,'{}','{}'),('ai',false,'{}','{}'),('ai_assistant',false,'{ai}','{}'),
 ('ai_analyst',false,'{ai}','{}'),('ai_monthly_review',false,'{ai}','{}'),('ai_classify',false,'{ai}','{}'),
 ('ai_insights',false,'{ai}','{}'),
 ('excel_import',false,'{}','{}'),('git_sync',false,'{}','{}'),('reports_activity',false,'{}','{}'),
 ('appearance',true,'{}','{}'),('backups',true,'{}','{}'),('public_api',false,'{}','{}'),
 ('public_export_feed',false,'{}','{}'),('embed',false,'{}','{}'),('integrations_center',false,'{}','{}'),
 ('webhooks',false,'{}','{}'),('adr_viewer',false,'{}','{}'),('sso',false,'{}','{}'),
 ('api_keys',false,'{}','{public_api,git_sync}'),('weekly_digest',false,'{follows}','{}'),
 ('qr_share',false,'{}','{}'),('print_pdf',false,'{}','{}'),('intro_video',false,'{}','{}'),
 ('help_booklet',false,'{}','{}'),('visitor_analytics',false,'{}','{}'),
 ('discussion',false,'{}','{}'),('team_usage',false,'{}','{}'),
 ('saved_views',false,'{dashboard}','{}'),('governance_committee',false,'{}','{}')
) v(key, core, depends_on, depends_on_any);

INSERT INTO public.feature_registry (key, core, default_on, depends_on, depends_on_any)
SELECT key, core, default_on, depends_on, depends_on_any FROM public.feature_registry_defaults
WHERE key = 'governance_committee' ON CONFLICT (key) DO NOTHING;

-- Tables
CREATE TABLE public.committee_managers (
  user_id uuid PRIMARY KEY,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.committee_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  job_title text NOT NULL DEFAULT '' CHECK (length(job_title) <= 120),
  email text NOT NULL CHECK (length(email) <= 254 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE UNIQUE INDEX committee_members_email_uq ON public.committee_members (lower(email));
CREATE TABLE public.committee_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  cadence text NOT NULL DEFAULT 'quarterly' CHECK (cadence IN ('quarterly','semiannual')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.committee_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE public.committee_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  meets_at timestamptz NOT NULL,
  location text NOT NULL DEFAULT '' CHECK (length(location) <= 300),
  period_label text NOT NULL DEFAULT '' CHECK (length(period_label) <= 40),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','held','finalized')),
  summary text NOT NULL DEFAULT '' CHECK (length(summary) <= 4000),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  finalized_by uuid
);
CREATE TABLE public.committee_attendance (
  meeting_id uuid NOT NULL REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.committee_members(id),
  status text NOT NULL CHECK (status IN ('present','absent','apologised')),
  PRIMARY KEY (meeting_id, member_id)
);
CREATE TABLE public.committee_agenda_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  sort integer NOT NULL DEFAULT 0,
  source_kind text NOT NULL CHECK (source_kind IN ('radar','request','ai','new')),
  source_ref text,
  item_id text,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  source_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision text CHECK (decision IN ('add','remove','move','no_change','defer')),
  target_quadrant text,
  from_ring text,
  to_ring text,
  rationale text NOT NULL DEFAULT '' CHECK (length(rationale) <= 2000),
  vote_note text NOT NULL DEFAULT '' CHECK (length(vote_note) <= 500),
  decided_by uuid,
  decided_at timestamptz,
  applied_change_event_id bigint,
  applied_at timestamptz,
  applied_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX committee_agenda_meeting_idx ON public.committee_agenda_items (meeting_id, sort);
CREATE TABLE public.committee_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.committee_meetings(id) ON DELETE CASCADE,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 500),
  owner_member_id uuid REFERENCES public.committee_members(id),
  owner_name text NOT NULL DEFAULT '' CHECK (length(owner_name) <= 120),
  due_date date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX committee_actions_meeting_idx ON public.committee_actions (meeting_id);

-- Grants: read-only for signed-in users (RLS narrows to managers); no direct writes.
REVOKE ALL ON public.committee_managers, public.committee_members, public.committee_settings,
  public.committee_meetings, public.committee_attendance, public.committee_agenda_items,
  public.committee_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.committee_managers, public.committee_members, public.committee_settings,
  public.committee_meetings, public.committee_attendance, public.committee_agenda_items,
  public.committee_actions TO authenticated;
GRANT ALL ON public.committee_managers, public.committee_members, public.committee_settings,
  public.committee_meetings, public.committee_attendance, public.committee_agenda_items,
  public.committee_actions TO service_role;

ALTER TABLE public.committee_managers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_agenda_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.committee_actions ENABLE ROW LEVEL SECURITY;

-- Access helpers (about the caller only).
CREATE FUNCTION public.committee_is_manager(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT _uid IS NOT NULL AND (public.is_active_admin(_uid) OR EXISTS (
    SELECT 1 FROM public.committee_managers m JOIN auth.users u ON u.id = m.user_id
    WHERE m.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now())))
$$;
REVOKE ALL ON FUNCTION public.committee_is_manager(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_is_manager(uuid) TO service_role;

CREATE FUNCTION public.committee_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('governance_committee', auth.uid())
    AND public.committee_is_manager(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.committee_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.committee_access() TO authenticated, service_role;

CREATE FUNCTION public.committee_require() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('governance_committee', auth.uid());
  IF NOT public.committee_is_manager(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.committee_require() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_require() TO service_role;

CREATE FUNCTION public.committee_audit(_action text, _target text, _details text, _outcome text DEFAULT 'success') RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), left(_action, 80),
    left(_target, 200), left(_details, 500), 'database', _outcome)
$$;
REVOKE ALL ON FUNCTION public.committee_audit(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_audit(text, text, text, text) TO service_role;

-- RLS
CREATE POLICY "Admins and self read committee managers" ON public.committee_managers
  FOR SELECT TO authenticated USING (public.committee_access() AND (user_id = auth.uid() OR public.is_active_admin(auth.uid())));
CREATE POLICY "Committee reads members" ON public.committee_members FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads settings" ON public.committee_settings FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads meetings" ON public.committee_meetings FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads attendance" ON public.committee_attendance FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads agenda" ON public.committee_agenda_items FOR SELECT TO authenticated USING (public.committee_access());
CREATE POLICY "Committee reads actions" ON public.committee_actions FOR SELECT TO authenticated USING (public.committee_access());

-- Feature switch blocks every write, including service-role writes.
CREATE TRIGGER committee_managers_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_managers FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_members_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_members FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_settings_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_settings FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_meetings_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_attendance_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_attendance FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_agenda_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_agenda_items FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');
CREATE TRIGGER committee_actions_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.committee_actions FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('governance_committee');

-- Finalized meetings are immutable (only the apply-to-radar record may be added later).
CREATE FUNCTION public.committee_finalized_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _mid uuid; _skip text[] := ARRAY['applied_change_event_id','applied_at','applied_by','item_id'];
BEGIN
  IF TG_TABLE_NAME = 'committee_meetings' THEN
    IF OLD.status = 'finalized' THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  _mid := CASE WHEN TG_OP = 'DELETE' THEN OLD.meeting_id ELSE NEW.meeting_id END;
  IF EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _mid AND status = 'finalized')
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = OLD.meeting_id AND status = 'finalized')) THEN
    IF TG_TABLE_NAME = 'committee_agenda_items' AND TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - _skip) = (to_jsonb(OLD) - _skip) THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'meeting_finalized';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.committee_finalized_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER committee_meetings_lock BEFORE UPDATE OR DELETE ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();
CREATE TRIGGER committee_attendance_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_attendance FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();
CREATE TRIGGER committee_agenda_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_agenda_items FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();
CREATE TRIGGER committee_actions_lock BEFORE INSERT OR UPDATE OR DELETE ON public.committee_actions FOR EACH ROW EXECUTE FUNCTION public.committee_finalized_guard();

-- Admin-only grant of the capability.
CREATE FUNCTION public.committee_manager_set(_user uuid, _grant boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('governance_committee', auth.uid());
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) THEN RAISE EXCEPTION 'user_not_found'; END IF;
  IF _grant THEN
    INSERT INTO public.committee_managers(user_id, granted_by) VALUES (_user, auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.committee_managers WHERE user_id = _user;
  END IF;
  PERFORM public.committee_audit(CASE WHEN _grant THEN 'committee.manager_granted' ELSE 'committee.manager_revoked' END, _user::text, NULL);
END $$;

CREATE FUNCTION public.committee_managers_list() RETURNS TABLE(user_id uuid, email text, granted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT m.user_id, u.email::text, m.granted_at FROM public.committee_managers m
    JOIN auth.users u ON u.id = m.user_id ORDER BY u.email;
END $$;

CREATE FUNCTION public.committee_member_save(_id uuid, _full_name text, _job_title text, _email text, _active boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_email), '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF coalesce(btrim(_full_name), '') = '' THEN RAISE EXCEPTION 'name_required'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_members WHERE lower(email) = lower(btrim(_email)) AND id IS DISTINCT FROM _id) THEN RAISE EXCEPTION 'email_in_use'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_members(full_name, job_title, email, active, updated_by)
    VALUES (btrim(_full_name), btrim(coalesce(_job_title, '')), btrim(_email), coalesce(_active, true), auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_members SET full_name = btrim(_full_name), job_title = btrim(coalesce(_job_title, '')),
      email = btrim(_email), active = coalesce(_active, true), updated_at = now(), updated_by = auth.uid()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.member_saved', _r::text, NULL);
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_settings_save(_cadence text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _cadence NOT IN ('quarterly','semiannual') THEN RAISE EXCEPTION 'invalid_cadence'; END IF;
  INSERT INTO public.committee_settings(id, cadence, updated_by) VALUES (1, _cadence, auth.uid())
  ON CONFLICT (id) DO UPDATE SET cadence = EXCLUDED.cadence, updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.settings_saved', 'cadence', _cadence);
END $$;

CREATE FUNCTION public.committee_meeting_save(_id uuid, _title text, _meets_at timestamptz, _location text, _period text, _summary text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_title), '') = '' OR _meets_at IS NULL THEN RAISE EXCEPTION 'title_and_date_required'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_meetings(title, meets_at, location, period_label, summary, created_by)
    VALUES (btrim(_title), _meets_at, btrim(coalesce(_location, '')), btrim(coalesce(_period, '')), coalesce(_summary, ''), auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_meetings SET title = btrim(_title), meets_at = _meets_at, location = btrim(coalesce(_location, '')),
      period_label = btrim(coalesce(_period, '')), summary = coalesce(_summary, ''), updated_at = now()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.meeting_saved', _r::text, NULL);
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_meeting_set_status(_id uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cur text;
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _cur FROM public.committee_meetings WHERE id = _id FOR UPDATE;
  IF _cur IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF NOT ((_cur = 'draft' AND _status = 'held') OR (_cur = 'held' AND _status IN ('draft','finalized'))) THEN
    RAISE EXCEPTION 'invalid_status_change';
  END IF;
  IF _status = 'finalized' AND EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id AND decision IS NULL) THEN
    RAISE EXCEPTION 'undecided_agenda_items';
  END IF;
  UPDATE public.committee_meetings SET status = _status, updated_at = now(),
    finalized_at = CASE WHEN _status = 'finalized' THEN now() END,
    finalized_by = CASE WHEN _status = 'finalized' THEN auth.uid() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_' || _status, _id::text, NULL);
END $$;

CREATE FUNCTION public.committee_meeting_delete(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _id AND status = 'draft') THEN RAISE EXCEPTION 'only_draft_meetings_can_be_deleted'; END IF;
  DELETE FROM public.committee_meetings WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_deleted', _id::text, NULL);
END $$;

CREATE FUNCTION public.committee_attendance_set(_meeting uuid, _member uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL THEN
    DELETE FROM public.committee_attendance WHERE meeting_id = _meeting AND member_id = _member;
  ELSE
    IF _status NOT IN ('present','absent','apologised') THEN RAISE EXCEPTION 'invalid_status'; END IF;
    INSERT INTO public.committee_attendance(meeting_id, member_id, status) VALUES (_meeting, _member, _status)
    ON CONFLICT (meeting_id, member_id) DO UPDATE SET status = EXCLUDED.status;
  END IF;
END $$;

-- Read-only sources for the agenda builder (radar items, open requests, latest English AI drafts).
CREATE FUNCTION public.committee_agenda_sources() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  RETURN jsonb_build_object(
    'requestsEnabled', public.feature_allowed('requests', auth.uid()),
    'aiEnabled', public.feature_allowed('ai_monthly_review', auth.uid()),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.data->>'name', 'ring', i.data->>'ring',
       'quadrant', i.data->>'quadrant', 'revision', i.revision) ORDER BY lower(i.data->>'name')) FROM public.radar_items i), '[]'),
    'requests', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'title', coalesce(r.payload->>'name', r.kind), 'kind', r.kind,
       'status', r.status, 'itemId', r.item_id, 'ring', r.payload->>'ring', 'quadrant', r.payload->>'quadrant') ORDER BY r.created_at DESC)
       FROM public.technology_requests r WHERE public.feature_allowed('requests', auth.uid()) AND (r.status IN ('pending','needs_info') OR (r.status = 'approved' AND r.published_at IS NULL))), '[]'),
    'ai', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'period', s.period,
       'entries', CASE WHEN s.kind = 'monthly_candidates' THEN coalesce(s.content->'candidates', '[]') ELSE
         coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(coalesce(s.content->'reviews', '[]')) e WHERE e->>'action' = 'move'), '[]') END))
       FROM (SELECT DISTINCT ON (kind) * FROM public.ai_suggestions WHERE public.feature_allowed('ai_monthly_review', auth.uid()) AND lang = 'en' AND kind IN ('monthly_candidates','monthly_ring_review')
             ORDER BY kind, created_at DESC) s), '[]'));
END $$;

CREATE FUNCTION public.committee_agenda_add(_meeting uuid, _kind text, _ref text, _entry integer, _title text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid; _title_t text; _item text; _snap jsonb; _row record; _e jsonb;
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _kind = 'radar' THEN
    SELECT id, data, revision INTO _row FROM public.radar_items WHERE id = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := _row.data->>'name'; _item := _row.id;
    _snap := jsonb_build_object('name', _row.data->>'name', 'ring', _row.data->>'ring', 'quadrant', _row.data->>'quadrant', 'revision', _row.revision);
  ELSIF _kind = 'request' THEN
    SELECT id, kind, status, item_id, payload INTO _row FROM public.technology_requests WHERE id::text = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := coalesce(_row.payload->>'name', _row.kind); _item := _row.item_id;
    _snap := jsonb_build_object('kind', _row.kind, 'status', _row.status, 'ring', _row.payload->>'ring', 'quadrant', _row.payload->>'quadrant');
  ELSIF _kind = 'ai' THEN
    SELECT id, kind, period, content INTO _row FROM public.ai_suggestions WHERE id::text = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _e := CASE WHEN _row.kind = 'monthly_candidates' THEN _row.content->'candidates' ELSE _row.content->'reviews' END -> coalesce(_entry, -1);
    IF _e IS NULL THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := _e->>'name';
    IF _row.kind = 'monthly_ring_review' AND EXISTS (SELECT 1 FROM public.radar_items WHERE id = _e->>'ref') THEN _item := _e->>'ref'; END IF;
    _snap := jsonb_build_object('suggestionKind', _row.kind, 'period', _row.period, 'entry', _entry,
      'quadrant', _e->>'quadrant', 'ring', coalesce(_e->>'ring', _e->>'current'), 'suggestedRing', _e->>'suggested', 'reason', left(_e->>'reason', 500));
  ELSIF _kind = 'new' THEN
    _title_t := btrim(coalesce(_title, '')); _snap := '{}'::jsonb;
  ELSE RAISE EXCEPTION 'invalid_source'; END IF;
  IF coalesce(btrim(_title_t), '') = '' THEN RAISE EXCEPTION 'title_required'; END IF;
  INSERT INTO public.committee_agenda_items(meeting_id, sort, source_kind, source_ref, item_id, title, source_snapshot)
  VALUES (_meeting, coalesce((SELECT max(sort) + 1 FROM public.committee_agenda_items WHERE meeting_id = _meeting), 0),
    _kind, CASE WHEN _kind = 'new' THEN NULL ELSE _ref END, _item, left(btrim(_title_t), 160), _snap) RETURNING id INTO _r;
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_agenda_remove(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _id AND applied_at IS NOT NULL) THEN RAISE EXCEPTION 'already_applied'; END IF;
  DELETE FROM public.committee_agenda_items WHERE id = _id;
END $$;

CREATE FUNCTION public.committee_decision_save(_id uuid, _decision text, _quadrant text, _to_ring text, _rationale text, _vote_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _cur jsonb; _cats jsonb; _from text;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  IF _decision IS NOT NULL AND length(btrim(coalesce(_rationale, ''))) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF _decision = 'add' THEN
    IF _a.item_id IS NOT NULL THEN RAISE EXCEPTION 'already_on_radar'; END IF;
    SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_cats, '[]')) c WHERE c->>'id' = _quadrant) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
    IF public.ring_rank(_to_ring) IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _decision IN ('move','remove') THEN
    SELECT data INTO _cur FROM public.radar_items WHERE id = _a.item_id;
    IF _cur IS NULL THEN RAISE EXCEPTION 'not_on_radar'; END IF;
    _from := _cur->>'ring';
    IF _decision = 'move' AND (public.ring_rank(_to_ring) IS NULL OR _to_ring = _from) THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _decision IS NOT NULL AND _decision NOT IN ('no_change','defer') THEN
    RAISE EXCEPTION 'invalid_decision';
  END IF;
  UPDATE public.committee_agenda_items SET decision = _decision,
    target_quadrant = CASE WHEN _decision = 'add' THEN _quadrant END,
    from_ring = CASE WHEN _decision IN ('move','remove') THEN _from END,
    to_ring = CASE WHEN _decision IN ('add','move') THEN _to_ring END,
    rationale = btrim(coalesce(_rationale, '')), vote_note = btrim(coalesce(_vote_note, '')),
    decided_by = CASE WHEN _decision IS NULL THEN NULL ELSE auth.uid() END,
    decided_at = CASE WHEN _decision IS NULL THEN NULL ELSE now() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_saved', _id::text, coalesce(_decision, 'cleared'));
END $$;

-- Explicit apply through the existing radar write path (revision, reason, quadrant scope, publish policy).
CREATE FUNCTION public.committee_apply_decision(_id uuid, _expected_revision integer) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _a public.committee_agenda_items; _m public.committee_meetings; _cur public.radar_items;
  _reason text; _res jsonb; _item text; _ev bigint; _slug text;
BEGIN
  PERFORM public.committee_require();
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  IF _a.decision IS NULL OR _a.decision NOT IN ('add','move','remove') THEN RAISE EXCEPTION 'nothing_to_apply'; END IF;
  SELECT * INTO _m FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _m.status = 'draft' THEN RAISE EXCEPTION 'meeting_not_held'; END IF;
  _reason := left(format('Committee: %s%s, decision %s: %s', _m.title,
    CASE WHEN _m.period_label <> '' THEN ' (' || _m.period_label || ')' ELSE '' END, left(_a.id::text, 8), _a.rationale), 300);
  IF _a.decision = 'add' THEN
    IF NOT public.can_edit_quadrant(auth.uid(), _a.target_quadrant) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _slug := trim(both '-' from regexp_replace(lower(_a.title), '[^a-z0-9]+', '-', 'g'));
    _item := left(coalesce(nullif(_slug, ''), 'tech'), 100) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
    _res := public.radar_mutate_item('create', jsonb_build_object('id', _item, 'name', _a.title, 'nameAr', '',
      'quadrant', _a.target_quadrant, 'ring', _a.to_ring, 'tags', '[]'::jsonb, 'description', '', 'descriptionAr', '',
      'rationale', _a.rationale, 'rationaleAr', ''), NULL, _reason, 'manage');
  ELSE
    SELECT * INTO _cur FROM public.radar_items WHERE id = _a.item_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_on_radar'; END IF;
    IF NOT public.can_edit_quadrant(auth.uid(), _cur.data->>'quadrant') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _item := _cur.id;
    IF _a.decision = 'move' THEN
      IF (_cur.data->>'ring') IS DISTINCT FROM _a.from_ring THEN RAISE EXCEPTION 'ring_changed_since_decision'; END IF;
      _res := public.radar_mutate_item('update', _cur.data || jsonb_build_object('id', _cur.id, 'ring', _a.to_ring), _expected_revision, _reason, 'manage');
    ELSE
      _res := public.radar_mutate_item('delete', jsonb_build_object('id', _item), _expected_revision, _reason, 'manage');
    END IF;
  END IF;
  SELECT id INTO _ev FROM public.radar_change_events WHERE item_id = _item ORDER BY id DESC LIMIT 1;
  UPDATE public.committee_agenda_items SET applied_change_event_id = _ev, applied_at = now(), applied_by = auth.uid(),
    item_id = _item WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_applied', _id::text, _a.decision || ' ' || _item || ' event ' || coalesce(_ev::text, '-'));
  RETURN _ev;
END $$;

CREATE FUNCTION public.committee_action_save(_id uuid, _meeting uuid, _description text, _owner_member uuid, _owner_name text, _due date, _status text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_description), '') = '' THEN RAISE EXCEPTION 'description_required'; END IF;
  IF coalesce(_status, 'open') NOT IN ('open','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_actions(meeting_id, description, owner_member_id, owner_name, due_date, status)
    VALUES (_meeting, btrim(_description), _owner_member, btrim(coalesce(_owner_name, '')), _due, coalesce(_status, 'open')) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_actions SET description = btrim(_description), owner_member_id = _owner_member,
      owner_name = btrim(coalesce(_owner_name, '')), due_date = _due, status = coalesce(_status, 'open')
    WHERE id = _id AND meeting_id = _meeting RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  RETURN _r;
END $$;

CREATE FUNCTION public.committee_action_remove(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  DELETE FROM public.committee_actions WHERE id = _id;
END $$;

-- MoM email: rate-limited begin (returns attendee rows), and an audited finish record.
CREATE FUNCTION public.committee_mom_send_begin(_meeting uuid) RETURNS TABLE(member_id uuid, full_name text, email text, active boolean, attendance text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF (SELECT status FROM public.committee_meetings WHERE id = _meeting) <> 'finalized' THEN RAISE EXCEPTION 'meeting_not_finalized'; END IF;
  IF (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND target = _meeting::text
      AND created_at > now() - interval '1 hour') >= 3
     OR (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND user_id = auth.uid()
      AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;
  PERFORM public.committee_audit('committee.mom_send', _meeting::text, 'started');
  RETURN QUERY SELECT m.id, m.full_name, m.email, m.active, a.status FROM public.committee_attendance a
    JOIN public.committee_members m ON m.id = a.member_id WHERE a.meeting_id = _meeting;
END $$;

CREATE FUNCTION public.committee_mom_send_finish(_meeting uuid, _recipients integer, _ok boolean, _code text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.committee_require();
  PERFORM public.committee_audit('committee.mom_sent', _meeting::text,
    format('recipients=%s code=%s', greatest(coalesce(_recipients, 0), 0), left(regexp_replace(coalesce(_code, ''), '[^A-Za-z0-9_.-]', '', 'g'), 40)),
    CASE WHEN _ok THEN 'success' ELSE 'failed' END);
END $$;

-- EXECUTE private by default; client RPCs granted explicitly.
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.committee_manager_set(uuid, boolean)', 'public.committee_managers_list()',
    'public.committee_member_save(uuid, text, text, text, boolean)', 'public.committee_settings_save(text)',
    'public.committee_meeting_save(uuid, text, timestamptz, text, text, text)', 'public.committee_meeting_set_status(uuid, text)',
    'public.committee_meeting_delete(uuid)', 'public.committee_attendance_set(uuid, uuid, text)',
    'public.committee_agenda_sources()', 'public.committee_agenda_add(uuid, text, text, integer, text)',
    'public.committee_agenda_remove(uuid)', 'public.committee_decision_save(uuid, text, text, text, text, text)',
    'public.committee_apply_decision(uuid, integer)',
    'public.committee_action_save(uuid, uuid, text, uuid, text, date, text)', 'public.committee_action_remove(uuid)',
    'public.committee_mom_send_begin(uuid)', 'public.committee_mom_send_finish(uuid, integer, boolean, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- 0060: committee follow-ups, reminders, item decision read, digest email opt-in.
-- Committee follow-ups: action status on finalized minutes, meeting reminders, technology-page
-- decision read, weekly digest email opt-in, and removal of retired Arabic AI drafts.

CREATE OR REPLACE FUNCTION public.committee_finalized_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _mid uuid; _skip text[] := ARRAY['applied_change_event_id','applied_at','applied_by','item_id'];
BEGIN
  IF TG_TABLE_NAME = 'committee_meetings' THEN
    IF OLD.status = 'finalized' THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  _mid := CASE WHEN TG_OP = 'DELETE' THEN OLD.meeting_id ELSE NEW.meeting_id END;
  IF EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _mid AND status = 'finalized')
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = OLD.meeting_id AND status = 'finalized')) THEN
    IF TG_TABLE_NAME = 'committee_agenda_items' AND TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - _skip) = (to_jsonb(OLD) - _skip) THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME = 'committee_actions' AND TG_OP = 'UPDATE'
       AND current_setting('app.committee_action_status', true) = 'on'
       AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'meeting_finalized';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.committee_finalized_guard() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.committee_action_set_status(_id uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _old text;
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL OR _status NOT IN ('open','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT status INTO _old FROM public.committee_actions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _old = _status THEN RETURN; END IF;
  PERFORM set_config('app.committee_action_status', 'on', true);
  UPDATE public.committee_actions SET status = _status WHERE id = _id;
  PERFORM set_config('app.committee_action_status', 'off', true);
  PERFORM public.committee_audit('committee.action_status', _id::text, _old || ' -> ' || _status);
END $$;
REVOKE ALL ON FUNCTION public.committee_action_set_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.committee_action_set_status(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security','board','discussion','team_hold','committee') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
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
REVOKE ALL ON FUNCTION public.notify_users(uuid[], text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_users(uuid[], text, text, text, text, text) TO service_role;

CREATE FUNCTION public.committee_reminder_run(_now timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _cad text; _last timestamptz; _next timestamptz; _days numeric; _thr int; _sent int := 0;
  _ids uuid[]; _m record; _key text;
BEGIN
  IF NOT public.feature_enabled('governance_committee') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
  SELECT array_agg(DISTINCT x) INTO _ids FROM (
    SELECT unnest(public.active_admin_ids()) AS x
    UNION SELECT user_id FROM public.committee_managers WHERE public.is_not_suspended(user_id)) s;
  IF _ids IS NULL THEN RETURN jsonb_build_object('sent', 0); END IF;
  SELECT cadence INTO _cad FROM public.committee_settings WHERE id = 1;
  SELECT max(meets_at) INTO _last FROM public.committee_meetings WHERE status <> 'draft';
  IF _last IS NOT NULL THEN
    _next := _last + CASE WHEN coalesce(_cad,'quarterly') = 'semiannual' THEN interval '6 months' ELSE interval '3 months' END;
    _days := extract(epoch FROM (_next - _now)) / 86400;
    _thr := CASE WHEN _days > 0 AND _days <= 3 THEN 3 WHEN _days > 0 AND _days <= 14 THEN 14 END;
    IF _thr IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE meets_at > _last AND status = 'draft') THEN
      _key := 'committee:suggested:' || to_char(_next AT TIME ZONE 'UTC', 'YYYY-MM-DD') || ':' || _thr;
      IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
        PERFORM public.notify_users(_ids, _key, 'committee', NULL,
          'Governance committee: next meeting suggested for ' || to_char(_next AT TIME ZONE 'UTC', 'DD Mon YYYY')
          || ' (' || _thr || ' days) and none is scheduled yet.', '');
        _sent := _sent + 1;
      END IF;
    END IF;
  END IF;
  FOR _m IN SELECT id, title, meets_at FROM public.committee_meetings m
    WHERE status = 'draft' AND meets_at > _now AND meets_at <= _now + interval '3 days'
      AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items a WHERE a.meeting_id = m.id) LOOP
    _key := 'committee:empty_agenda:' || _m.id || ':3';
    IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
      PERFORM public.notify_users(_ids, _key, 'committee', NULL,
        'Governance committee: "' || left(_m.title, 120) || '" on ' || to_char(_m.meets_at AT TIME ZONE 'UTC', 'DD Mon YYYY')
        || ' has no agenda items yet.', '');
      _sent := _sent + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('sent', _sent);
END $$;
REVOKE ALL ON FUNCTION public.committee_reminder_run(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.committee_reminder_run(timestamptz) TO service_role;

CREATE FUNCTION public.committee_latest_decision(_item text)
RETURNS TABLE(decision text, from_ring text, to_ring text, target_quadrant text, rationale text,
  meeting_title text, meets_at timestamptz, applied boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_role_holder(auth.uid())
     OR NOT public.feature_allowed('governance_committee', auth.uid()) THEN RETURN; END IF;
  RETURN QUERY
    SELECT a.decision, a.from_ring, a.to_ring, a.target_quadrant, a.rationale, m.title, m.meets_at,
      a.applied_at IS NOT NULL
    FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
    WHERE m.status = 'finalized' AND a.item_id = _item AND a.decision IS NOT NULL
    ORDER BY m.meets_at DESC, a.decided_at DESC NULLS LAST LIMIT 1;
END $$;
REVOKE ALL ON FUNCTION public.committee_latest_decision(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.committee_latest_decision(text) TO authenticated, service_role;

ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS weekly_digest_email boolean NOT NULL DEFAULT false;
CREATE TABLE public.digest_email_sends (
  user_id uuid NOT NULL,
  week date NOT NULL,
  code text NOT NULL CHECK (code ~ '^[a-z0-9_]{1,40}$'),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, week)
);
REVOKE ALL ON public.digest_email_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.digest_email_sends TO service_role;
ALTER TABLE public.digest_email_sends ENABLE ROW LEVEL SECURITY;

