-- Security Audit Dashboard (feature `security_audit`): read-only unified view over existing
-- security sources plus an append-only security_events table, admin-granted security viewers,
-- and a 180-day archive-then-prune function (service role only, dry run by default, never scheduled).
-- (0067 was an accidental empty placeholder; this is the real change.)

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
 ('security_audit',false,'{}','{}')
) v(key, core, depends_on, depends_on_any);

INSERT INTO public.feature_registry (key, core, default_on, depends_on, depends_on_any)
SELECT key, core, default_on, depends_on, depends_on_any FROM public.feature_registry_defaults
WHERE key = 'security_audit' ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.security_viewers (
  user_id uuid PRIMARY KEY,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.security_viewers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.security_viewers TO authenticated;
GRANT ALL ON public.security_viewers TO service_role;
ALTER TABLE public.security_viewers ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  category text NOT NULL CHECK (category IN
    ('unauthorized','permission_denied','rate_limit','ai_security','admin_change','auth',
     'origin_rejected','csp_violation','suspicious')),
  severity text NOT NULL CHECK (severity IN ('info','low','medium','high','critical')),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 80),
  resource text NOT NULL DEFAULT '' CHECK (length(resource) <= 200),
  request_id text CHECK (request_id IS NULL OR request_id ~ '^[A-Za-z0-9._:-]{1,100}$'),
  user_id uuid,
  ip_hash text CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{16}$'),
  source text NOT NULL CHECK (length(source) BETWEEN 1 AND 40),
  trust text NOT NULL CHECK (trust IN ('server','client_reported')),
  details text NOT NULL DEFAULT '' CHECK (length(details) <= 500)
);
CREATE INDEX security_events_time_idx ON public.security_events (occurred_at DESC);
REVOKE ALL ON public.security_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.security_events TO service_role;
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.security_events_archive (
  id uuid PRIMARY KEY,
  occurred_at timestamptz NOT NULL,
  category text NOT NULL,
  severity text NOT NULL,
  action text NOT NULL,
  resource text NOT NULL,
  request_id text,
  user_id uuid,
  ip_hash text,
  source text NOT NULL,
  trust text NOT NULL,
  details text NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.security_events_archive FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.security_events_archive TO service_role;
ALTER TABLE public.security_events_archive ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.security_events_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'security_events' AND TG_OP = 'DELETE'
     AND current_setting('app.security_prune', true) = 'on'
     AND OLD.occurred_at < now() - interval '180 days'
     AND EXISTS (SELECT 1 FROM public.security_events_archive a WHERE a.id = OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'security events are append-only' USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.security_events_immutable() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER security_events_immutable BEFORE UPDATE OR DELETE ON public.security_events
  FOR EACH ROW EXECUTE FUNCTION public.security_events_immutable();
CREATE TRIGGER security_events_no_truncate BEFORE TRUNCATE ON public.security_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.security_events_immutable();
CREATE TRIGGER security_events_archive_immutable BEFORE UPDATE OR DELETE ON public.security_events_archive
  FOR EACH ROW EXECUTE FUNCTION public.security_events_immutable();
CREATE TRIGGER security_events_archive_no_truncate BEFORE TRUNCATE ON public.security_events_archive
  FOR EACH STATEMENT EXECUTE FUNCTION public.security_events_immutable();

CREATE FUNCTION public.security_is_viewer(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT _uid IS NOT NULL AND (public.is_active_admin(_uid) OR EXISTS (
    SELECT 1 FROM public.security_viewers v JOIN auth.users u ON u.id = v.user_id
    WHERE v.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now())))
$$;
REVOKE ALL ON FUNCTION public.security_is_viewer(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_is_viewer(uuid) TO service_role;

CREATE FUNCTION public.security_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('security_audit', auth.uid())
    AND public.security_is_viewer(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.security_access() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_access() TO authenticated, service_role;

CREATE FUNCTION public.security_require() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  IF NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN public.is_active_admin(auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.security_require() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_require() TO service_role;

CREATE POLICY "Admins and self read security viewers" ON public.security_viewers
  FOR SELECT TO authenticated
  USING (public.security_access() AND (user_id = auth.uid() OR public.is_active_admin(auth.uid())));
CREATE TRIGGER security_viewers_feature_write BEFORE INSERT OR UPDATE OR DELETE ON public.security_viewers
  FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('security_audit');

CREATE FUNCTION public.security_mask_email(_email text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN _email IS NULL OR _email = '' THEN NULL
    WHEN position('@' IN _email) < 2 THEN '***'
    ELSE left(_email, 1) || '***@' || split_part(_email, '@', 2) END
$$;
REVOKE ALL ON FUNCTION public.security_mask_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_mask_email(text) TO service_role;

CREATE FUNCTION public.security_viewer_set(_user uuid, _grant boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) THEN
    RAISE EXCEPTION 'unknown_user' USING ERRCODE = '22023';
  END IF;
  IF _grant THEN
    INSERT INTO public.security_viewers(user_id, granted_by) VALUES (_user, auth.uid())
      ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.security_viewers WHERE user_id = _user;
  END IF;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    CASE WHEN _grant THEN 'security.viewer_granted' ELSE 'security.viewer_revoked' END,
    _user::text, NULL, 'database', 'success');
END $$;
REVOKE ALL ON FUNCTION public.security_viewer_set(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_viewer_set(uuid, boolean) TO authenticated, service_role;

CREATE FUNCTION public.security_viewers_list()
RETURNS TABLE(user_id uuid, email text, granted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  RETURN QUERY SELECT v.user_id, u.email::text, v.granted_at
    FROM public.security_viewers v LEFT JOIN auth.users u ON u.id = v.user_id
    ORDER BY v.granted_at DESC LIMIT 500;
END $$;
REVOKE ALL ON FUNCTION public.security_viewers_list() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_viewers_list() TO authenticated, service_role;

CREATE FUNCTION public.security_event_record(
  _category text, _severity text, _action text, _resource text, _request_id text,
  _user uuid, _ip_hash text, _trust text, _details text, _source text DEFAULT 'server'
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _id uuid;
BEGIN
  INSERT INTO public.security_events(category, severity, action, resource, request_id, user_id,
    ip_hash, source, trust, details)
  VALUES (_category, _severity, left(coalesce(nullif(btrim(_action), ''), 'event'), 80),
    left(coalesce(_resource, ''), 200),
    CASE WHEN _request_id ~ '^[A-Za-z0-9._:-]{1,100}$' THEN _request_id END,
    _user,
    CASE WHEN _ip_hash ~ '^[0-9a-f]{16}$' THEN _ip_hash END,
    left(coalesce(nullif(btrim(_source), ''), 'server'), 40), _trust,
    left(regexp_replace(coalesce(_details, ''),
      '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 500))
  RETURNING id INTO _id;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.security_event_record(text, text, text, text, text, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_event_record(text, text, text, text, text, uuid, text, text, text, text) TO service_role;

CREATE FUNCTION public.security_event_source(_from timestamptz, _to timestamptz)
RETURNS TABLE(event_id text, occurred_at timestamptz, category text, severity text, action text,
  resource text, request_id text, user_id uuid, actor_email text, ip_hash text, source text,
  trust text, details text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _auth_rows bigint := 0;
BEGIN
  RETURN QUERY
  SELECT 'se:' || e.id::text, e.occurred_at, e.category, e.severity, e.action, e.resource,
    e.request_id, e.user_id, u.email::text, e.ip_hash, e.source, e.trust, e.details
  FROM public.security_events e LEFT JOIN auth.users u ON u.id = e.user_id
  WHERE e.occurred_at >= _from AND e.occurred_at < _to;

  RETURN QUERY
  SELECT 'aa:' || a.id::text, a.created_at,
    CASE
      WHEN a.action = 'admin.denied' THEN 'unauthorized'
      WHEN a.action = 'auth.recovery_alert' THEN 'suspicious'
      WHEN a.outcome = 'denied' THEN 'permission_denied'
      ELSE 'admin_change' END,
    CASE
      WHEN a.action IN ('admin.denied', 'auth.recovery_alert') THEN 'high'
      WHEN a.action ~ '^(role_|demote|suspend|security\.viewer)' THEN 'high'
      ELSE 'medium' END,
    a.action, coalesce(a.target, ''), a.request_id, a.user_id, a.email, NULL::text,
    'admin_activity'::text, CASE WHEN a.trusted THEN 'server' ELSE 'client_reported' END,
    coalesce(left(a.details, 300), '')
  FROM public.admin_activity a
  WHERE a.created_at >= _from AND a.created_at < _to
    AND (a.outcome = 'denied'
      OR a.action IN ('admin.denied', 'auth.recovery_alert', 'auth.recovery_signin', 'feature.toggle',
                      'editor_quadrants_set', 'demote', 'suspend')
      OR a.action ~ '^(role_|governance\.|committee\.manager_|security\.viewer_|ai\.block|ai\.release)');

  RETURN QUERY
  SELECT 'rl:' || md5(r.client_hash || '|' || r.endpoint || '|' || r.window_start::text),
    r.window_start, 'rate_limit'::text,
    CASE WHEN r.limited_count >= 100 THEN 'high' WHEN r.limited_count >= 10 THEN 'medium' ELSE 'low' END,
    'rate_limited'::text, r.endpoint, NULL::text, NULL::uuid, NULL::text, left(r.client_hash, 16),
    'api_rate_limits'::text, 'server'::text,
    r.limited_count::text || ' of ' || r.request_count::text || ' requests refused'
  FROM public.api_rate_limits r
  WHERE r.limited_count > 0 AND r.window_start >= _from AND r.window_start < _to;

  RETURN QUERY
  SELECT 'ai:' || s.id::text, s.occurred_at, 'ai_security'::text,
    CASE WHEN s.confidence = 'high' THEN 'high' ELSE 'low' END,
    left(s.code, 80), 'ai'::text, NULL::text, s.user_id, u.email::text, NULL::text,
    'ai_security_events'::text, 'server'::text, 'confidence ' || s.confidence
  FROM public.ai_security_events s LEFT JOIN auth.users u ON u.id = s.user_id
  WHERE s.occurred_at >= _from AND s.occurred_at < _to;

  BEGIN
    RETURN QUERY
    SELECT 'au:' || l.id::text, l.created_at, 'auth'::text,
      CASE WHEN l.payload->>'action' IN ('user_deleted', 'token_revoked', 'user_repeated_signup')
        THEN 'medium' ELSE 'info' END,
      left(l.payload->>'action', 80), 'auth'::text, NULL::text,
      CASE WHEN (l.payload->>'actor_id') ~ '^[0-9a-f-]{36}$' THEN (l.payload->>'actor_id')::uuid END,
      left(l.payload->>'actor_username', 254), NULL::text, 'auth_audit'::text, 'server'::text, ''::text
    FROM auth.audit_log_entries l
    WHERE l.created_at >= _from AND l.created_at < _to
      AND l.payload->>'action' IN ('login', 'logout', 'user_signedup', 'user_deleted', 'token_revoked',
        'user_recovery_requested', 'user_repeated_signup', 'user_updated_password', 'user_modified');
    GET DIAGNOSTICS _auth_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column THEN _auth_rows := -1;
  END;
  IF _auth_rows = -1 THEN
    RETURN QUERY
    SELECT 'ls:' || u.id::text, u.last_sign_in_at, 'auth'::text, 'info'::text, 'last_sign_in'::text,
      'auth'::text, NULL::text, u.id, u.email::text, NULL::text, 'auth_users'::text,
      'derived'::text, 'latest sign-in only'::text
    FROM auth.users u
    WHERE u.last_sign_in_at >= _from AND u.last_sign_in_at < _to;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.security_event_source(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_event_source(timestamptz, timestamptz) TO service_role;

CREATE FUNCTION public.security_events_search(
  _from timestamptz DEFAULT NULL, _to timestamptz DEFAULT NULL,
  _categories text[] DEFAULT NULL, _severities text[] DEFAULT NULL, _user uuid DEFAULT NULL,
  _resource text DEFAULT NULL, _q text DEFAULT NULL, _event_id text DEFAULT NULL,
  _limit integer DEFAULT 50, _offset integer DEFAULT 0
) RETURNS TABLE(event_id text, occurred_at timestamptz, category text, severity text, action text,
  resource text, request_id text, user_id uuid, actor text, ip_hash text, source text, trust text,
  details text, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _admin boolean := public.security_require();
  _t timestamptz := least(coalesce(_to, now()), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '30 days'), _t - interval '366 days');
  _lim integer := least(greatest(coalesce(_limit, 50), 1), 100);
  _off integer := least(greatest(coalesce(_offset, 0), 0), 10000);
  _qq text := nullif(left(btrim(coalesce(_q, '')), 100), '');
  _res text := nullif(left(btrim(coalesce(_resource, '')), 200), '');
BEGIN
  RETURN QUERY
  WITH s AS (
    SELECT x.* FROM public.security_event_source(_f, _t) x
    WHERE (_categories IS NULL OR cardinality(_categories) = 0 OR x.category = ANY(_categories))
      AND (_severities IS NULL OR cardinality(_severities) = 0 OR x.severity = ANY(_severities))
      AND (_user IS NULL OR x.user_id = _user)
      AND (_res IS NULL OR x.resource ILIKE '%' || replace(replace(replace(_res, '\', '\\'), '%', '\%'), '_', '\_') || '%')
      AND (_event_id IS NULL OR x.event_id = left(_event_id, 120))
      AND (_qq IS NULL OR concat_ws(' ', x.action, x.resource, x.details, x.request_id, x.category,
            CASE WHEN _admin THEN x.actor_email END)
          ILIKE '%' || replace(replace(replace(_qq, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  )
  SELECT s.event_id, s.occurred_at, s.category, s.severity, s.action, s.resource, s.request_id,
    s.user_id, CASE WHEN _admin THEN s.actor_email ELSE public.security_mask_email(s.actor_email) END,
    s.ip_hash, s.source, s.trust, s.details, count(*) OVER ()
  FROM s ORDER BY s.occurred_at DESC, s.event_id LIMIT _lim OFFSET _off;
END $$;
REVOKE ALL ON FUNCTION public.security_events_search(timestamptz, timestamptz, text[], text[], uuid, text, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_events_search(timestamptz, timestamptz, text[], text[], uuid, text, text, text, integer, integer) TO authenticated, service_role;

CREATE FUNCTION public.security_summary(_from timestamptz DEFAULT NULL, _to timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _admin boolean := public.security_require();
  _t timestamptz := least(coalesce(_to, now()), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '30 days'), _t - interval '366 days');
  _out jsonb;
BEGIN
  WITH src AS MATERIALIZED (SELECT * FROM public.security_event_source(_f, _t))
  SELECT jsonb_build_object(
    'from', _f, 'to', _t,
    'total', (SELECT count(*) FROM src),
    'byCategory', coalesce((SELECT jsonb_object_agg(c.category, c.n) FROM
        (SELECT x.category, count(*) n FROM src x GROUP BY 1) c), '{}'::jsonb),
    'bySeverity', coalesce((SELECT jsonb_object_agg(c.severity, c.n) FROM
        (SELECT x.severity, count(*) n FROM src x GROUP BY 1) c), '{}'::jsonb),
    'unauthorized', (SELECT count(*) FROM src x WHERE x.category IN ('unauthorized','permission_denied')),
    'suspicious', (SELECT count(*) FROM src x
        WHERE x.category IN ('suspicious','ai_security','origin_rejected') OR x.severity IN ('high','critical')),
    'failedLogins', NULL,
    'authSource', coalesce((SELECT max(x.source) FROM src x WHERE x.category = 'auth'), 'none'),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', d.d, 'count', d.n) ORDER BY d.d) FROM
        (SELECT date_trunc('day', x.occurred_at)::date d, count(*) n FROM src x GROUP BY 1) d), '[]'::jsonb),
    'topResources', coalesce((SELECT jsonb_agg(jsonb_build_object('resource', t.resource, 'count', t.n) ORDER BY t.n DESC, t.resource) FROM
        (SELECT x.resource, count(*) n FROM src x
          WHERE x.resource <> '' AND x.category IN ('unauthorized','permission_denied','rate_limit','origin_rejected')
          GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10) t), '[]'::jsonb),
    'recentCritical', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'eventId', r.event_id, 'occurredAt', r.occurred_at, 'category', r.category, 'severity', r.severity,
          'action', r.action, 'resource', r.resource, 'requestId', r.request_id,
          'actor', CASE WHEN _admin THEN r.actor_email ELSE public.security_mask_email(r.actor_email) END)
          ORDER BY r.occurred_at DESC) FROM
        (SELECT * FROM src x WHERE x.severity IN ('high','critical')
          ORDER BY x.occurred_at DESC LIMIT 10) r), '[]'::jsonb)
  ) INTO _out;
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.security_summary(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_summary(timestamptz, timestamptz) TO authenticated, service_role;

CREATE FUNCTION public.security_events_prune(_dry_run boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _cutoff timestamptz := now() - interval '180 days';
  _eligible bigint;
  _archived bigint := 0;
  _deleted bigint := 0;
BEGIN
  SELECT count(*) INTO _eligible FROM public.security_events WHERE occurred_at < _cutoff;
  IF coalesce(_dry_run, true) THEN
    RETURN jsonb_build_object('dryRun', true, 'cutoff', _cutoff, 'eligible', _eligible,
      'archived', 0, 'deleted', 0);
  END IF;
  INSERT INTO public.security_events_archive(id, occurred_at, category, severity, action, resource,
    request_id, user_id, ip_hash, source, trust, details)
  SELECT id, occurred_at, category, severity, action, resource, request_id, user_id, ip_hash,
    source, trust, details
  FROM public.security_events WHERE occurred_at < _cutoff
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS _archived = ROW_COUNT;
  PERFORM set_config('app.security_prune', 'on', true);
  DELETE FROM public.security_events e WHERE e.occurred_at < _cutoff
    AND EXISTS (SELECT 1 FROM public.security_events_archive a WHERE a.id = e.id);
  GET DIAGNOSTICS _deleted = ROW_COUNT;
  PERFORM set_config('app.security_prune', 'off', true);
  RETURN jsonb_build_object('dryRun', false, 'cutoff', _cutoff, 'eligible', _eligible,
    'archived', _archived, 'deleted', _deleted);
END $$;
REVOKE ALL ON FUNCTION public.security_events_prune(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_events_prune(boolean) TO service_role;
