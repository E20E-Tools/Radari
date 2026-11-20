-- Step 5: explicit unpriced-model policy + per-call model pricing.
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS model text CHECK (model IS NULL OR length(model) BETWEEN 1 AND 200);
COMMENT ON COLUMN public.ai_usage.model IS 'model actually called (priced at admission); NULL on rows written before step 5';

-- Core gate now prices the model actually called (_model; NULL = configured provider model).
-- Unpriced model + monthly dollar limit => refused with code model_unpriced (fail closed).
-- Unpriced model without a dollar limit => allowed, price columns stay NULL so cost stays NULL (never 0).
CREATE OR REPLACE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer, _model text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _now timestamptz := now(); _day timestamptz := date_trunc('day', now()); _month timestamptz := date_trunc('month', now());
  _code text; _retry int := 0; _id uuid; _n int; _staff boolean; _pin numeric; _pout numeric; _hold numeric := 0; _m text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
  SELECT * INTO s FROM public.ai_budget_settings WHERE id = 1;
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user AND r.role::text IN ('admin','editor')
      AND (u.banned_until IS NULL OR u.banned_until <= _now)
      AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)) INTO _staff;
  UPDATE public.ai_usage SET status = 'timeout', finished_at = _now, error_code = 'abandoned', cost_hold_usd = 0
    WHERE status = 'running' AND started_at < _now - make_interval(secs => s.timeout_ms / 1000.0 + 30);
  _m := nullif(btrim(coalesce(_model, '')), '');
  IF _m IS NULL THEN SELECT nullif(btrim(ps.model), '') INTO _m FROM public.ai_provider_settings ps WHERE ps.id = 1; END IF;
  SELECT p.input_usd_per_mtok, p.output_usd_per_mtok INTO _pin, _pout FROM public.ai_model_prices p WHERE p.model = _m;
  _hold := public.ai_hold_cost(_input_chars, 1, s.max_output_tokens, _pin, _pout);
  IF _key IS NULL OR length(_key) NOT BETWEEN 8 AND 80 OR (_m IS NOT NULL AND length(_m) > 200) THEN _code := 'bad_request';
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
  ELSIF s.org_monthly_usd > 0 AND (_pin IS NULL OR _pout IS NULL) THEN _code := 'model_unpriced';
  ELSIF s.org_monthly_usd > 0 AND (public.ai_committed_spend(NULL) >= s.org_monthly_usd OR public.ai_committed_spend(NULL) + _hold > s.org_monthly_usd) THEN _code := 'org_spend_limit'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  END IF;
  IF _code IS NOT NULL THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (_now::date, _code, 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    IF _code = 'model_unpriced' THEN
      RETURN jsonb_build_object('ok', false, 'code', _code, 'retry_after', 0, 'model', coalesce(_m, 'unknown'));
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', _code, 'retry_after', _retry);
  END IF;
  INSERT INTO public.ai_usage(user_id, kind, request_key, input_chars, cost_hold_usd, price_in_per_mtok, price_out_per_mtok, model)
    VALUES (_user, _kind, _key, _input_chars, _hold, _pin, _pout, _m) RETURNING id INTO _id;
  SELECT count(*) INTO _n FROM public.ai_usage WHERE user_id = _user AND started_at >= _day;
  RETURN jsonb_build_object('ok', true, 'id', _id, 'max_output_tokens', s.max_output_tokens, 'timeout_ms', s.timeout_ms,
    'log_prompts', s.log_prompts, 'remaining_today', CASE WHEN _staff THEN -1 ELSE s.user_daily - _n END, 'hold_usd', _hold,
    'model', _m, 'priced', _pin IS NOT NULL AND _pout IS NOT NULL);
END $function$;
REVOKE ALL ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer,text) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer)
 RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_begin_budget_core(_user, _kind, _key, _input_chars, NULL::text) $function$;

CREATE OR REPLACE FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer, _model text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;
REVOKE ALL ON FUNCTION public.ai_begin(uuid,text,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin(uuid,text,text,integer,text) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer)
 RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_begin(_user, _kind, _key, _input_chars, NULL::text) $function$;

-- Raising a hold re-checks the policy: an unpriced run can never grow under a dollar limit.
CREATE OR REPLACE FUNCTION public.ai_hold_raise(_id uuid, _input_chars integer, _calls integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; u public.ai_usage; _hold numeric;
BEGIN
  IF _calls IS NULL OR _calls < 1 OR _calls > 1000 OR _input_chars IS NULL OR _input_chars < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_request', 'retry_after', 0);
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
  SELECT * INTO s FROM public.ai_budget_settings WHERE id = 1;
  SELECT * INTO u FROM public.ai_usage WHERE id = _id AND status = 'running' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'bad_request', 'retry_after', 0); END IF;
  IF s.org_monthly_usd > 0 AND (u.price_in_per_mtok IS NULL OR u.price_out_per_mtok IS NULL) THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (now()::date, 'model_unpriced', 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    RETURN jsonb_build_object('ok', false, 'code', 'model_unpriced', 'retry_after', 0, 'model', coalesce(u.model, 'unknown'));
  END IF;
  _hold := greatest(u.cost_hold_usd, public.ai_hold_cost(_input_chars, _calls, s.max_output_tokens, u.price_in_per_mtok, u.price_out_per_mtok));
  IF _hold > u.cost_hold_usd AND s.org_monthly_usd > 0 AND public.ai_committed_spend(_id) + _hold > s.org_monthly_usd THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (now()::date, 'org_spend_limit', 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    RETURN jsonb_build_object('ok', false, 'code', 'org_spend_limit', 'retry_after', ceil(extract(epoch FROM date_trunc('month', now()) + interval '1 month' - now())));
  END IF;
  UPDATE public.ai_usage SET cost_hold_usd = _hold WHERE id = _id;
  RETURN jsonb_build_object('ok', true, 'hold_usd', _hold);
END $function$;

-- Admin warning: models in use (configured model + code-fixed models passed by the UI) with no price row.
CREATE OR REPLACE FUNCTION public.ai_unpriced_models(_models text[])
 RETURNS TABLE(model text, configured boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _cfg text;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  IF coalesce(cardinality(_models), 0) > 20 THEN RAISE EXCEPTION 'Too many models' USING ERRCODE = '22023'; END IF;
  SELECT nullif(btrim(ps.model), '') INTO _cfg FROM public.ai_provider_settings ps WHERE ps.id = 1;
  RETURN QUERY
    SELECT DISTINCT m.x, m.x = _cfg
    FROM unnest(array_append(coalesce(_models, ARRAY[]::text[]), _cfg)) AS m(x)
    WHERE m.x IS NOT NULL AND length(m.x) BETWEEN 1 AND 200
      AND NOT EXISTS (SELECT 1 FROM public.ai_model_prices p WHERE p.model = m.x)
    ORDER BY 1;
END $function$;
REVOKE ALL ON FUNCTION public.ai_unpriced_models(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_unpriced_models(text[]) TO authenticated, service_role;