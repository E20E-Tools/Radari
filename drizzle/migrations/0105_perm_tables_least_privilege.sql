-- F15: owner-approved permission-only hardening; no rows, policies or defaults change.
REVOKE ALL ON TABLE public.perm_audit, public.perm_groups, public.perm_group_members,
  public.perm_group_quadrants, public.perm_group_technologies, public.perm_services,
  public.perm_service_grants, public.perm_user_quadrants, public.perm_user_technologies
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.perm_audit, public.perm_groups, public.perm_group_members,
  public.perm_group_quadrants, public.perm_group_technologies, public.perm_services,
  public.perm_service_grants, public.perm_user_quadrants, public.perm_user_technologies
  TO authenticated;
GRANT ALL ON TABLE public.perm_audit, public.perm_groups, public.perm_group_members,
  public.perm_group_quadrants, public.perm_group_technologies, public.perm_services,
  public.perm_service_grants, public.perm_user_quadrants, public.perm_user_technologies
  TO service_role;
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='S' AND c.relname LIKE 'perm\_%' ESCAPE '\'
  LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated', s.relname);
    EXECUTE format('GRANT ALL ON SEQUENCE public.%I TO service_role', s.relname);
  END LOOP;
END $$;
