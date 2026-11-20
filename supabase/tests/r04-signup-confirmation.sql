-- R04 rehearsal only. Do not apply to the shared backend before compatibility review.
-- No backfill or current-account role changes. New defaults are staged, not installed.
-- Permanent first-confirmation receipts prevent revoked roles being recreated.
CREATE TABLE public.signup_confirmation_receipts (
  user_id uuid PRIMARY KEY,
  processed_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.signup_confirmation_receipts TO service_role;
REVOKE ALL ON public.signup_confirmation_receipts FROM PUBLIC, anon, authenticated;
ALTER TABLE public.signup_confirmation_receipts ENABLE ROW LEVEL SECURITY;
-- Compatibility baseline records already-confirmed identities, not roles.
-- No role assignment/backfill or Auth/account mutation occurs during installation.
INSERT INTO public.signup_confirmation_receipts(user_id)
SELECT id FROM auth.users WHERE email_confirmed_at IS NOT NULL;

CREATE FUNCTION public.signup_policy_mode(_settings jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF jsonb_typeof(_settings) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  IF _settings ? 'signupMode' THEN
    IF jsonb_typeof(_settings->'signupMode') IS DISTINCT FROM 'string'
      OR _settings->>'signupMode' NOT IN ('open','allowed_domains','invite_only') THEN RETURN NULL; END IF;
    RETURN _settings->>'signupMode';
  END IF;
  IF jsonb_typeof(_settings->'allowedDomains')='array' THEN
    IF jsonb_array_length(_settings->'allowedDomains')>0 THEN RETURN 'allowed_domains'; END IF;
  END IF;
  RETURN 'invite_only';
END $$;
REVOKE ALL ON FUNCTION public.signup_policy_mode(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.signup_policy_mode(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.signup_email_allowed(_email text, _confirmed boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE settings jsonb; mode text; domains jsonb; email text := lower(trim(coalesce(_email,'')));
BEGIN
  IF _confirmed IS DISTINCT FROM true OR email !~ '^[^@\s]+@[^@\s]+$' THEN RETURN false; END IF;
  SELECT value INTO settings FROM public.radar_config WHERE key='settings';
  IF settings IS NULL OR jsonb_typeof(settings) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  mode := public.signup_policy_mode(settings); domains := settings->'allowedDomains';
  IF mode='open' THEN RETURN true; END IF;
  IF mode IS DISTINCT FROM 'allowed_domains' OR jsonb_typeof(domains) IS DISTINCT FROM 'array'
    THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(domains) d WHERE jsonb_typeof(d) <> 'string') THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM jsonb_array_elements_text(domains) d
    WHERE lower(trim(d))=split_part(email,'@',2));
END $$;
REVOKE ALL ON FUNCTION public.signup_email_allowed(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.signup_email_allowed(text,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.handle_first_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE settings jsonb; mode text; eligible boolean;
BEGIN
  -- Auth-owned invitation marker, never user-editable metadata. Missing marker denies.
  IF NEW.email_confirmed_at IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.email_confirmed_at IS NOT NULL THEN RETURN NEW; END IF;
  END IF;
  INSERT INTO public.signup_confirmation_receipts(user_id) VALUES(NEW.id)
    ON CONFLICT(user_id) DO NOTHING;
  IF NOT FOUND THEN RETURN NEW; END IF;
  -- Lock the policy row through the role decision. A queued confirmation uses
  -- the committed policy after an in-flight settings writer releases its lock.
  SELECT value INTO settings FROM public.radar_config WHERE key='settings' FOR SHARE;
  mode := public.signup_policy_mode(settings);
  eligible := public.signup_email_allowed(NEW.email,true);
  IF mode='invite_only' THEN
    eligible := nullif(to_jsonb(NEW)->>'invited_at','') IS NOT NULL
      AND lower(trim(coalesce(NEW.email,''))) ~ '^[^@\s]+@[^@\s]+$';
  END IF;
  IF NEW.banned_until IS NOT NULL AND NEW.banned_until>now() THEN eligible := false; END IF;
  IF eligible THEN
    INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'viewer')
      ON CONFLICT(user_id) DO NOTHING;
  ELSE
    PERFORM public.audit_record(NEW.id,'signup_domain_refused',NEW.id::text,'denied','no role granted');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.handle_first_admin() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.handle_first_admin() TO service_role;
CREATE TRIGGER on_auth_email_confirmed_role AFTER UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_first_admin();