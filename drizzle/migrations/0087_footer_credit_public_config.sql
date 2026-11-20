-- Footer credit line: editable prefix and optional https links shared with visitors (validated).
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
        'footerPrefix', CASE WHEN jsonb_typeof(c.value->'footerPrefix') = 'string'
                         AND char_length(c.value->>'footerPrefix') <= 80 THEN c.value->'footerPrefix' END,
        'footerFirstUrl', CASE WHEN jsonb_typeof(c.value->'footerFirstUrl') = 'string'
                         AND (c.value->>'footerFirstUrl' = '' OR c.value->>'footerFirstUrl' ~ '^https://[^\s"<>]{3,292}$')
                         THEN c.value->'footerFirstUrl' END,
        'footerSecondUrl', CASE WHEN jsonb_typeof(c.value->'footerSecondUrl') = 'string'
                         AND (c.value->>'footerSecondUrl' = '' OR c.value->>'footerSecondUrl' ~ '^https://[^\s"<>]{3,292}$')
                         THEN c.value->'footerSecondUrl' END,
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
