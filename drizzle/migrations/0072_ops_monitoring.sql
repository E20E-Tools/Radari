-- Error & service monitoring (feature `ops_monitoring`): grouped, redacted error records and
-- service health checks with incidents. Readers: active admins + security viewers
-- (security_is_viewer). Writers: service role only via definer functions; admin status/threshold
-- changes are audited in admin_activity. 30-day prune is service-role only, dry run by default,
-- never scheduled.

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
 ('security_audit',false,'{}','{}'),('ops_monitoring',false,'{}','{}')
) v(key, core, depends_on, depends_on_any);

INSERT INTO public.feature_registry (key, core, default_on, depends_on, depends_on_any)
SELECT key, core, default_on, depends_on, depends_on_any FROM public.feature_registry_defaults
WHERE key = 'ops_monitoring' ON CONFLICT (key) DO NOTHING;

-- ---------- errors ----------
CREATE TABLE public.ops_error_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint text NOT NULL UNIQUE CHECK (fingerprint ~ '^[0-9a-f]{32}$'),
  category text NOT NULL CHECK (category IN
    ('frontend','unhandled_rejection','server','api','database','ai_provider','email','webhook','job')),
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  environment text NOT NULL CHECK (environment ~ '^[a-z0-9_-]{1,20}$'),
  app_version text NOT NULL DEFAULT '' CHECK (length(app_version) <= 40),
  module text NOT NULL CHECK (length(module) BETWEEN 1 AND 120),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
  stack text NOT NULL DEFAULT '' CHECK (length(stack) <= 4000),
  trust text NOT NULL CHECK (trust IN ('server','client_reported')),
  last_request_id text CHECK (last_request_id IS NULL OR last_request_id ~ '^[A-Za-z0-9._:-]{1,100}$'),
  occurrences bigint NOT NULL DEFAULT 1 CHECK (occurrences >= 1),
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','acknowledged','resolved','ignored')),
  status_by uuid,
  status_at timestamptz
);
CREATE INDEX ops_error_groups_last_seen_idx ON public.ops_error_groups (last_seen DESC);
REVOKE ALL ON public.ops_error_groups FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_error_groups TO service_role;
ALTER TABLE public.ops_error_groups ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ops_error_daily (
  group_id uuid NOT NULL REFERENCES public.ops_error_groups(id) ON DELETE CASCADE,
  day date NOT NULL,
  n bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, day)
);
REVOKE ALL ON public.ops_error_daily FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_error_daily TO service_role;
ALTER TABLE public.ops_error_daily ENABLE ROW LEVEL SECURITY;

-- ---------- services ----------
CREATE TABLE public.ops_services (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]{2,30}$'),
  label text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('active','passive')),
  enabled boolean NOT NULL DEFAULT true,
  interval_seconds integer NOT NULL DEFAULT 300 CHECK (interval_seconds BETWEEN 60 AND 86400),
  timeout_ms integer NOT NULL DEFAULT 5000 CHECK (timeout_ms BETWEEN 500 AND 15000),
  degraded_ms integer NOT NULL DEFAULT 1500 CHECK (degraded_ms BETWEEN 100 AND 15000),
  fail_threshold integer NOT NULL DEFAULT 2 CHECK (fail_threshold BETWEEN 1 AND 20),
  recover_threshold integer NOT NULL DEFAULT 2 CHECK (recover_threshold BETWEEN 1 AND 20),
  notify boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
REVOKE ALL ON public.ops_services FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_services TO service_role;
ALTER TABLE public.ops_services ENABLE ROW LEVEL SECURITY;
INSERT INTO public.ops_services(key, label, mode, interval_seconds, timeout_ms, degraded_ms) VALUES
 ('database','Database','active',300,5000,1500),
 ('auth','Sign-in service','active',300,5000,1500),
 ('ai_provider','AI provider','passive',900,5000,15000),
 ('email','Email delivery','passive',3600,5000,15000),
 ('webhooks','Team webhooks','passive',900,5000,10000)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.ops_service_state (
  service text PRIMARY KEY REFERENCES public.ops_services(key),
  status text NOT NULL DEFAULT 'unknown' CHECK (status IN ('operational','degraded','down','unknown')),
  consecutive_failures integer NOT NULL DEFAULT 0,
  consecutive_successes integer NOT NULL DEFAULT 0,
  failure_count bigint NOT NULL DEFAULT 0,
  last_checked_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_error_code text,
  last_latency_ms integer,
  open_incident uuid
);
REVOKE ALL ON public.ops_service_state FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_service_state TO service_role;
ALTER TABLE public.ops_service_state ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ops_health_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service text NOT NULL REFERENCES public.ops_services(key),
  checked_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN ('operational','degraded','down','unknown')),
  latency_ms integer CHECK (latency_ms IS NULL OR latency_ms BETWEEN 0 AND 600000),
  error_code text CHECK (error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,40}$'),
  source text NOT NULL CHECK (source IN ('scheduled','manual','passive'))
);
CREATE INDEX ops_health_checks_service_time_idx ON public.ops_health_checks (service, checked_at DESC);
REVOKE ALL ON public.ops_health_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_health_checks TO service_role;
ALTER TABLE public.ops_health_checks ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ops_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service text NOT NULL REFERENCES public.ops_services(key),
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  worst_status text NOT NULL CHECK (worst_status IN ('degraded','down')),
  last_error_code text,
  failed_checks integer NOT NULL DEFAULT 0
);
CREATE INDEX ops_incidents_started_idx ON public.ops_incidents (started_at DESC);
REVOKE ALL ON public.ops_incidents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_incidents TO service_role;
ALTER TABLE public.ops_incidents ENABLE ROW LEVEL SECURITY;

-- Locks: history rows are append-only; only the 30-day prune may delete (flag + age).
CREATE FUNCTION public.ops_history_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.ops_prune', true) = 'on' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'ops_incidents'
     AND current_setting('app.ops_write', true) = 'on' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'monitoring history is append-only' USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.ops_history_lock() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER ops_health_checks_lock BEFORE UPDATE OR DELETE ON public.ops_health_checks
  FOR EACH ROW EXECUTE FUNCTION public.ops_history_lock();
CREATE TRIGGER ops_health_checks_no_truncate BEFORE TRUNCATE ON public.ops_health_checks
  FOR EACH STATEMENT EXECUTE FUNCTION public.ops_history_lock();
CREATE TRIGGER ops_incidents_lock BEFORE UPDATE OR DELETE ON public.ops_incidents
  FOR EACH ROW EXECUTE FUNCTION public.ops_history_lock();
CREATE TRIGGER ops_incidents_no_truncate BEFORE TRUNCATE ON public.ops_incidents
  FOR EACH STATEMENT EXECUTE FUNCTION public.ops_history_lock();
CREATE TRIGGER ops_error_groups_no_truncate BEFORE TRUNCATE ON public.ops_error_groups
  FOR EACH STATEMENT EXECUTE FUNCTION public.ops_history_lock();

-- ---------- notifications: allow the ops_alert kind ----------
CREATE OR REPLACE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security','board','discussion','team_hold','committee','ops_alert') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
 INSERT INTO public.notification_outbox(event_key,kind,item_id,payload,processed_at,attempts)
 VALUES (_key,_kind,_item,jsonb_build_object('title_en',left(_en,300),'title_ar',''),now(),1)
 ON CONFLICT(event_key) DO NOTHING RETURNING id INTO _outbox;
 IF _outbox IS NULL THEN SELECT id INTO _outbox FROM public.notification_outbox WHERE event_key=_key; END IF;
 INSERT INTO public.notifications(user_id,outbox_id,dedupe_key,kind,item_id,title_en,title_ar,delivery,email_status)
 SELECT DISTINCT u.id,_outbox,_key,_kind,_item,left(_en,300),'',
   CASE WHEN coalesce(p.instant,true) THEN 'instant' ELSE 'digest' END,
   CASE WHEN coalesce(p.email_requested,false) THEN 'unavailable' ELSE 'not_requested' END
 FROM unnest(_user_ids) AS u(id)
 LEFT JOIN public.notification_preferences p ON p.user_id=u.id
 WHERE u.id IS NOT NULL AND NOT coalesce(p.unsubscribed_all,false)
 ON CONFLICT(user_id,dedupe_key) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.notify_users(uuid[], text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_users(uuid[], text, text, text, text, text) TO service_role;

CREATE FUNCTION public.ops_notify_admins(_key text, _item text, _text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.feature_enabled('ops_monitoring') THEN RETURN; END IF;
  PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
    WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)), _key, 'ops_alert', _item, _text, '');
END $$;
REVOKE ALL ON FUNCTION public.ops_notify_admins(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_notify_admins(text, text, text) TO service_role;

-- ---------- access ----------
CREATE FUNCTION public.ops_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('ops_monitoring', auth.uid())
    AND public.security_is_viewer(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.ops_access() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_access() TO authenticated, service_role;

-- Returns true for admins, false for read-only viewers; raises for everyone else.
CREATE FUNCTION public.ops_require() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('ops_monitoring', auth.uid());
  IF NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN public.is_active_admin(auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.ops_require() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_require() TO service_role;

CREATE FUNCTION public.ops_require_admin() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.ops_require() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.ops_require_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_require_admin() TO service_role;

-- ---------- error writes (service role) ----------
CREATE FUNCTION public.ops_error_record(
  _fingerprint text, _category text, _severity text, _environment text, _app_version text,
  _module text, _message text, _stack text, _trust text, _request_id text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _clean text := left(regexp_replace(coalesce(_message, ''),
    '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 500);
  _st text := left(regexp_replace(coalesce(_stack, ''),
    '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 4000);
  _id uuid;
  _inserted boolean;
  _prev text;
BEGIN
  _clean := regexp_replace(_clean, '[\w.+-]+@[\w-]+\.[\w.-]+', '[email]', 'g');
  _st := regexp_replace(_st, '[\w.+-]+@[\w-]+\.[\w.-]+', '[email]', 'g');
  IF _clean = '' THEN _clean := 'unknown error'; END IF;
  SELECT g.status INTO _prev FROM public.ops_error_groups g WHERE g.fingerprint = _fingerprint;
  INSERT INTO public.ops_error_groups AS g (fingerprint, category, severity, environment, app_version,
    module, message, stack, trust, last_request_id)
  VALUES (_fingerprint, _category, _severity, lower(left(coalesce(nullif(_environment,''),'production'),20)),
    left(coalesce(_app_version, ''), 40), left(coalesce(nullif(btrim(_module), ''), 'unknown'), 120),
    _clean, _st, _trust,
    CASE WHEN _request_id ~ '^[A-Za-z0-9._:-]{1,100}$' THEN _request_id END)
  ON CONFLICT (fingerprint) DO UPDATE SET
    occurrences = g.occurrences + 1,
    last_seen = now(),
    last_request_id = coalesce(EXCLUDED.last_request_id, g.last_request_id),
    app_version = EXCLUDED.app_version,
    -- server evidence outranks client reports; severity only escalates
    trust = CASE WHEN g.trust = 'server' OR EXCLUDED.trust = 'server' THEN 'server' ELSE 'client_reported' END,
    severity = CASE WHEN array_position(ARRAY['low','medium','high','critical'], EXCLUDED.severity)
        > array_position(ARRAY['low','medium','high','critical'], g.severity) THEN EXCLUDED.severity ELSE g.severity END,
    -- a resolved error that recurs is a regression and reopens; ignored stays ignored
    status = CASE WHEN g.status = 'resolved' THEN 'new' ELSE g.status END
  RETURNING g.id, (g.xmax = 0) INTO _id, _inserted;
  INSERT INTO public.ops_error_daily(group_id, day, n) VALUES (_id, (now() AT TIME ZONE 'utc')::date, 1)
    ON CONFLICT (group_id, day) DO UPDATE SET n = public.ops_error_daily.n + 1;
  IF _severity = 'critical' AND (_inserted OR _prev = 'resolved') THEN
    PERFORM public.ops_notify_admins('ops:error:' || _fingerprint || ':' || CASE WHEN _inserted THEN 'new'
      ELSE 'reopen:' || to_char(now(), 'YYYYMMDD') END, _id::text,
      'New critical error in ' || left(coalesce(nullif(btrim(_module), ''), 'unknown'), 80));
  END IF;
  RETURN jsonb_build_object('id', _id, 'new', _inserted);
END $$;
REVOKE ALL ON FUNCTION public.ops_error_record(text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_error_record(text, text, text, text, text, text, text, text, text, text) TO service_role;

-- ---------- error reads / admin status ----------
CREATE FUNCTION public.ops_errors_search(
  _from timestamptz DEFAULT NULL, _to timestamptz DEFAULT NULL, _severities text[] DEFAULT NULL,
  _categories text[] DEFAULT NULL, _statuses text[] DEFAULT NULL, _module text DEFAULT NULL,
  _environment text DEFAULT NULL, _q text DEFAULT NULL, _id uuid DEFAULT NULL,
  _limit integer DEFAULT 25, _offset integer DEFAULT 0
) RETURNS TABLE(id uuid, fingerprint text, category text, severity text, environment text,
  app_version text, module text, message text, stack text, trust text, last_request_id text,
  occurrences bigint, first_seen timestamptz, last_seen timestamptz, status text,
  status_at timestamptz, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _admin boolean := public.ops_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '7 days'), _t - interval '31 days');
  _lim integer := least(greatest(coalesce(_limit, 25), 1), 100);
  _off integer := least(greatest(coalesce(_offset, 0), 0), 5000);
  _qq text := nullif(left(btrim(coalesce(_q, '')), 100), '');
  _mod text := nullif(left(btrim(coalesce(_module, '')), 120), '');
BEGIN
  RETURN QUERY
  SELECT g.id, g.fingerprint, g.category, g.severity, g.environment, g.app_version, g.module,
    g.message, CASE WHEN _admin THEN g.stack ELSE ''::text END, g.trust, g.last_request_id,
    g.occurrences, g.first_seen, g.last_seen, g.status, g.status_at, count(*) OVER ()
  FROM public.ops_error_groups g
  WHERE g.last_seen >= _f AND g.first_seen < _t
    AND (_id IS NULL OR g.id = _id)
    AND (_severities IS NULL OR cardinality(_severities) = 0 OR g.severity = ANY(_severities))
    AND (_categories IS NULL OR cardinality(_categories) = 0 OR g.category = ANY(_categories))
    AND (_statuses IS NULL OR cardinality(_statuses) = 0 OR g.status = ANY(_statuses))
    AND (_environment IS NULL OR g.environment = left(_environment, 20))
    AND (_mod IS NULL OR g.module ILIKE '%' || replace(replace(replace(_mod, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    AND (_qq IS NULL OR concat_ws(' ', g.message, g.module, g.fingerprint, g.last_request_id)
      ILIKE '%' || replace(replace(replace(_qq, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ORDER BY g.last_seen DESC, g.id LIMIT _lim OFFSET _off;
END $$;
REVOKE ALL ON FUNCTION public.ops_errors_search(timestamptz, timestamptz, text[], text[], text[], text, text, text, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_errors_search(timestamptz, timestamptz, text[], text[], text[], text, text, text, uuid, integer, integer) TO authenticated, service_role;

CREATE FUNCTION public.ops_errors_summary(_from timestamptz DEFAULT NULL, _to timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _admin boolean := public.ops_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '7 days'), _t - interval '31 days');
  _out jsonb;
BEGIN
  WITH d AS MATERIALIZED (
    SELECT g.id, g.module, g.message, g.category, g.severity, g.status, g.first_seen, g.last_seen,
      x.day, x.n
    FROM public.ops_error_daily x JOIN public.ops_error_groups g ON g.id = x.group_id
    WHERE x.day >= (_f AT TIME ZONE 'utc')::date AND x.day <= (_t AT TIME ZONE 'utc')::date
  ), grp2 AS MATERIALIZED (
    SELECT d.id, d.module, d.message, d.category, d.severity, d.status, d.first_seen, d.last_seen,
      sum(d.n) AS n
    FROM d GROUP BY 1,2,3,4,5,6,7,8
  )
  SELECT jsonb_build_object(
    'from', _f, 'to', _t,
    'total', coalesce((SELECT sum(g.n) FROM grp2 g), 0),
    'groups', (SELECT count(*) FROM grp2),
    'criticalHigh', coalesce((SELECT sum(g.n) FROM grp2 g WHERE g.severity IN ('critical','high')), 0),
    'newGroups', (SELECT count(*) FROM grp2 g WHERE g.first_seen >= _f),
    'byStatus', coalesce((SELECT jsonb_object_agg(s.st, s.c) FROM
        (SELECT g.status AS st, count(*) c FROM grp2 g GROUP BY 1) s), '{}'::jsonb),
    'byModule', coalesce((SELECT jsonb_agg(jsonb_build_object('module', m.md, 'count', m.c) ORDER BY m.c DESC, m.md) FROM
        (SELECT g.module AS md, sum(g.n) c FROM grp2 g GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10) m), '[]'::jsonb),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', x.dy, 'count', x.c) ORDER BY x.dy) FROM
        (SELECT d.day AS dy, sum(d.n) c FROM d GROUP BY 1) x), '[]'::jsonb),
    'frequent', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'module', f.module,
        'message', f.message, 'severity', f.severity, 'status', f.status, 'count', f.n) ORDER BY f.n DESC) FROM
        (SELECT * FROM grp2 g ORDER BY g.n DESC, g.last_seen DESC LIMIT 8) f), '[]'::jsonb),
    'recentCritical', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'module', r.module,
        'message', r.message, 'severity', r.severity, 'status', r.status, 'lastSeen', r.last_seen) ORDER BY r.last_seen DESC) FROM
        (SELECT * FROM grp2 g WHERE g.severity IN ('critical','high') ORDER BY g.last_seen DESC LIMIT 8) r), '[]'::jsonb),
    'isAdmin', _admin
  ) INTO _out;
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.ops_errors_summary(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_errors_summary(timestamptz, timestamptz) TO authenticated, service_role;

CREATE FUNCTION public.ops_error_set_status(_id uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _old text;
BEGIN
  PERFORM public.ops_require_admin();
  IF _status IS NULL OR _status NOT IN ('new','acknowledged','resolved','ignored') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  SELECT g.status INTO _old FROM public.ops_error_groups g WHERE g.id = _id FOR UPDATE;
  IF _old IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF _old = _status THEN RETURN; END IF;
  UPDATE public.ops_error_groups SET status = _status, status_by = auth.uid(), status_at = now()
    WHERE id = _id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    'monitoring.error_status', _id::text, _old || ' -> ' || _status, 'database', 'success');
END $$;
REVOKE ALL ON FUNCTION public.ops_error_set_status(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_error_set_status(uuid, text) TO authenticated, service_role;

-- ---------- health writes (service role) ----------
CREATE FUNCTION public.ops_health_record(_service text, _status text, _latency integer, _code text, _source text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _label text; _notify boolean; _fail_t integer; _rec_t integer;
  _cur text; _fails integer; _succ integer; _fcount bigint;
  _lsucc timestamptz; _lfail timestamptz; _lcode text; _llat integer; _open uuid;
  _bad boolean := _status IN ('degraded','down');
  _good boolean := _status = 'operational';
  _code_ok text := CASE WHEN _code ~ '^[a-z0-9_]{1,40}$' THEN _code END;
  _event text := NULL;
  _inc uuid;
BEGIN
  SELECT s.label, s.notify, s.fail_threshold, s.recover_threshold INTO _label, _notify, _fail_t, _rec_t
    FROM public.ops_services s WHERE s.key = _service;
  IF _label IS NULL THEN RAISE EXCEPTION 'unknown_service' USING ERRCODE = '22023'; END IF;
  IF _status IS NULL OR _status NOT IN ('operational','degraded','down','unknown') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ops_health_checks(service, status, latency_ms, error_code, source)
  VALUES (_service, _status, CASE WHEN _latency BETWEEN 0 AND 600000 THEN _latency END, _code_ok,
    CASE WHEN _source IN ('scheduled','manual','passive') THEN _source ELSE 'scheduled' END);
  INSERT INTO public.ops_service_state(service) VALUES (_service) ON CONFLICT DO NOTHING;
  SELECT t.status, t.consecutive_failures, t.consecutive_successes, t.failure_count, t.last_success_at,
      t.last_failure_at, t.last_error_code, t.last_latency_ms, t.open_incident
    INTO _cur, _fails, _succ, _fcount, _lsucc, _lfail, _lcode, _llat, _open
    FROM public.ops_service_state t WHERE t.service = _service FOR UPDATE;

  IF _status <> 'unknown' THEN _llat := _latency; END IF;
  IF _bad THEN
    _fails := _fails + 1; _succ := 0; _fcount := _fcount + 1; _lfail := now();
    _lcode := coalesce(_code_ok, _lcode);
  ELSIF _good THEN
    _succ := _succ + 1; _fails := 0; _lsucc := now();
  END IF;

  PERFORM set_config('app.ops_write', 'on', true);
  IF _bad AND _open IS NULL AND _fails >= _fail_t THEN
    INSERT INTO public.ops_incidents(service, started_at, worst_status, last_error_code, failed_checks)
    VALUES (_service, now(), _status, _code_ok, _fails) RETURNING id INTO _inc;
    _open := _inc;
    _event := 'start';
  ELSIF _bad AND _open IS NOT NULL THEN
    UPDATE public.ops_incidents SET failed_checks = failed_checks + 1,
      last_error_code = coalesce(_code_ok, last_error_code),
      worst_status = CASE WHEN _status = 'down' THEN 'down' ELSE worst_status END
    WHERE id = _open;
  ELSIF _good AND _open IS NOT NULL AND _succ >= _rec_t THEN
    UPDATE public.ops_incidents SET ended_at = now() WHERE id = _open;
    _inc := _open;
    _open := NULL;
    _event := 'recovered';
  END IF;
  PERFORM set_config('app.ops_write', 'off', true);

  -- displayed status follows the thresholds: a single blip doesn't flip an operational service
  IF _open IS NOT NULL THEN
    _cur := CASE WHEN _bad THEN _status ELSE 'degraded' END;
  ELSIF _good THEN
    _cur := 'operational';
  ELSIF _bad AND _cur = 'unknown' THEN
    _cur := _status;
  END IF;

  UPDATE public.ops_service_state SET status = _cur,
    consecutive_failures = _fails, consecutive_successes = _succ, failure_count = _fcount,
    last_checked_at = now(), last_success_at = _lsucc, last_failure_at = _lfail,
    last_error_code = _lcode, last_latency_ms = _llat, open_incident = _open
  WHERE service = _service;

  IF _event IS NOT NULL AND _notify THEN
    PERFORM public.ops_notify_admins('ops:incident:' || _inc::text || ':' || _event, _inc::text,
      CASE WHEN _event = 'start' THEN _label || ' outage started' ELSE _label || ' recovered' END);
  END IF;
  RETURN jsonb_build_object('status', _cur, 'event', _event, 'incident', _inc);
END $$;
REVOKE ALL ON FUNCTION public.ops_health_record(text, text, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_health_record(text, text, integer, text, text) TO service_role;

-- Services due for a check (enabled, interval elapsed); stops excessive polling server-side.
CREATE FUNCTION public.ops_services_due(_force boolean DEFAULT false)
RETURNS TABLE(key text, mode text, timeout_ms integer, degraded_ms integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.key, s.mode, s.timeout_ms, s.degraded_ms FROM public.ops_services s
  LEFT JOIN public.ops_service_state t ON t.service = s.key
  WHERE s.enabled AND (t.last_checked_at IS NULL
    OR t.last_checked_at <= now() - make_interval(secs => CASE WHEN _force THEN 60 ELSE s.interval_seconds - 15 END))
  ORDER BY s.key
$$;
REVOKE ALL ON FUNCTION public.ops_services_due(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_services_due(boolean) TO service_role;

-- ---------- health reads / admin config ----------
CREATE FUNCTION public.ops_health_summary(_days integer DEFAULT 7) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _admin boolean := public.ops_require();
  _d integer := least(greatest(coalesce(_days, 7), 1), 30);
  _f timestamptz := now() - make_interval(days => _d);
  _out jsonb;
BEGIN
  SELECT jsonb_build_object(
    'days', _d,
    'isAdmin', _admin,
    'services', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'key', s.key, 'label', s.label, 'mode', s.mode, 'enabled', s.enabled,
        'status', CASE WHEN NOT s.enabled THEN 'unknown'
          WHEN t.last_checked_at IS NULL OR t.last_checked_at < now() - make_interval(secs => s.interval_seconds * 3)
            THEN 'unknown' ELSE t.status END,
        'stale', t.last_checked_at IS NULL OR t.last_checked_at < now() - make_interval(secs => s.interval_seconds * 3),
        'lastCheckedAt', t.last_checked_at, 'lastSuccessAt', t.last_success_at,
        'lastFailureAt', t.last_failure_at, 'lastErrorCode', t.last_error_code,
        'latencyMs', t.last_latency_ms, 'failureCount', coalesce(t.failure_count, 0),
        'openIncident', t.open_incident,
        'availability', (SELECT round(100.0 * count(*) FILTER (WHERE c.status IN ('operational','degraded'))
            / nullif(count(*) FILTER (WHERE c.status <> 'unknown'), 0), 2)
          FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f),
        'checks', (SELECT count(*) FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f),
        'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', x.dy, 'uptime', x.up, 'avgMs', x.ms, 'checks', x.cnt) ORDER BY x.dy)
          FROM (SELECT (c.checked_at AT TIME ZONE 'utc')::date AS dy,
              round(100.0 * count(*) FILTER (WHERE c.status IN ('operational','degraded'))
                / nullif(count(*) FILTER (WHERE c.status <> 'unknown'), 0), 2) AS up,
              round(avg(c.latency_ms))::int AS ms, count(*) AS cnt
            FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f GROUP BY 1) x), '[]'::jsonb),
        'config', CASE WHEN _admin THEN jsonb_build_object('intervalSeconds', s.interval_seconds,
          'timeoutMs', s.timeout_ms, 'degradedMs', s.degraded_ms, 'failThreshold', s.fail_threshold,
          'recoverThreshold', s.recover_threshold, 'notify', s.notify) END
      ) ORDER BY s.key) FROM public.ops_services s LEFT JOIN public.ops_service_state t ON t.service = s.key), '[]'::jsonb),
    'incidents', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'service', i.service,
        'startedAt', i.started_at, 'endedAt', i.ended_at, 'worstStatus', i.worst_status,
        'errorCode', i.last_error_code, 'failedChecks', i.failed_checks,
        'durationSeconds', extract(epoch FROM coalesce(i.ended_at, now()) - i.started_at)::bigint)
        ORDER BY i.started_at DESC) FROM (SELECT * FROM public.ops_incidents oi
          WHERE coalesce(oi.ended_at, now()) >= _f ORDER BY oi.started_at DESC LIMIT 50) i), '[]'::jsonb),
    'failures', coalesce((SELECT jsonb_agg(jsonb_build_object('service', c.service, 'checkedAt', c.checked_at,
        'status', c.status, 'errorCode', c.error_code, 'latencyMs', c.latency_ms) ORDER BY c.checked_at DESC)
        FROM (SELECT * FROM public.ops_health_checks hc WHERE hc.checked_at >= _f AND hc.status IN ('degraded','down')
          ORDER BY hc.checked_at DESC LIMIT 50) c), '[]'::jsonb)
  ) INTO _out;
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.ops_health_summary(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_health_summary(integer) TO authenticated, service_role;

CREATE FUNCTION public.ops_service_config_set(_service text, _interval integer, _timeout integer,
  _degraded integer, _fail integer, _recover integer, _notify boolean, _enabled boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _old record;
BEGIN
  PERFORM public.ops_require_admin();
  SELECT s.interval_seconds, s.timeout_ms, s.degraded_ms, s.fail_threshold, s.recover_threshold,
      s.notify, s.enabled INTO _old
    FROM public.ops_services s WHERE s.key = _service FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_service' USING ERRCODE = '22023'; END IF;
  UPDATE public.ops_services SET interval_seconds = _interval, timeout_ms = _timeout,
    degraded_ms = _degraded, fail_threshold = _fail, recover_threshold = _recover,
    notify = _notify, enabled = _enabled, updated_at = now(), updated_by = auth.uid()
  WHERE key = _service;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    'monitoring.service_config', _service,
    format('interval %s->%s, timeout %s->%s, degraded %s->%s, fail %s->%s, recover %s->%s, notify %s->%s, enabled %s->%s',
      _old.interval_seconds, _interval, _old.timeout_ms, _timeout, _old.degraded_ms, _degraded,
      _old.fail_threshold, _fail, _old.recover_threshold, _recover, _old.notify, _notify, _old.enabled, _enabled),
    'database', 'success');
END $$;
REVOKE ALL ON FUNCTION public.ops_service_config_set(text, integer, integer, integer, integer, integer, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_service_config_set(text, integer, integer, integer, integer, integer, boolean, boolean) TO authenticated, service_role;

-- ---------- retention: 30 days, dry run by default, never scheduled ----------
CREATE FUNCTION public.ops_monitoring_prune(_dry_run boolean DEFAULT true) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _cutoff timestamptz := now() - interval '30 days';
  _checks bigint; _incidents bigint; _errors bigint; _daily bigint;
BEGIN
  SELECT count(*) INTO _checks FROM public.ops_health_checks WHERE checked_at < _cutoff;
  SELECT count(*) INTO _incidents FROM public.ops_incidents WHERE ended_at IS NOT NULL AND ended_at < _cutoff;
  SELECT count(*) INTO _errors FROM public.ops_error_groups WHERE last_seen < _cutoff;
  SELECT count(*) INTO _daily FROM public.ops_error_daily WHERE day < (_cutoff AT TIME ZONE 'utc')::date;
  IF coalesce(_dry_run, true) THEN
    RETURN jsonb_build_object('dryRun', true, 'cutoff', _cutoff, 'checks', _checks,
      'incidents', _incidents, 'errorGroups', _errors, 'dailyRows', _daily);
  END IF;
  PERFORM set_config('app.ops_prune', 'on', true);
  DELETE FROM public.ops_health_checks WHERE checked_at < _cutoff;
  DELETE FROM public.ops_incidents i WHERE i.ended_at IS NOT NULL AND i.ended_at < _cutoff
    AND NOT EXISTS (SELECT 1 FROM public.ops_service_state s WHERE s.open_incident = i.id);
  DELETE FROM public.ops_error_daily WHERE day < (_cutoff AT TIME ZONE 'utc')::date;
  DELETE FROM public.ops_error_groups WHERE last_seen < _cutoff;
  PERFORM set_config('app.ops_prune', 'off', true);
  RETURN jsonb_build_object('dryRun', false, 'cutoff', _cutoff, 'checks', _checks,
    'incidents', _incidents, 'errorGroups', _errors, 'dailyRows', _daily);
END $$;
REVOKE ALL ON FUNCTION public.ops_monitoring_prune(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_monitoring_prune(boolean) TO service_role;

-- Admin-facing dry run only (counts); live deletion stays service-role and unscheduled.
CREATE FUNCTION public.ops_monitoring_prune_preview() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.ops_require_admin();
  RETURN public.ops_monitoring_prune(true);
END $$;
REVOKE ALL ON FUNCTION public.ops_monitoring_prune_preview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_monitoring_prune_preview() TO authenticated, service_role;
