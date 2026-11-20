-- Dependencies page V2.1 (owner request 2026-11-20; spec/SPEC-dependencies-map.md).
-- Four new relation types: alternative_to, part_of, built_on, conflicts_with.
-- Changing relations no longer requires a reason (still optional and still logged);
-- changing the review date still requires one. Both functions are otherwise unchanged.

CREATE OR REPLACE FUNCTION public.stewardship_upsert(_item text, _p jsonb, _expected_revision integer, _reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE cur public.technology_stewardship; nxt date; rev integer; rel jsonb; rels jsonb; deps text[]; existed boolean;
BEGIN
 IF NOT (public.feature_allowed('reviews',auth.uid()) OR public.feature_allowed('dependencies',auth.uid())) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
  IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item) THEN RAISE EXCEPTION 'unknown technology'; END IF;
  PERFORM 1 FROM public.radar_items WHERE id = _item FOR UPDATE;
  SELECT * INTO cur FROM public.technology_stewardship WHERE item_id = _item FOR UPDATE;
  existed := FOUND;
  IF NOT existed AND coalesce(_expected_revision, 0) <> 0 THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001'; END IF;
  IF existed AND cur.revision <> coalesce(_expected_revision, -1) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001'; END IF;
  IF _p ? 'relations' THEN
    rels := _p->'relations';
  ELSE
    SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO rels
      FROM jsonb_array_elements(coalesce(cur.relations, '[]'::jsonb)) r WHERE r->>'type' <> 'depends_on';
    SELECT rels || coalesce(jsonb_agg(jsonb_build_object('target', d, 'type', 'depends_on', 'note', '')), '[]'::jsonb)
      INTO rels FROM jsonb_array_elements_text(coalesce(_p->'dependencies', '[]'::jsonb)) d;
  END IF;
  IF jsonb_typeof(rels) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'relations must be an array'; END IF;
  IF jsonb_array_length(rels) > 50 THEN RAISE EXCEPTION 'at most 50 relations'; END IF;
  FOR rel IN SELECT value FROM jsonb_array_elements(rels) LOOP
    IF jsonb_typeof(rel) IS DISTINCT FROM 'object'
       OR jsonb_typeof(rel->'target') IS DISTINCT FROM 'string'
       OR coalesce(rel->>'type', '') NOT IN ('depends_on','replaces','integrates_with','alternative_to','part_of','built_on','conflicts_with')
       OR jsonb_typeof(rel->'note') IS DISTINCT FROM 'string'
       OR length(rel->>'note') > 280
       OR NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = rel->>'target') THEN
      RAISE EXCEPTION 'invalid relation';
    END IF;
  END LOOP;
  -- Relation changes no longer need a reason (owner decision 2026-11-20); every change is still logged in review_events.
  SELECT coalesce(array_agg(DISTINCT r->>'target'), '{}') INTO deps FROM jsonb_array_elements(rels) r WHERE r->>'type' = 'depends_on';
  nxt := nullif(_p->>'next_review', '')::date;
  IF existed AND nxt IS DISTINCT FROM cur.next_review AND length(trim(coalesce(_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'a reason is required to change the review date';
  END IF;
  INSERT INTO public.technology_stewardship AS t(item_id, owner_user_id, owner_team, criticality, next_review, plan_kind,
    replacement_id, migration_milestone, sunset_date, dependencies, relations, adr_links, updated_by)
  VALUES (_item, nullif(_p->>'owner_user_id','')::uuid, coalesce(_p->>'owner_team',''), coalesce(_p->>'criticality','normal'), nxt,
    coalesce(_p->>'plan_kind','none'), nullif(_p->>'replacement_id',''), coalesce(_p->>'migration_milestone',''),
    nullif(_p->>'sunset_date','')::date,
    deps, rels,
    coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(_p->'adr_links','[]'::jsonb))), '{}'), auth.uid())
  ON CONFLICT (item_id) DO UPDATE SET owner_user_id = excluded.owner_user_id, owner_team = excluded.owner_team,
    criticality = excluded.criticality, next_review = excluded.next_review, plan_kind = excluded.plan_kind,
    replacement_id = excluded.replacement_id, migration_milestone = excluded.migration_milestone, sunset_date = excluded.sunset_date,
    dependencies = excluded.dependencies, relations = excluded.relations, adr_links = excluded.adr_links, revision = t.revision + 1, updated_at = now(), updated_by = auth.uid()
  RETURNING revision INTO rev;
  IF EXISTS (SELECT 1 FROM unnest(coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(_p->'adr_links','[]'::jsonb))), '{}')) u WHERE u !~ '^https://') THEN
    RAISE EXCEPTION 'ADR links must be https URLs';
  END IF;
  IF NOT existed OR nxt IS DISTINCT FROM cur.next_review THEN
    INSERT INTO public.review_events(item_id, kind, old_date, new_date, reason, actor) VALUES (_item, 'set', cur.next_review, nxt, coalesce(_reason,''), auth.uid());
  END IF;
  INSERT INTO public.review_events(item_id, kind, reason, detail, actor)
  VALUES (_item, 'plan', coalesce(_reason,''), _p - 'next_review', auth.uid());
  RETURN rev;
END $function$;

CREATE OR REPLACE FUNCTION public.radar_relations_public()
 RETURNS TABLE(source text, target text, type text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    AND e.type IN ('depends_on', 'replaces', 'integrates_with', 'alternative_to', 'part_of', 'built_on', 'conflicts_with')
    AND e.target IS NOT NULL
    AND e.source <> e.target
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.source)
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.target)
  ORDER BY e.source, e.target, e.type
  LIMIT 5000;
$function$;
