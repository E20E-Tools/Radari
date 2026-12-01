-- Supabase performance advisor 0006 (multiple permissive policies), 1 Dec 2026. Staged; apply only
-- with owner approval. Each table has two permissive SELECT policies for `authenticated`;
-- PostgreSQL ORs them, so one policy whose condition ORs both originals grants exactly the same
-- rows, evaluated as one policy. The original expressions are kept word for word. The restrictive
-- feature switch on technology_requests (feature_service_read) is unchanged.

DROP POLICY "Admins and editors read change events" ON public.radar_change_events;
DROP POLICY "Role holders read trends" ON public.radar_change_events;
CREATE POLICY "Role holders read change events" ON public.radar_change_events
  FOR SELECT TO authenticated
  USING (
    public.can_edit_items((SELECT auth.uid()))
    OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
    OR public.has_role((SELECT auth.uid()), 'editor'::public.app_role)
    OR public.has_role((SELECT auth.uid()), 'viewer'::public.app_role)
  );

DROP POLICY "Committee members read requests" ON public.technology_requests;
DROP POLICY "Owners and admins read requests" ON public.technology_requests;
CREATE POLICY "Owners, committee and admins read requests" ON public.technology_requests
  FOR SELECT TO authenticated
  USING (
    public.can_edit_items((SELECT auth.uid()))
    OR user_id = (SELECT auth.uid())
    OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  );
