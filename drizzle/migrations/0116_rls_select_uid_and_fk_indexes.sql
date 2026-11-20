-- Improvement batch 1, item 6: performance hygiene, no behaviour change.
-- (1) Every public RLS policy that calls auth.uid() directly is re-issued with (select auth.uid())
--     so Postgres evaluates it once per statement. ALTER POLICY keeps name, table, roles, command and
--     PERMISSIVE/RESTRICTIVE; only the bare auth.uid() token inside USING / WITH CHECK changes.
--     Occurrences already written as (SELECT auth.uid() ...) are left untouched.
-- (2) Btree indexes for public foreign keys without a covering index (19 at the time of writing):
--   ai_usage(price_version_id), committee_actions(owner_member_id), committee_attendance(member_id),
--   committee_recusals(member_id), committee_votes(member_id), dependency_advisories(last_report_id),
--   feature_flag_events(key), item_comments(item_id), item_comments(parent_id), notifications(outbox_id),
--   ops_incidents(service), perm_group_technologies(item_id), perm_service_grants(service_key),
--   perm_user_technologies(item_id), radar_current_publication(publication_id), team_usage(item_id),
--   tech_assessment_events(assessment_id), tech_assessment_scores(criterion_key),
--   webhook_deliveries(channel_id).
DO $$
DECLARE p record; stmt text; n integer := 0;
  pat constant text := '(?<!SELECT )auth\.uid\(\)';
BEGIN
  FOR p IN
    SELECT tablename, policyname, qual, with_check FROM pg_policies
    WHERE schemaname = 'public'
      AND (coalesce(qual, '') ~ pat OR coalesce(with_check, '') ~ pat)
    ORDER BY tablename, policyname
  LOOP
    stmt := format('ALTER POLICY %I ON public.%I', p.policyname, p.tablename);
    IF p.qual IS NOT NULL THEN
      stmt := stmt || ' USING (' || regexp_replace(p.qual, pat, '(select auth.uid())', 'g') || ')';
    END IF;
    IF p.with_check IS NOT NULL THEN
      stmt := stmt || ' WITH CHECK (' || regexp_replace(p.with_check, pat, '(select auth.uid())', 'g') || ')';
    END IF;
    EXECUTE stmt;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'rewrote % policies', n;
END $$;
DO $$
DECLARE t text[]; BEGIN
  FOREACH t SLICE 1 IN ARRAY ARRAY[
    ['ai_usage','price_version_id'], ['committee_actions','owner_member_id'],
    ['committee_attendance','member_id'], ['committee_recusals','member_id'],
    ['committee_votes','member_id'], ['dependency_advisories','last_report_id'],
    ['feature_flag_events','key'], ['item_comments','item_id'], ['item_comments','parent_id'],
    ['notifications','outbox_id'], ['ops_incidents','service'],
    ['perm_group_technologies','item_id'], ['perm_service_grants','service_key'],
    ['perm_user_technologies','item_id'], ['radar_current_publication','publication_id'],
    ['team_usage','item_id'], ['tech_assessment_events','assessment_id'],
    ['tech_assessment_scores','criterion_key'], ['webhook_deliveries','channel_id']
  ] LOOP
    IF to_regclass('public.' || t[1]) IS NOT NULL THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%I)', t[1] || '_' || t[2] || '_fk_idx', t[1], t[2]);
    END IF;
  END LOOP;
END $$;
