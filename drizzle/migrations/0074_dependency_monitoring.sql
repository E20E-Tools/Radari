-- Dependency vulnerability monitoring (feature `dependency_monitoring`).
-- Service-role ingestion of bounded CI scan summaries with replay protection and stable per-advisory
-- dedup. Readers: active admins + security viewers. Admin in-app notices are OFF by default
-- (dependency_monitor_settings.notices_enabled) and must stay off until the live-notice hold is lifted.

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
 ('dependency_monitoring',false,'{}','{}')
) v(key, core, depends_on, depends_on_any);

INSERT INTO public.feature_registry (key, core, default_on, depends_on, depends_on_any)
SELECT key, core, default_on, depends_on, depends_on_any FROM public.feature_registry_defaults
WHERE key = 'dependency_monitoring' ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.dependency_monitor_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  notices_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.dependency_monitor_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
GRANT ALL ON public.dependency_monitor_settings TO service_role;
ALTER TABLE public.dependency_monitor_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.dependency_scan_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  repository text NOT NULL CHECK (repository ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'),
  workflow text NOT NULL CHECK (length(workflow) BETWEEN 1 AND 100),
  run_id bigint NOT NULL CHECK (run_id > 0),
  run_attempt int NOT NULL CHECK (run_attempt BETWEEN 1 AND 100),
  head_sha text NOT NULL CHECK (head_sha ~ '^[0-9a-f]{40}$'),
  event text NOT NULL CHECK (event IN ('schedule','push','workflow_dispatch','release')),
  scan_status text NOT NULL CHECK (scan_status IN ('complete','incomplete')),
  incomplete_reasons text[] NOT NULL DEFAULT '{}' CHECK (cardinality(incomplete_reasons) <= 20),
  counts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(counts) <= 2048),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (repository, run_id, run_attempt)
);
GRANT ALL ON public.dependency_scan_reports TO service_role;
ALTER TABLE public.dependency_scan_reports ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.dependency_advisories (
  fingerprint text PRIMARY KEY CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  package text NOT NULL CHECK (length(package) BETWEEN 1 AND 214),
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 100),
  advisory_id text NOT NULL CHECK (advisory_id ~ '^(GHSA(-[23456789cfghjmpqrvwx]{4}){3}|CVE-[0-9]{4}-[0-9]{4,7}|NPM-[0-9]{1,10})$'),
  severity text NOT NULL CHECK (severity IN ('low','moderate','high','critical','unknown')),
  exposure text NOT NULL CHECK (exposure IN ('production','development','unknown')),
  patched_version text CHECK (patched_version IS NULL OR length(patched_version) <= 100),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_report_id bigint REFERENCES public.dependency_scan_reports(id),
  notified_at timestamptz
);
GRANT ALL ON public.dependency_advisories TO service_role;
ALTER TABLE public.dependency_advisories ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.dependency_ingest_nonces (
  nonce text PRIMARY KEY CHECK (nonce ~ '^[A-Za-z0-9_-]{22,64}$'),
  received_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.dependency_ingest_nonces TO service_role;
ALTER TABLE public.dependency_ingest_nonces ENABLE ROW LEVEL SECURITY;

-- No policies: tables are reachable only through the definer functions below.

CREATE FUNCTION public.dependency_scan_ingest(_report jsonb, _nonce text, _sent_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _id bigint; _f jsonb; _fp text; _new boolean; _sev text; _notify boolean; _new_count int := 0;
  _notified int := 0; _n int;
BEGIN
  IF _sent_at IS NULL OR _sent_at < now() - interval '10 minutes' OR _sent_at > now() + interval '2 minutes' THEN
    RAISE EXCEPTION 'stale_request' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(_report) <> 'object' OR pg_column_size(_report) > 262144 THEN
    RAISE EXCEPTION 'invalid_report' USING ERRCODE = '22023';
  END IF;
  _n := jsonb_array_length(coalesce(_report->'findings','[]'::jsonb));
  IF _n > 500 THEN RAISE EXCEPTION 'too_many_findings' USING ERRCODE = '22023'; END IF;
  DELETE FROM public.dependency_ingest_nonces WHERE received_at < now() - interval '1 day';
  BEGIN
    INSERT INTO public.dependency_ingest_nonces(nonce) VALUES (_nonce);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'replay' USING ERRCODE = '22023';
  END;
  BEGIN
    INSERT INTO public.dependency_scan_reports(repository, workflow, run_id, run_attempt, head_sha, event,
      scan_status, incomplete_reasons, counts)
    VALUES (_report->>'repository', _report->>'workflow', (_report->>'run_id')::bigint,
      (_report->>'run_attempt')::int, _report->>'sha', _report->>'event', _report->>'scan_status',
      ARRAY(SELECT left(x, 120) FROM jsonb_array_elements_text(coalesce(_report->'incomplete_reasons','[]')) x),
      jsonb_build_object('findings', _n))
    RETURNING id INTO _id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'replay' USING ERRCODE = '22023';
  END;
  SELECT s.notices_enabled AND public.feature_enabled('dependency_monitoring') INTO _notify
  FROM public.dependency_monitor_settings s WHERE s.id;
  FOR _f IN SELECT * FROM jsonb_array_elements(coalesce(_report->'findings','[]'::jsonb)) LOOP
    _sev := _f->>'severity';
    _fp := encode(sha256(convert_to(concat_ws('|', _f->>'package', _f->>'version', _f->>'advisory_id'), 'UTF8')), 'hex');
    INSERT INTO public.dependency_advisories(fingerprint, package, version, advisory_id, severity, exposure,
      patched_version, last_report_id)
    VALUES (_fp, _f->>'package', _f->>'version', _f->>'advisory_id', _sev, _f->>'exposure',
      nullif(_f->>'patched', ''), _id)
    ON CONFLICT (fingerprint) DO UPDATE SET last_seen_at = now(), last_report_id = _id,
      severity = EXCLUDED.severity, exposure = EXCLUDED.exposure, patched_version = EXCLUDED.patched_version
    RETURNING (xmax = 0) INTO _new;
    IF _new THEN _new_count := _new_count + 1; END IF;
    IF coalesce(_notify, false) AND _sev IN ('high','critical') THEN
      UPDATE public.dependency_advisories SET notified_at = now()
       WHERE fingerprint = _fp AND notified_at IS NULL;
      IF FOUND THEN
        PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
          WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)), 'dep:' || _fp, 'ops_alert', NULL,
          left(format('Dependency advisory %s in %s@%s (%s, %s exposure)', _f->>'advisory_id',
            _f->>'package', _f->>'version', _sev, _f->>'exposure'), 300), '');
        _notified := _notified + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('report_id', _id, 'new_advisories', _new_count, 'notified', _notified);
END $$;
REVOKE ALL ON FUNCTION public.dependency_scan_ingest(jsonb, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dependency_scan_ingest(jsonb, text, timestamptz) TO service_role;

CREATE FUNCTION public.dependency_monitor_summary() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.feature_allowed('dependency_monitoring', auth.uid())
     OR NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'latest', (SELECT to_jsonb(r) - 'id' FROM public.dependency_scan_reports r ORDER BY received_at DESC LIMIT 1),
    'advisories', coalesce((SELECT jsonb_agg(to_jsonb(a) - 'fingerprint' - 'last_report_id' ORDER BY a.last_seen_at DESC)
       FROM (SELECT * FROM public.dependency_advisories ORDER BY last_seen_at DESC LIMIT 200) a), '[]'::jsonb),
    'notices_enabled', (SELECT notices_enabled FROM public.dependency_monitor_settings WHERE id));
END $$;
REVOKE ALL ON FUNCTION public.dependency_monitor_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dependency_monitor_summary() TO authenticated, service_role;