-- R01: internal RPCs are service-only; no data or function bodies are changed.
REVOKE EXECUTE ON FUNCTION public.revoke_user_sessions(uuid), public.notify_users(uuid[],text,text,text,text,text), public.notify_enqueue(text,text,text,text,text), public.notify_fanout(public.notification_outbox), public.radar_refresh_public(), public.review_technology_request(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_user_sessions(uuid), public.notify_users(uuid[],text,text,text,text,text), public.notify_enqueue(text,text,text,text,text), public.notify_fanout(public.notification_outbox), public.radar_refresh_public(), public.review_technology_request(uuid,text,text) TO service_role;
-- Retain the legacy wrapper: an existing src server endpoint referenced it.
-- Schema-local revokes alone cannot remove the implicit global PUBLIC EXECUTE grant.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
-- The platform-managed supabase_admin creator defaults require platform privileges.
-- They are not modified here; R01 remains partial until those defaults are revoked.
