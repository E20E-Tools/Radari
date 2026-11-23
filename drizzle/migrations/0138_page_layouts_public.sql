-- Owner-requested (2026-11-23) additive public projection: the technology page layout
-- (settings.techPageLayout), the GovCom layout (settings.govcomLayout) and three new details-panel
-- styles (brief, dossier, board). Each accepts only its fixed list of values. Same body as the live
-- function otherwise; no settings/data writes, policy or privilege changes.
CREATE OR REPLACE FUNCTION public.radar_config_public()
 RETURNS TABLE(key text, value jsonb, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.key,
    CASE WHEN c.key = 'settings' AND jsonb_typeof(c.value) = 'object' THEN
      jsonb_strip_nulls(jsonb_build_object(
        'title', c.value->'title', 'titleAr', c.value->'titleAr',
        'logo', CASE WHEN public.radar_logo_valid(c.value->'logo') THEN c.value->'logo' END,
        'arabicEnabled', CASE WHEN jsonb_typeof(c.value->'arabicEnabled') = 'boolean' THEN c.value->'arabicEnabled' END,
        'designTheme', CASE WHEN c.value->>'designTheme' IN ('classic','quantum','circuit','holo','neural','orbit','strata','warp','mission','galactic','city','tobe','chronos','mosaic','reactor','fabric','doppler') THEN c.value->'designTheme' END,
        'loginStyle', CASE WHEN c.value->>'loginStyle' IN ('radar','split','glass','minimal','blueprint','orbit') THEN c.value->'loginStyle' END,
        'siteMode', CASE WHEN c.value->>'siteMode' IN ('auto','light','dark') THEN c.value->'siteMode' END,
        'size', c.value->'size', 'colorTheme', c.value->'colorTheme', 'fontTheme', c.value->'fontTheme',
        'footerFirst', c.value->'footerFirst', 'footerSecond', c.value->'footerSecond',
        'footerPrefix', CASE WHEN jsonb_typeof(c.value->'footerPrefix') = 'string'
                         AND char_length(c.value->>'footerPrefix') <= 80 THEN c.value->'footerPrefix' END,
        'footerFirstUrl', CASE WHEN jsonb_typeof(c.value->'footerFirstUrl') = 'string'
                         AND (c.value->>'footerFirstUrl' = '' OR c.value->>'footerFirstUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerFirstUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerFirstUrl' END,
        'footerSecondUrl', CASE WHEN jsonb_typeof(c.value->'footerSecondUrl') = 'string'
                         AND (c.value->>'footerSecondUrl' = '' OR c.value->>'footerSecondUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerSecondUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerSecondUrl' END,
        'about', CASE WHEN jsonb_typeof(c.value->'about') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'version', CASE WHEN jsonb_typeof(c.value->'about'->'version') = 'string'
              AND char_length(c.value->'about'->>'version') <= 40 THEN c.value->'about'->'version' END,
            'developers', CASE WHEN jsonb_typeof(c.value->'about'->'developers') = 'string'
              AND char_length(c.value->'about'->>'developers') <= 500 THEN c.value->'about'->'developers' END,
            'updates', CASE WHEN jsonb_typeof(c.value->'about'->'updates') = 'string'
              AND char_length(c.value->'about'->>'updates') <= 3000 THEN c.value->'about'->'updates' END)) END,
        'navMenu', c.value->'navMenu', 'guestEntryEnabled', c.value->'guestEntryEnabled',
        'ssoEnabled', to_jsonb(coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'ssoEnforced', to_jsonb(coalesce((c.value->>'ssoEnforced')::boolean, false)
                       AND coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'radarStyle', CASE WHEN c.value->>'radarStyle' IN ('pulse','neon','glass','constellation','blueprint')
                       THEN to_jsonb(c.value->>'radarStyle') END,
        'detailStyle', CASE WHEN c.value->>'detailStyle' IN ('classic','drawer','mission','glass','bento','brief','dossier','board')
                       THEN to_jsonb(c.value->>'detailStyle') END,
        'techPageLayout', CASE WHEN c.value->>'techPageLayout' IN ('classic','brief','dossier','board')
                       THEN to_jsonb(c.value->>'techPageLayout') END,
        'govcomLayout', CASE WHEN c.value->>'govcomLayout' IN ('classic','mission','boardroom')
                       THEN to_jsonb(c.value->>'govcomLayout') END,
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
  WHERE c.key IN ('categories', 'settings')
  UNION ALL
  SELECT c.key, c.value->'published', c.updated_at FROM public.radar_config c
  WHERE c.key='homeLayout' AND public.home_layout_valid(c.value->'published');
$function$;
