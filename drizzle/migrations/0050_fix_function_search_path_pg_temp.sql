ALTER FUNCTION public.admin_activity_immutable() SET search_path = public, pg_temp;
ALTER FUNCTION public.admin_activity_no_truncate() SET search_path = public, pg_temp;
ALTER FUNCTION public.assessment_compute_score(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.integration_connectors_guard() SET search_path = public, pg_temp;
ALTER FUNCTION public.radar_publications_immutable() SET search_path = public, pg_temp;
ALTER FUNCTION public.release_immutable() SET search_path = public, pg_temp;
ALTER FUNCTION public.sanitize_radar_item(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION public.saved_views_touch() SET search_path = public, pg_temp;