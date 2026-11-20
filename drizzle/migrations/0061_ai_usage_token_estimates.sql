ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS tokens_estimated boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.ai_usage.tokens_estimated IS 'true when tokens_in/tokens_out are a chars/4 estimate because the provider did not report usage';

CREATE OR REPLACE FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text, _estimated boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _provider_fail boolean := _status IN ('error','timeout') AND coalesce(_error, '') NOT IN ('client_cancelled');
BEGIN
  -- Never record zero silently: missing provider counts become a chars/4 estimate, flagged.
  UPDATE ai_usage SET status = _status, finished_at = now(), latency_ms = _latency, output_chars = _output_chars,
    tokens_in = coalesce(_tokens_in, ceil(greatest(input_chars, 0) / 4.0)::int),
    tokens_out = coalesce(_tokens_out, ceil(greatest(coalesce(_output_chars, 0), 0) / 4.0)::int),
    tokens_estimated = coalesce(_estimated, false) OR _tokens_in IS NULL OR _tokens_out IS NULL,
    cost_usd = _cost, error_code = left(_error, 400)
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

-- The 8-argument form now delegates so any caller still on it gets the same estimate rule.
CREATE OR REPLACE FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_finish(_id, _status, _latency, _output_chars, _tokens_in, _tokens_out, _cost, _error, false) $function$;
REVOKE ALL ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) TO service_role;