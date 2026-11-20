-- R05 rehearsal only. Not installed on the shared backend; staged for review.
-- Security keys inside radar_config 'settings' change only through audited
-- admin functions. Ordinary appearance/settings saves keep working unchanged.
-- No data is deleted, backfilled or rewritten by installation.

CREATE FUNCTION public.security_setting_keys() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT ARRAY['ssoEnabled','ssoDomain','allowedDomains','ssoEnforced','requireAdminMfa','signupMode']
$$;

CREATE FUNCTION public.security_settings_projection(_v jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(k, _v->k) FILTER (WHERE _v ? k), '{}'::jsonb)
  FROM unnest(public.security_setting_keys()) k
$$;

-- Effective signup openness: 0 invite only, 1 allowed domains, 2 open.
CREATE FUNCTION public.security_signup_rank(_v jsonb) RETURNS int
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN _v->>'signupMode' = 'open' THEN 2
    WHEN _v->>'signupMode' = 'invite_only' THEN 0
    WHEN _v->>'signupMode' = 'allowed_domains' THEN 1
    WHEN _v ? 'signupMode' THEN 0
    WHEN jsonb_typeof(_v->'allowedDomains') = 'array' AND jsonb_array_length(_v->'allowedDomains') > 0 THEN 1
    ELSE 0 END
$$;

-- Weakening = MFA turned off, signup opened further, or domains added while domain signup is active.
CREATE FUNCTION public.security_settings_weakens(_old jsonb, _new jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce((_old->>'requireAdminMfa')::boolean, false) AND NOT coalesce((_new->>'requireAdminMfa')::boolean, false)
    OR public.security_signup_rank(_new) > public.security_signup_rank(_old)
    OR (public.security_signup_rank(_new) = 1 AND EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(coalesce(_new->'allowedDomains','[]')) d
         WHERE NOT coalesce(_old->'allowedDomains','[]') ? d))
$$;

CREATE TABLE public.security_setting_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid NOT NULL,
  changes jsonb NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 5),
  base_version timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','applied')),
  decided_by uuid,
  decided_at timestamptz,
  applied_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (decided_by IS NULL OR decided_by <> requested_by)
);
GRANT ALL ON public.security_setting_reviews TO service_role;
REVOKE ALL ON public.security_setting_reviews FROM PUBLIC, anon, authenticated;
ALTER TABLE public.security_setting_reviews ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.security_settings_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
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
CREATE TRIGGER radar_config_security_guard BEFORE INSERT OR UPDATE ON public.radar_config
  FOR EACH ROW EXECUTE FUNCTION public.security_settings_guard();

CREATE FUNCTION public.security_settings_actor(_reason text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key = 'settings'), false)
     AND coalesce(auth.jwt()->>'aal', '') <> 'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  RETURN uid;
END $$;

CREATE FUNCTION public.security_settings_validate(_changes jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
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
END $$;

CREATE FUNCTION public.security_settings_update(_changes jsonb, _reason text, _expected timestamptz, _review uuid DEFAULT NULL)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

CREATE FUNCTION public.security_settings_request(_changes jsonb, _reason text, _expected timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := public.security_settings_actor(_reason); id uuid;
BEGIN
  PERFORM public.security_settings_validate(_changes);
  IF _expected IS NULL THEN RAISE EXCEPTION 'version_conflict' USING ERRCODE = '40001'; END IF;
  INSERT INTO public.security_setting_reviews(requested_by, changes, reason, base_version)
  VALUES (uid, _changes, btrim(_reason), _expected) RETURNING security_setting_reviews.id INTO id;
  RETURN id;
END $$;

CREATE FUNCTION public.security_settings_review(_id uuid, _approve boolean, _reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

REVOKE ALL ON FUNCTION public.security_setting_keys(), public.security_settings_projection(jsonb),
  public.security_signup_rank(jsonb), public.security_settings_weakens(jsonb, jsonb),
  public.security_settings_guard(), public.security_settings_actor(text), public.security_settings_validate(jsonb),
  public.security_settings_update(jsonb, text, timestamptz, uuid), public.security_settings_request(jsonb, text, timestamptz),
  public.security_settings_review(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_settings_update(jsonb, text, timestamptz, uuid),
  public.security_settings_request(jsonb, text, timestamptz), public.security_settings_review(uuid, boolean, text)
  TO authenticated, service_role;
-- Pure, data-free helpers used by the invoker trigger on ordinary saves.
GRANT EXECUTE ON FUNCTION public.security_setting_keys(), public.security_settings_projection(jsonb) TO authenticated, service_role;

-- Settings screen read model: active admins see pending requests to review and
-- their own approved requests to apply. No emails are returned.
CREATE FUNCTION public.security_settings_pending()
RETURNS TABLE(id uuid, mine boolean, changes jsonb, reason text, status text, base_version timestamptz, expires_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT r.id, r.requested_by = uid, r.changes, r.reason, r.status, r.base_version, r.expires_at
    FROM public.security_setting_reviews r
   WHERE r.expires_at > now()
     AND (r.status = 'pending' OR (r.status = 'approved' AND r.requested_by = uid))
   ORDER BY r.created_at;
END $$;
REVOKE ALL ON FUNCTION public.security_settings_pending() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_settings_pending() TO authenticated, service_role;

-- Restores and imports (radar_replace_all, incl. snapshot restore) never carry
-- security keys: the current security values are kept, so backups cannot bypass
-- the protected update/approval path. Fires before radar_config_security_guard
-- (alphabetical). Client roles never qualify, so a forged radar.source is inert.
CREATE FUNCTION public.security_settings_restore_preserve() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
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
REVOKE ALL ON FUNCTION public.security_settings_restore_preserve() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER radar_config_restore_preserve BEFORE INSERT OR UPDATE ON public.radar_config
  FOR EACH ROW EXECUTE FUNCTION public.security_settings_restore_preserve();
