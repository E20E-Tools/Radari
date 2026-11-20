-- Site logo moves to the private `branding` bucket, served same-origin at /brand/<file>.
CREATE OR REPLACE FUNCTION public.radar_logo_valid(_logo jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $$
  SELECT _logo IS NULL OR jsonb_typeof(_logo) = 'null'
    OR (jsonb_typeof(_logo) = 'string' AND (
         _logo #>> '{}' = ''
      OR _logo #>> '{}' ~ '^/brand/logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$'
      OR _logo #>> '{}' ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$'));
$$;
REVOKE ALL ON FUNCTION public.radar_logo_valid(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.radar_logo_valid(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.radar_config_validate_logo()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NEW.key = 'settings' AND jsonb_typeof(NEW.value) = 'object'
     AND NOT public.radar_logo_valid(NEW.value->'logo') THEN
    RAISE EXCEPTION 'invalid_logo' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.radar_config_validate_logo() FROM PUBLIC;

DROP TRIGGER IF EXISTS radar_config_validate_logo ON public.radar_config;
CREATE TRIGGER radar_config_validate_logo BEFORE INSERT OR UPDATE ON public.radar_config
FOR EACH ROW EXECUTE FUNCTION public.radar_config_validate_logo();

-- Guests never receive a logo outside the allowed forms.
CREATE OR REPLACE FUNCTION public.radar_config_public()
RETURNS TABLE(key text, value jsonb, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT c.key,
    CASE WHEN c.key = 'settings' AND jsonb_typeof(c.value) = 'object' THEN
      jsonb_strip_nulls(jsonb_build_object(
        'title', c.value->'title', 'titleAr', c.value->'titleAr',
        'logo', CASE WHEN public.radar_logo_valid(c.value->'logo') THEN c.value->'logo' END,
        'size', c.value->'size', 'colorTheme', c.value->'colorTheme', 'fontTheme', c.value->'fontTheme',
        'footerFirst', c.value->'footerFirst', 'footerSecond', c.value->'footerSecond',
        'navMenu', c.value->'navMenu', 'guestEntryEnabled', c.value->'guestEntryEnabled',
        'ssoEnabled', to_jsonb(coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'ssoEnforced', to_jsonb(coalesce((c.value->>'ssoEnforced')::boolean, false)
                       AND coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'radarStyle', CASE WHEN c.value->>'radarStyle' IN ('pulse','neon','glass','constellation','blueprint')
                       THEN to_jsonb(c.value->>'radarStyle') END,
        'detailStyle', CASE WHEN c.value->>'detailStyle' IN ('classic','drawer','mission','glass','bento')
                       THEN to_jsonb(c.value->>'detailStyle') END,
        'radarIndicators', CASE WHEN jsonb_typeof(c.value->'radarIndicators') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'change', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'change') = 'boolean' THEN c.value->'radarIndicators'->'change' END,
            'review', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'review') = 'boolean' THEN c.value->'radarIndicators'->'review' END,
            'security', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'security') = 'boolean' THEN c.value->'radarIndicators'->'security' END,
            'licence', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'licence') = 'boolean' THEN c.value->'radarIndicators'->'licence' END))
          END))
    ELSE c.value END,
    c.updated_at
  FROM public.radar_config c
  WHERE c.key IN ('categories', 'settings');
$$;
REVOKE ALL ON FUNCTION public.radar_config_public() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.radar_config_public() TO anon, authenticated, service_role;

-- Branding bucket: active admins only (SELECT is needed by the storage API to delete). No guest read.
DROP POLICY IF EXISTS "branding admin read" ON storage.objects;
DROP POLICY IF EXISTS "branding admin insert" ON storage.objects;
DROP POLICY IF EXISTS "branding admin update" ON storage.objects;
DROP POLICY IF EXISTS "branding admin delete" ON storage.objects;
CREATE POLICY "branding admin read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'branding' AND public.is_active_admin(auth.uid()));
CREATE POLICY "branding admin insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'branding' AND public.is_active_admin(auth.uid())
    AND name ~ '^logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$');
CREATE POLICY "branding admin update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'branding' AND public.is_active_admin(auth.uid()))
  WITH CHECK (bucket_id = 'branding' AND public.is_active_admin(auth.uid())
    AND name ~ '^logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$');
CREATE POLICY "branding admin delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'branding' AND public.is_active_admin(auth.uid()));