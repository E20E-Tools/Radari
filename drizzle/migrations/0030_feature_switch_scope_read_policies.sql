DROP POLICY IF EXISTS feature_registry_read ON public.feature_registry;
DROP POLICY IF EXISTS feature_flags_realtime_read ON public.feature_flags;
CREATE POLICY feature_flags_realtime_read_visitors ON public.feature_flags
  FOR SELECT TO anon USING (audience = 'everyone');
CREATE POLICY feature_flags_realtime_read_signed_in ON public.feature_flags
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);