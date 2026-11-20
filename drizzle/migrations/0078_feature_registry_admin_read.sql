GRANT SELECT ON public.feature_registry TO authenticated;
GRANT ALL ON public.feature_registry TO service_role;
DROP POLICY IF EXISTS feature_registry_active_admin_read ON public.feature_registry;
CREATE POLICY feature_registry_active_admin_read ON public.feature_registry
  FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));