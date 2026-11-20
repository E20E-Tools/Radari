-- R02: preserve authenticated SELECT, mutation RPCs and quadrant trigger.
DROP POLICY IF EXISTS "Editors insert items" ON public.radar_items;
DROP POLICY IF EXISTS "Editors update items" ON public.radar_items;
DROP POLICY IF EXISTS "Editors delete items" ON public.radar_items;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.radar_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.radar_items TO authenticated;
GRANT ALL ON public.radar_items TO service_role;