CREATE TABLE public.ai_trends_state (
 id integer PRIMARY KEY CHECK(id=1), report jsonb, updated_at timestamptz, period date,
 model text, provider_host text, paused text, lease_token uuid, lease_until timestamptz,
 weekly_enabled boolean NOT NULL DEFAULT false, last_request text
);
GRANT ALL ON public.ai_trends_state TO service_role;
ALTER TABLE public.ai_trends_state ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ai_trends_requests (request_key text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.ai_trends_requests TO service_role;
ALTER TABLE public.ai_trends_requests ENABLE ROW LEVEL SECURITY;
INSERT INTO public.ai_trends_state(id) VALUES(1);
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any)
 VALUES('ai_trends',false,false,ARRAY['ai','trends'],ARRAY[]::text[])
 ON CONFLICT (key) DO NOTHING;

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
 ('saved_views',false,'{dashboard}','{}'),('governance_committee',false,'{}','{}'),
 ('security_audit',false,'{}','{}'),('ops_monitoring',false,'{}','{}'),
 ('dependency_monitoring',false,'{}','{}'),('ai_trends',false,'{ai,trends}','{}')
) v(key, core, depends_on, depends_on_any);

CREATE FUNCTION public.ai_trends_read() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT public.feature_allowed('ai_trends',auth.uid()) THEN RAISE EXCEPTION 'feature_disabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
 RETURN (SELECT jsonb_build_object('report',report,'updatedAt',updated_at,'period',period,'paused',paused,'running',lease_token IS NOT NULL,'weeklyEnabled',weekly_enabled) FROM public.ai_trends_state WHERE id=1);
END $$;
REVOKE ALL ON FUNCTION public.ai_trends_read() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_trends_read() TO authenticated;

CREATE FUNCTION public.ai_trends_claim(_key text,_scheduled boolean,_period date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.ai_trends_state; token uuid; current_week date := date_trunc('week',now() AT TIME ZONE 'UTC')::date;
BEGIN
 IF NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF _scheduled IS NULL OR _period IS DISTINCT FROM current_week OR _key IS NULL OR length(_key)>80 OR _key !~ '^[A-Za-z0-9_-]{8,80}$' OR (_scheduled AND _key<>'cron-trends-en-'||current_week::text) THEN RETURN jsonb_build_object('ok',false,'code','bad_request'); END IF;
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1 FOR UPDATE;
 IF _scheduled AND NOT s.weekly_enabled THEN RETURN jsonb_build_object('ok',false,'code','weekly_disabled'); END IF;
 IF s.lease_token IS NOT NULL THEN
  IF s.lease_until>now() THEN RETURN jsonb_build_object('ok',false,'code','busy'); END IF;
  UPDATE public.ai_trends_state SET paused='unknown_outcome' WHERE id=1;
  RETURN jsonb_build_object('ok',false,'code','unknown_outcome');
 END IF;
 IF s.paused='unknown_outcome' THEN RETURN jsonb_build_object('ok',false,'code','unknown_outcome'); END IF;
 IF _scheduled AND s.paused IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','paused'); END IF;
 IF _scheduled AND s.updated_at IS NOT NULL AND s.updated_at>now()-interval '7 days' THEN RETURN jsonb_build_object('ok',false,'code','fresh'); END IF;
 INSERT INTO public.ai_trends_requests(request_key) VALUES(_key) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','duplicate'); END IF;
 token:=gen_random_uuid();
 UPDATE public.ai_trends_state SET lease_token=token,lease_until=now()+interval '10 minutes',last_request=_key,paused=NULL WHERE id=1;
 RETURN jsonb_build_object('ok',true,'token',token);
END $$;
REVOKE ALL ON FUNCTION public.ai_trends_claim(text,boolean,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_trends_claim(text,boolean,date) TO service_role;

CREATE FUNCTION public.ai_trends_finish(_token uuid,_report jsonb,_model text,_host text,_error text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.ai_trends_state;
BEGIN
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token OR s.lease_until<=now() THEN RETURN false; END IF;
 IF _report IS NOT NULL AND (_error IS NOT NULL OR jsonb_typeof(_report)<>'object' OR jsonb_typeof(_report->'technologies') IS DISTINCT FROM 'array' OR length(_report::text)>100000 OR length(_model)>200 OR length(_host)>250) THEN RAISE EXCEPTION 'invalid_report'; END IF;
 UPDATE public.ai_trends_state SET
  report=CASE WHEN _report IS NOT NULL THEN _report ELSE report END,
  updated_at=CASE WHEN _report IS NOT NULL THEN now() ELSE updated_at END,
  period=CASE WHEN _report IS NOT NULL THEN date_trunc('week',now() AT TIME ZONE 'UTC')::date ELSE period END,
  model=CASE WHEN _report IS NOT NULL THEN _model ELSE model END,
  provider_host=CASE WHEN _report IS NOT NULL THEN _host ELSE provider_host END,
  paused=CASE WHEN _report IS NOT NULL THEN NULL ELSE left(coalesce(_error,'unknown_outcome'),60) END,
  lease_token=NULL,lease_until=NULL WHERE id=1;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.ai_trends_finish(uuid,jsonb,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_trends_finish(uuid,jsonb,text,text,text) TO service_role;

ALTER FUNCTION public.ai_begin_scheduled(text,integer,text) RENAME TO ai_begin_scheduled_before_trends;
REVOKE ALL ON FUNCTION public.ai_begin_scheduled_before_trends(text,integer,text) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.ai_begin_scheduled(_key text,_input_chars integer,_model text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF _key LIKE 'cron-trends-%' THEN
  IF _key IS DISTINCT FROM 'cron-trends-en-'||date_trunc('week',now() AT TIME ZONE 'UTC')::date::text OR _input_chars IS NULL OR _input_chars<0 OR _input_chars>200000 THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
  IF NOT public.feature_enabled('ai') OR NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT EXISTS(SELECT 1 FROM public.ai_trends_state WHERE id=1 AND weekly_enabled AND paused IS NULL AND last_request=_key AND lease_token IS NOT NULL AND lease_until>now()) THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
  RETURN public.ai_begin_budget_core('00000000-0000-0000-0000-000000000000','assistant',_key,_input_chars,_model);
 END IF;
 RETURN public.ai_begin_scheduled_before_trends(_key,_input_chars,_model);
END $$;
REVOKE ALL ON FUNCTION public.ai_begin_scheduled(text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin_scheduled(text,integer,text) TO service_role;