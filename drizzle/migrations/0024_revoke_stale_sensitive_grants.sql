REVOKE ALL ON public.radar_items, public.admin_activity, public.assistant_logs, public.technology_requests, public.user_follows, public.user_roles FROM anon;
REVOKE ALL ON public.ai_provider_settings, public.admin_bootstrap FROM anon, authenticated;
GRANT ALL ON public.ai_provider_settings, public.admin_bootstrap TO service_role;