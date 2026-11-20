-- Step 4: model pricing + atomic worst-case cost holds against the monthly dollar limit.
CREATE TABLE IF NOT EXISTS public.ai_model_prices (
  model text PRIMARY KEY CHECK (length(model) BETWEEN 1 AND 200),
  input_usd_per_mtok numeric(12,6) NOT NULL CHECK (input_usd_per_mtok >= 0 AND input_usd_per_mtok <= 1000),
  output_usd_per_mtok numeric(12,6) NOT NULL CHECK (output_usd_per_mtok >= 0 AND output_usd_per_mtok <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT SELECT ON public.ai_model_prices TO authenticated;
GRANT ALL ON public.ai_model_prices TO service_role;
ALTER TABLE public.ai_model_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read model prices" ON public.ai_model_prices FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));

ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS cost_hold_usd numeric(12,6) NOT NULL DEFAULT 0;
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS price_in_per_mtok numeric(12,6);
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS price_out_per_mtok numeric(12,6);
COMMENT ON COLUMN public.ai_usage.cost_hold_usd IS 'worst-case cost reserved while running; 0 once finished (settled to cost_usd or released)';
COMMENT ON COLUMN public.ai_usage.price_in_per_mtok IS 'model input price (USD per million tokens) snapshotted at admission; NULL = unpriced';
CREATE INDEX IF NOT EXISTS ai_usage_running_idx ON public.ai_usage (status) WHERE status = 'running';

-- Worst-case cost: input chars/3 (conservative vs the chars/4 usage estimate) + every call at the output cap.
CREATE OR REPLACE FUNCTION public.ai_hold_cost(_input_chars integer, _calls integer, _max_out integer, _pin numeric, _pout numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT CASE WHEN _pin IS NULL OR _pout IS NULL THEN 0::numeric ELSE round(
  (ceil(greatest(coalesce(_input_chars,0),0) / 3.0) * _pin + greatest(coalesce(_calls,1),1)::numeric * greatest(coalesce(_max_out,0),0) * _pout) / 1000000.0, 6) END $function$;
REVOKE ALL ON FUNCTION public.ai_hold_cost(integer,integer,integer,numeric,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_hold_cost(integer,integer,integer,numeric,numeric) TO service_role;

-- Month spend = settled costs this month + every live hold (caller holds the ai_begin lock).
CREATE OR REPLACE FUNCTION public.ai_committed_spend(_exclude uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT
  coalesce((SELECT sum(cost_usd) FROM public.ai_usage WHERE status <> 'running' AND started_at >= date_trunc('month', now())), 0)
  + coalesce((SELECT sum(cost_hold_usd) FROM public.ai_usage WHERE status = 'running' AND id IS DISTINCT FROM _exclude), 0) $function$;
REVOKE ALL ON FUNCTION public.ai_committed_spend(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_committed_spend(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _now timestamptz := now(); _day timestamptz := date_trunc('day', now()); _month timestamptz := date_trunc('month', now());
  _code text; _retry int := 0; _id uuid; _n int; _staff boolean; _pin numeric; _pout numeric; _hold numeric := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
  SELECT * INTO s FROM public.ai_budget_settings WHERE id = 1;
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user AND r.role::text IN ('admin','editor')
      AND (u.banned_until IS NULL OR u.banned_until <= _now)
      AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)) INTO _staff;
  -- Abandoned calls: mark timed out and release their hold.
  UPDATE public.ai_usage SET status = 'timeout', finished_at = _now, error_code = 'abandoned', cost_hold_usd = 0
    WHERE status = 'running' AND started_at < _now - make_interval(secs => s.timeout_ms / 1000.0 + 30);
  SELECT p.input_usd_per_mtok, p.output_usd_per_mtok INTO _pin, _pout
    FROM public.ai_provider_settings ps JOIN public.ai_model_prices p ON p.model = ps.model WHERE ps.id = 1;
  _hold := public.ai_hold_cost(_input_chars, 1, s.max_output_tokens, _pin, _pout);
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
  ELSIF s.org_monthly_usd > 0 AND (public.ai_committed_spend(NULL) >= s.org_monthly_usd OR public.ai_committed_spend(NULL) + _hold > s.org_monthly_usd) THEN _code := 'org_spend_limit'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  END IF;
  IF _code IS NOT NULL THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (_now::date, _code, 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    RETURN jsonb_build_object('ok', false, 'code', _code, 'retry_after', _retry);
  END IF;
  INSERT INTO public.ai_usage(user_id, kind, request_key, input_chars, cost_hold_usd, price_in_per_mtok, price_out_per_mtok)
    VALUES (_user, _kind, _key, _input_chars, _hold, _pin, _pout) RETURNING id INTO _id;
  SELECT count(*) INTO _n FROM public.ai_usage WHERE user_id = _user AND started_at >= _day;
  RETURN jsonb_build_object('ok', true, 'id', _id, 'max_output_tokens', s.max_output_tokens, 'timeout_ms', s.timeout_ms,
    'log_prompts', s.log_prompts, 'remaining_today', CASE WHEN _staff THEN -1 ELSE s.user_daily - _n END, 'hold_usd', _hold);
END $function$;
REVOKE ALL ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer) TO service_role;

-- Multi-call jobs raise their ONE reservation to cover every planned call before calling the provider.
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
  _hold := greatest(u.cost_hold_usd, public.ai_hold_cost(_input_chars, _calls, s.max_output_tokens, u.price_in_per_mtok, u.price_out_per_mtok));
  IF _hold > u.cost_hold_usd AND s.org_monthly_usd > 0 AND public.ai_committed_spend(_id) + _hold > s.org_monthly_usd THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (now()::date, 'org_spend_limit', 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    RETURN jsonb_build_object('ok', false, 'code', 'org_spend_limit', 'retry_after', ceil(extract(epoch FROM date_trunc('month', now()) + interval '1 month' - now())));
  END IF;
  UPDATE public.ai_usage SET cost_hold_usd = _hold WHERE id = _id;
  RETURN jsonb_build_object('ok', true, 'hold_usd', _hold);
END $function$;
REVOKE ALL ON FUNCTION public.ai_hold_raise(uuid,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_hold_raise(uuid,integer,integer) TO service_role;

-- Settle: actual provider cost, else tokens (reported or flagged estimate) at the admission price; release the hold.
CREATE OR REPLACE FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text, _estimated boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _provider_fail boolean := _status IN ('error','timeout') AND coalesce(_error, '') NOT IN ('client_cancelled');
BEGIN
  UPDATE ai_usage SET status = _status, finished_at = now(), latency_ms = _latency, output_chars = _output_chars,
    tokens_in = coalesce(_tokens_in, ceil(greatest(input_chars, 0) / 4.0)::int),
    tokens_out = coalesce(_tokens_out, ceil(greatest(coalesce(_output_chars, 0), 0) / 4.0)::int),
    tokens_estimated = coalesce(_estimated, false) OR _tokens_in IS NULL OR _tokens_out IS NULL,
    cost_usd = CASE WHEN _cost IS NOT NULL AND _cost >= 0 THEN _cost
      WHEN price_in_per_mtok IS NOT NULL AND price_out_per_mtok IS NOT NULL THEN round((
        coalesce(_tokens_in, ceil(greatest(input_chars, 0) / 4.0)::int) * price_in_per_mtok
        + coalesce(_tokens_out, ceil(greatest(coalesce(_output_chars, 0), 0) / 4.0)::int) * price_out_per_mtok) / 1000000.0, 6)
      ELSE NULL END,
    cost_hold_usd = 0, error_code = left(_error, 400)
    WHERE id = _id AND status = 'running';
  SELECT * INTO s FROM ai_budget_settings WHERE id = 1 FOR UPDATE;
  IF _status = 'ok' THEN
    UPDATE ai_budget_settings SET consecutive_failures = 0, breaker_open_until = NULL WHERE id = 1;
  ELSIF _provider_fail THEN
    UPDATE ai_budget_settings SET consecutive_failures = consecutive_failures + 1,
      breaker_open_until = CASE WHEN consecutive_failures + 1 >= s.breaker_failures THEN now() + make_interval(secs => s.breaker_cooldown_s) ELSE breaker_open_until END
      WHERE id = 1;
  END IF;
END $function$;
REVOKE ALL ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text,boolean) TO service_role;
