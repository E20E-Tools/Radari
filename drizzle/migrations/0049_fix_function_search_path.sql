ALTER FUNCTION public.assessment_events_immutable() SET search_path = public, pg_temp;
ALTER FUNCTION public.radar_change_events_immutable() SET search_path = public, pg_temp;
ALTER FUNCTION public.radar_items_bump_revision() SET search_path = public, pg_temp;
ALTER FUNCTION public.request_decisions_immutable() SET search_path = public, pg_temp;
ALTER FUNCTION public.review_events_append_only() SET search_path = public, pg_temp;
ALTER FUNCTION public.governance_next_stage(text, boolean) SET search_path = public, pg_temp;
ALTER FUNCTION public.ring_rank(text) SET search_path = public, pg_temp;