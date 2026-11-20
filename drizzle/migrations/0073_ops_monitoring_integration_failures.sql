-- Error monitoring: record AI provider, email and webhook failures from their existing ledgers.
-- Only safe result codes are stored (no prompts, bodies, addresses or URLs). Recording never
-- blocks the original write: any failure here is swallowed with a warning.
CREATE FUNCTION public.ops_capture_integration_failure() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.ops_capture_integration_failure() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER ops_capture_ai_failure AFTER UPDATE OF status ON public.ai_usage
  FOR EACH ROW EXECUTE FUNCTION public.ops_capture_integration_failure();
CREATE TRIGGER ops_capture_webhook_failure AFTER INSERT OR UPDATE OF status, last_error ON public.webhook_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.ops_capture_integration_failure();
CREATE TRIGGER ops_capture_email_failure AFTER INSERT OR UPDATE OF code ON public.digest_email_sends
  FOR EACH ROW EXECUTE FUNCTION public.ops_capture_integration_failure();
