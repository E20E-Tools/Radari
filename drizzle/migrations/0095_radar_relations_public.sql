-- Public relationship lines for the home radar (owner request 2026-11-11: guests see the lines too).
-- Adds one read-only SECURITY DEFINER function. It returns ONLY (source, target, type) for recorded
-- relationships whose two technologies are both visible on the public radar (radar_items_public,
-- which already follows the approved-only publishing policy). Notes, owners, teams, reviews, ADR
-- links and every other stewardship field stay private; the table's RLS and grants are unchanged.
-- Turning the Dependency map feature off (feature_enabled('dependencies')) returns no rows.
-- Creates no table, changes no rows. Reversible: DROP FUNCTION public.radar_relations_public();
-- On approval: apply byte-for-byte as the next drizzle migration, refresh the test snapshot and add
-- radar_relations_public() to the client-callable function list in src/lib/rls.db.test.ts.
CREATE OR REPLACE FUNCTION public.radar_relations_public()
RETURNS TABLE(source text, target text, type text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  WITH edges AS (
    SELECT s.item_id AS source, r.value->>'target' AS target, r.value->>'type' AS type
    FROM public.technology_stewardship s
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(s.relations) = 'array' THEN s.relations ELSE '[]'::jsonb END) AS r(value)
    WHERE jsonb_typeof(r.value) = 'object'
    UNION
    SELECT s.item_id, d.target, 'depends_on'
    FROM public.technology_stewardship s
    CROSS JOIN LATERAL unnest(s.dependencies) AS d(target)
  )
  SELECT e.source, e.target, e.type
  FROM edges e
  WHERE public.feature_enabled('dependencies')
    AND e.type IN ('depends_on', 'replaces', 'integrates_with')
    AND e.target IS NOT NULL
    AND e.source <> e.target
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.source)
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.target)
  ORDER BY e.source, e.target, e.type
  LIMIT 5000;
$$;
ALTER FUNCTION public.radar_relations_public() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.radar_relations_public() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.radar_relations_public() TO anon, authenticated, service_role;
