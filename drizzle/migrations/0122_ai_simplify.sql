-- Simple AI administration (owner request, 2026-11-20; spec/SPEC-ai-simplify.md).
-- Keeps: provider/key settings, automatic abuse protection, the usage log with token counts.
-- Adds: one daily request limit that applies only to signed-in non-admins.
-- Removes: prices, spend caps, cost holds, organisation quotas, the failure breaker,
-- warning thresholds and the configurable reply-length limit. Admins and site services
-- (the system user behind AI Suggest, monthly review and AI Trends) are never limited.

-- 1. The only limit setting left: AI requests per regular user per day.
CREATE TABLE public.ai_user_limits (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  daily_requests integer NOT NULL DEFAULT 100 CHECK (daily_requests BETWEEN 0 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.ai_user_limits (id, daily_requests)
SELECT true, coalesce((SELECT user_daily FROM public.ai_budget_settings WHERE id = 1), 100);
ALTER TABLE public.ai_user_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_user_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_user_limits TO service_role;

-- 2. Remove the pricing, spend and budget machinery.
DROP FUNCTION public.ai_cost_report(timestamptz, timestamptz, text, text, uuid, text, text, integer, integer);
DROP FUNCTION public.ai_cost_require();
DROP FUNCTION public.ai_cost_thresholds_set(integer[]);
DROP FUNCTION public.ai_price_save(text, numeric, numeric, timestamptz, text);
DROP FUNCTION public.ai_prices_list();
DROP FUNCTION public.ai_unpriced_models(text[]);
DROP FUNCTION public.ai_hold_raise(uuid, integer, integer);
DROP FUNCTION public.ai_committed_spend(uuid);
DROP FUNCTION public.ai_hold_cost(integer, integer, integer, numeric, numeric);
DROP FUNCTION public.ai_save_budget(jsonb);
DROP FUNCTION public.ai_finish_observed(uuid, text, integer, integer, integer, integer, numeric, text, boolean, text[], integer);
DROP FUNCTION public.ai_finish(uuid, text, integer, integer, integer, integer, numeric, text, boolean);
DROP FUNCTION public.ai_finish(uuid, text, integer, integer, integer, integer, numeric, text);

ALTER TABLE public.ai_usage
  DROP COLUMN cost_usd,
  DROP COLUMN cost_hold_usd,
  DROP COLUMN price_in_per_mtok,
  DROP COLUMN price_out_per_mtok,
  DROP COLUMN cost_basis,
  DROP COLUMN price_version_id;

DROP TABLE public.ai_price_versions;
DROP FUNCTION public.ai_price_version_locked();
DROP TABLE public.ai_model_prices;
DROP TABLE public.ai_usage_blocked;

-- 3. The gate. Admins and the system user: no counting limits. Regular users: the daily
-- limit plus two fixed abuse guards (one answer at a time beyond two, six per minute)
-- whose hits feed the automatic protection in ai_begin.
CREATE OR REPLACE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer, _model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION public.ai_begin_attributed(_user uuid, _kind text, _key text, _input_chars integer, _model text, _provider text, _scheduled boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb; m text; BEGIN
 IF _provider IS NULL OR _provider NOT IN ('groq','openrouter','openai','mistral','deepseek','together','ai_gateway') OR _scheduled IS NULL THEN
  RETURN jsonb_build_object('ok', false, 'code', 'bad_request', 'retry_after', 0);
 END IF;
 m := nullif(btrim(_model), ''); IF m IS NULL THEN SELECT model INTO m FROM public.ai_provider_settings WHERE id = 1; END IF;
 IF _scheduled THEN r := public.ai_begin_scheduled(_key, _input_chars, m); ELSE r := public.ai_begin(_user, _kind, _key, _input_chars, m); END IF;
 IF r->>'ok' = 'true' THEN UPDATE public.ai_usage SET provider = _provider WHERE id = (r->>'id')::uuid; END IF;
 RETURN r;
END $function$;

-- 4. Settle a call: status, latency and token counts only (estimated from characters when unknown).
CREATE FUNCTION public.ai_finish_observed(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _error text, _estimated boolean, _request_ids text[], _calls integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;
REVOKE ALL ON FUNCTION public.ai_finish_observed(uuid, text, integer, integer, integer, integer, text, boolean, text[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_finish_observed(uuid, text, integer, integer, integer, integer, text, boolean, text[], integer) TO service_role;

-- 5. What signed-in people see about the limit (the AI usage policy page).
CREATE OR REPLACE FUNCTION public.ai_usage_policy()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object('user_daily', coalesce((SELECT daily_requests FROM public.ai_user_limits WHERE id), 100),
    'applies_to', 'non_admins')
$function$;

-- 6. Admin view: the limit, today's and this month's totals, and the latest requests.
CREATE OR REPLACE FUNCTION public.ai_usage_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

-- 7. Change the daily limit (active admins only; audited).
CREATE FUNCTION public.ai_limits_set(_daily integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
 IF _daily IS NULL OR _daily NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid limit' USING ERRCODE = '22023'; END IF;
 UPDATE public.ai_user_limits SET daily_requests = _daily, updated_at = now(), updated_by = auth.uid() WHERE id;
 PERFORM public.audit_record(auth.uid(), 'ai.limits_saved', 'ai_user_limits', 'success', 'daily_requests=' || _daily);
END $function$;
REVOKE ALL ON FUNCTION public.ai_limits_set(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_limits_set(integer) TO authenticated, service_role;

-- 8. The budget settings table is no longer read by anything.
DROP TABLE public.ai_budget_settings;
