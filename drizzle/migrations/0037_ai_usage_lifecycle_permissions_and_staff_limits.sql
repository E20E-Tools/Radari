REVOKE ALL ON FUNCTION public.ai_begin(uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin(uuid,text,text,integer) TO service_role;
REVOKE ALL ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) TO service_role;
REVOKE ALL ON TABLE public.ai_usage, public.ai_usage_blocked, public.ai_budget_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ai_usage, public.ai_usage_blocked TO authenticated;
GRANT ALL ON TABLE public.ai_usage, public.ai_usage_blocked, public.ai_budget_settings TO service_role;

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