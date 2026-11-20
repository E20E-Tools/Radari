-- Superseded: installed as drizzle/migrations/0077_feature_controls_gates.sql. No flag values or user data changed.
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any) VALUES
('radar_home',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('tech_detail',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('technologies_list',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('sections',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('search_palette',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('compare',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('inspector',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('follows',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('discussion',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('team_usage',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('history',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('timeline',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('decision_links',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('trends',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('requests',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('assessments',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('reviews',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('dashboard',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('saved_views',false,true,ARRAY['dashboard']::text[],ARRAY[]::text[]),
('dependencies',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('governance_center',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('governance_committee',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('security_audit',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('ops_monitoring',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('dependency_monitoring',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('ai',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('ai_insights',false,true,ARRAY['ai']::text[],ARRAY[]::text[]),
('ai_trends',false,false,ARRAY['ai','trends']::text[],ARRAY[]::text[]),
('ai_assistant',false,true,ARRAY['ai']::text[],ARRAY[]::text[]),
('ai_analyst',false,true,ARRAY['ai']::text[],ARRAY[]::text[]),
('ai_monthly_review',false,true,ARRAY['ai']::text[],ARRAY[]::text[]),
('ai_suggest_email',false,false,ARRAY['ai_monthly_review']::text[],ARRAY[]::text[]),
('ai_classify',false,true,ARRAY['ai']::text[],ARRAY[]::text[]),
('excel_import',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('demo_data',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('git_sync',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('reports_activity',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('appearance',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('backups',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('settings_access',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('identity_security',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('help',true,true,ARRAY[]::text[],ARRAY[]::text[]),
('public_api',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('public_export_feed',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('embed',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('integrations_center',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('webhooks',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('adr_viewer',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('sso',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('api_keys',false,true,ARRAY[]::text[],ARRAY['public_api','git_sync']::text[]),
('weekly_digest',false,true,ARRAY['follows']::text[],ARRAY[]::text[]),
('qr_share',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('print_pdf',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('intro_video',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('help_booklet',false,true,ARRAY[]::text[],ARRAY[]::text[]),
('visitor_analytics',false,true,ARRAY[]::text[],ARRAY[]::text[])
ON CONFLICT(key) DO UPDATE SET core=excluded.core,default_on=excluded.default_on,depends_on=excluded.depends_on,depends_on_any=excluded.depends_on_any;
CREATE OR REPLACE VIEW public.feature_registry_defaults AS SELECT key,core,default_on,depends_on,depends_on_any FROM public.feature_registry;
REVOKE ALL ON public.feature_registry_defaults FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.feature_registry_defaults TO service_role;

-- Reviewing retained suggestions is independent of generating the next monthly report.
-- Forward-only change prepared for separate production approval.
-- Applied by scripts/db-test.ts ONLY on its disposable, socket-only local database.
CREATE OR REPLACE FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM public.feature_require_operation('ai_analyst');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $$;

REVOKE ALL ON FUNCTION public.ai_suggestion_review_item(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_suggestion_review_item(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.demo_snapshot_build()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.feature_require_operation('demo_data');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'format', 'e20e-radar-demo', 'version', 1, 'generated_at', now(),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'sort', sort, 'data', data) ORDER BY sort, id) FROM radar_items), '[]'::jsonb),
    'categories', coalesce((SELECT value FROM radar_config WHERE key='categories'), '[]'::jsonb),
    'settings', coalesce((SELECT value - 'requireAdminMfa' FROM radar_config WHERE key='settings'), '{}'::jsonb),
    'stewardship', coalesce((SELECT jsonb_agg(to_jsonb(s) - 'owner_user_id' - 'updated_by' - 'revision' - 'updated_at' ORDER BY item_id) FROM technology_stewardship s), '[]'::jsonb)
  );
END $$;

CREATE OR REPLACE FUNCTION public.demo_snapshot_capture(_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d jsonb; nid uuid;
BEGIN
  PERFORM public.feature_require_operation('demo_data');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  d := public.demo_snapshot_build();
  INSERT INTO demo_snapshots(created_by, note, item_count, data)
  VALUES (auth.uid(), left(coalesce(_note,''), 200), jsonb_array_length(d->'items'), d)
  RETURNING id INTO nid;
  RETURN nid;
END $$;

REVOKE ALL ON FUNCTION public.demo_snapshot_build(), public.demo_snapshot_capture(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demo_snapshot_build(), public.demo_snapshot_capture(text) TO authenticated;
ALTER POLICY demo_snapshots_admin_read ON public.demo_snapshots
 USING (public.is_active_admin(auth.uid()) AND public.feature_allowed('demo_data', auth.uid()));
