-- Linter 0010: the internal defaults view has no client grants; run it with the caller's
-- rights so it can never bypass feature_registry RLS. feature_flags_public stays a deliberate
-- definer projection (key/enabled/audience only) for guests.
ALTER VIEW public.feature_registry_defaults SET (security_invoker = true);