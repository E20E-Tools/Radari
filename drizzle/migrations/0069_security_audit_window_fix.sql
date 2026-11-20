-- Security audit: default end of the window includes events written in the current transaction/minute.
CREATE OR REPLACE FUNCTION public.security_events_search(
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
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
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

CREATE OR REPLACE FUNCTION public.security_summary(_from timestamptz DEFAULT NULL, _to timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _admin boolean := public.security_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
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
