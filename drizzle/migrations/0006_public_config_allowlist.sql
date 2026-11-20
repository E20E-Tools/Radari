CREATE OR REPLACE FUNCTION public.radar_config_public()
RETURNS TABLE(key text, value jsonb, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
REVOKE ALL ON FUNCTION public.radar_config_public() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.radar_config_public() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.radar_sso_domain()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN coalesce((value->>'ssoEnabled')::boolean, false) THEN nullif(value->>'ssoDomain', '') END
  FROM public.radar_config WHERE key = 'settings';
$$;
REVOKE ALL ON FUNCTION public.radar_sso_domain() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.radar_sso_domain() TO service_role;

DROP POLICY IF EXISTS "Anyone can view config" ON public.radar_config;
DROP POLICY IF EXISTS "Role holders view config" ON public.radar_config;
CREATE POLICY "Role holders view config" ON public.radar_config FOR SELECT TO authenticated
  USING (public.is_role_holder(auth.uid()));
REVOKE SELECT ON public.radar_config FROM anon;