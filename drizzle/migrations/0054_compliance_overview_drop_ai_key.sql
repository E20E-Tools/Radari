CREATE OR REPLACE FUNCTION public.security_compliance_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object(
    'admins', (SELECT count(*) FROM user_roles WHERE role='admin'),
    'admins_active', (SELECT count(*) FROM user_roles WHERE role='admin' AND public.is_not_suspended(user_id)),
    'admins_without_mfa', (SELECT count(*) FROM user_roles ur WHERE ur.role='admin' AND NOT EXISTS
        (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = ur.user_id AND f.status = 'verified')),
    'editors', (SELECT count(*) FROM user_roles WHERE role='editor'),
    'viewers', (SELECT count(*) FROM user_roles WHERE role='viewer'),
    'suspended', (SELECT count(*) FROM auth.users WHERE banned_until > now()),
    'tables_without_rls', (SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]') FROM pg_class c
        WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND NOT c.relrowsecurity),
    'anon_writable_tables', (SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]') FROM pg_class c
        WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
          AND (has_table_privilege('anon', c.oid, 'INSERT') OR has_table_privilege('anon', c.oid, 'UPDATE')
               OR has_table_privilege('anon', c.oid, 'DELETE'))),
    'anon_executable_definer_functions', (SELECT count(*) FROM pg_proc p
        WHERE p.pronamespace='public'::regnamespace AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')),
    'approved_only', (SELECT coalesce(bool_or(approved_only), false) FROM radar_publish_policy),
    'public_adr_leaks', (SELECT count(*) FROM radar_items_public WHERE data ? 'adrUrl'),
    'unreviewed_sensitive_changes', (SELECT count(*) FROM public.admin_change_queue('pending', 200)),
    'untrusted_admin_events_7d', (SELECT count(*) FROM admin_activity WHERE NOT coalesce(trusted, true) AND created_at > now() - interval '7 days')
  ) INTO r;
  RETURN r;
END $function$;