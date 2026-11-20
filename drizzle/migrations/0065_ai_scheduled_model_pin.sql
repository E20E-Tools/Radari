-- Step 9: the scheduled monthly review names the model it will actually call, so its
-- worst-case hold is priced on that model instead of re-reading the configured model inside
-- the database (a narrow race when an admin changes ai_provider_settings.model mid-run).
-- Forward-only: the two-argument form stays as a wrapper delegating with NULL (= configured model).

CREATE OR REPLACE FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer, _model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled','retry_after',0); END IF;
 IF _key IS NULL OR _key !~ '^cron-[cr]-(ar|en)-[0-9]{4}-[0-9]{2}$'
    OR right(_key, 7) <> to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM')
    OR _input_chars IS NULL OR _input_chars < 0 OR _input_chars > 200000 THEN
  RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0);
 END IF;
 RETURN public.ai_begin_budget_core('00000000-0000-0000-0000-000000000000','assistant',_key,_input_chars,_model);
END $function$;

-- The old two-argument call keeps working and prices on the configured model, exactly as before.
CREATE OR REPLACE FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_begin_scheduled(_key, _input_chars, NULL::text) $function$;

REVOKE ALL ON FUNCTION public.ai_begin_scheduled(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin_scheduled(text, integer, text) TO service_role;