-- Part A: one row per connector so admin saves persist.
ALTER TABLE public.integration_connectors DISABLE TRIGGER integration_service_write;
INSERT INTO public.integration_connectors (key, enabled, sync_approved, status, config)
SELECT k, false, false, 'not_configured', '{}'::jsonb
FROM unnest(ARRAY['entra','github','gitlab','jira','azure_devops','teams','slack','backstage']) AS k
ON CONFLICT (key) DO NOTHING;
ALTER TABLE public.integration_connectors ENABLE TRIGGER integration_service_write;

-- Part B: no secrets stored in the database.
UPDATE public.ai_provider_settings SET api_key = '', key_last4 = '', key_base_url = '' WHERE coalesce(api_key, '') <> '';
ALTER TABLE public.ai_provider_settings ADD CONSTRAINT ai_provider_settings_no_stored_key CHECK (api_key IS NULL OR api_key = '');
COMMENT ON COLUMN public.ai_provider_settings.api_key IS 'DEPRECATED: provider keys come only from server env secrets; must stay empty';
UPDATE public.email_server_settings SET password = NULL WHERE coalesce(password, '') <> '';
ALTER TABLE public.email_server_settings ADD CONSTRAINT email_server_settings_no_password CHECK (password IS NULL OR password = '');
COMMENT ON TABLE public.email_server_settings IS 'DEPRECATED: email server feature retired; kept empty';

-- Part C/D: registry list (adds saved_views, ai_insights; drops retired keys).
CREATE OR REPLACE VIEW public.feature_registry_defaults AS
SELECT v.key, v.core, true AS default_on, v.depends_on, v.depends_on_any
FROM (VALUES
 ('radar_home',true,'{}'::text[],'{}'::text[]),('tech_detail',true,'{}','{}'),
 ('technologies_list',false,'{}','{}'),('sections',false,'{}','{}'),('search_palette',false,'{}','{}'),
 ('compare',false,'{}','{}'),('inspector',false,'{}','{}'),('follows',false,'{}','{}'),
 ('history',false,'{}','{}'),('timeline',false,'{}','{}'),('decision_links',false,'{}','{}'),
 ('trends',false,'{}','{}'),('requests',false,'{}','{}'),('assessments',false,'{}','{}'),
 ('reviews',false,'{}','{}'),('dashboard',false,'{}','{}'),('dependencies',false,'{}','{}'),
 ('governance_center',true,'{}','{}'),('ai',false,'{}','{}'),('ai_assistant',false,'{ai}','{}'),
 ('ai_analyst',false,'{ai}','{}'),('ai_monthly_review',false,'{ai}','{}'),('ai_classify',false,'{ai}','{}'),
 ('ai_insights',false,'{ai}','{}'),
 ('excel_import',false,'{}','{}'),('git_sync',false,'{}','{}'),('reports_activity',false,'{}','{}'),
 ('appearance',true,'{}','{}'),('backups',true,'{}','{}'),('public_api',false,'{}','{}'),
 ('public_export_feed',false,'{}','{}'),('embed',false,'{}','{}'),('integrations_center',false,'{}','{}'),
 ('webhooks',false,'{}','{}'),('adr_viewer',false,'{}','{}'),('sso',false,'{}','{}'),
 ('api_keys',false,'{}','{public_api,git_sync}'),('weekly_digest',false,'{follows}','{}'),
 ('qr_share',false,'{}','{}'),('print_pdf',false,'{}','{}'),('intro_video',false,'{}','{}'),
 ('help_booklet',false,'{}','{}'),('visitor_analytics',false,'{}','{}'),
 ('discussion',false,'{}','{}'),('team_usage',false,'{}','{}'),
 ('saved_views',false,'{dashboard}','{}')
) v(key, core, depends_on, depends_on_any);

INSERT INTO public.feature_registry (key, core, default_on, depends_on, depends_on_any)
SELECT key, core, default_on, depends_on, depends_on_any FROM public.feature_registry_defaults
WHERE key IN ('saved_views','ai_insights') ON CONFLICT (key) DO NOTHING;

DELETE FROM public.feature_flags WHERE key IN ('editions','whats_new','board_review','email_server');
DELETE FROM public.feature_registry WHERE key IN ('editions','whats_new','board_review','email_server');

-- saved_views writes refused when the switch is off.
CREATE TRIGGER saved_views_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.saved_views
FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('saved_views');

-- Retired edition / release-note functions: no app caller; service_role only.
REVOKE EXECUTE ON FUNCTION public.radar_create_draft(text, date, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.radar_discard_draft(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.radar_publish(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.radar_set_current_edition(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.release_note_act(uuid, text, jsonb, integer, text) FROM PUBLIC, anon, authenticated;