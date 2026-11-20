-- Improvement batch E (owner-approved, additive): unmet-search report and technology-page feedback.
-- New tables are service-role only (RLS on, no client policies); clients read through admin-only
-- definer functions. No existing rows, policies or settings are changed. ingest_radar_event keeps
-- its live body and gains an optional result count (old three-argument calls still resolve).
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any)
VALUES ('unmet_searches',false,true,ARRAY['visitor_analytics'],'{}'),
 ('tech_feedback',false,true,'{}','{}'),
 ('tech_feedback_summary',false,false,ARRAY['tech_feedback','follows'],'{}') ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason)
VALUES ('unmet_searches',true,'everyone','Owner-approved batch E registration'),
 ('tech_feedback',true,'everyone','Owner-approved batch E registration'),
 ('tech_feedback_summary',false,'everyone','Owner-approved summary; live delivery held') ON CONFLICT(key) DO NOTHING;

-- Shared normalisation (mirrored by normalizeSearchQuery in src/lib/unmet-searches.ts).
CREATE FUNCTION public.search_query_normalize(_q text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=public,pg_temp AS $$
 SELECT nullif(btrim(left(btrim(regexp_replace(translate(regexp_replace(lower(coalesce(_q,'')),
 '[\u064B-\u065F\u0670\u0640]','','g'),'أإآٱىةؤئ','اااايهوي'),'\s+',' ','g')),120)),'')
$$;
REVOKE ALL ON FUNCTION public.search_query_normalize(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.search_query_normalize(text) TO service_role;

-- Queries that look like an email address or a long number are never stored.
CREATE FUNCTION public.search_query_storable(_q text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=public,pg_temp AS $$
 SELECT _q IS NOT NULL AND length(_q) BETWEEN 2 AND 120 AND _q !~ '@' AND _q !~ '[0-9٠-٩]{6,}'
$$;
REVOKE ALL ON FUNCTION public.search_query_storable(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.search_query_storable(text) TO service_role;

CREATE TABLE public.radar_search_misses (
 day date NOT NULL,
 query_norm text NOT NULL CHECK (length(query_norm) BETWEEN 2 AND 120),
 visitor text NOT NULL CHECK (visitor ~ '^[0-9a-f]{16}$'),
 hits integer NOT NULL DEFAULT 1 CHECK (hits > 0),
 last_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (day, query_norm, visitor)
);
COMMENT ON TABLE public.radar_search_misses IS 'Zero-result searches: normalised text + daily-salted visitor key only; 90-day retention.';
REVOKE ALL ON public.radar_search_misses FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.radar_search_misses TO service_role;
ALTER TABLE public.radar_search_misses ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.radar_search_miss_dismissals (
 query_norm text PRIMARY KEY CHECK (length(query_norm) BETWEEN 1 AND 120),
 dismissed_by uuid NOT NULL,
 dismissed_at timestamptz NOT NULL DEFAULT now(),
 reason text CHECK (reason IS NULL OR length(reason) <= 300)
);
REVOKE ALL ON public.radar_search_miss_dismissals FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.radar_search_miss_dismissals TO service_role;
ALTER TABLE public.radar_search_miss_dismissals ENABLE ROW LEVEL SECURITY;

DROP FUNCTION public.ingest_radar_event(text, text, text);
CREATE FUNCTION public.ingest_radar_event(_kind text, _query text, _client text, _results integer DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  _day date := (now() at time zone 'utc')::date;
  _hour timestamptz := date_trunc('hour', now());
  _salt text; _fp text; _hits int; _new int; _q text := nullif(trim(coalesce(_query, '')), ''); _norm text;
begin
  insert into public.radar_event_daily(day) values (_day) on conflict (day) do nothing;
  if _kind is null or _kind not in ('view', 'search', 'tech')
     or (_kind = 'view' and _q is not null)
     or (_kind = 'search' and (_q is null or length(_q) > 200))
     or (_kind = 'tech' and (_q is null or length(_q) > 120 or not exists (select 1 from public.radar_items_public where id = _q)))
     or (_results is not null and (_kind <> 'search' or _results < 0 or _results > 100000))
     or length(coalesce(_client, '')) > 600 then
    update public.radar_event_daily set rejected = rejected + 1 where day = _day;
    return 'rejected';
  end if;

  insert into public.radar_analytics_salt(day) values (_day) on conflict (day) do nothing;
  select salt into _salt from public.radar_analytics_salt where day = _day;
  _fp := encode(sha256(convert_to(_salt || '|' || coalesce(_client, ''), 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtext(_fp));

  insert into public.radar_event_limits(fingerprint, window_start, hits)
  values (_fp, date_trunc('minute', now()), 1)
  on conflict (fingerprint, window_start) do update set hits = public.radar_event_limits.hits + 1
  returning hits into _hits;
  if _hits > 30 then
    update public.radar_event_daily set throttled = throttled + 1 where day = _day;
    return 'throttled';
  end if;

  if exists (select 1 from public.radar_events where fingerprint = _fp and kind = _kind
             and created_at > now() - interval '30 minutes'
             and (_kind = 'view' or lower(query) = lower(_q))) then
    update public.radar_event_daily set duplicates = duplicates + 1 where day = _day;
    return 'duplicate';
  end if;

  insert into public.radar_events(kind, visitor_id, query, fingerprint) values (_kind, left(_fp, 12), _q, _fp);
  insert into public.radar_event_visitors(day, fingerprint) values (_day, _fp) on conflict do nothing;
  get diagnostics _new = row_count;
  update public.radar_event_daily set
    views = views + (_kind = 'view')::int,
    searches = searches + (_kind = 'search')::int,
    tech_views = tech_views + (_kind = 'tech')::int,
    unique_visitors = unique_visitors + _new
  where day = _day;
  insert into public.radar_event_hourly(hour, views, searches, tech_views)
    values (_hour, (_kind='view')::int, (_kind='search')::int, (_kind='tech')::int)
    on conflict (hour) do update set views = radar_event_hourly.views + excluded.views,
      searches = radar_event_hourly.searches + excluded.searches, tech_views = radar_event_hourly.tech_views + excluded.tech_views;
  if _kind = 'tech' then
    insert into public.radar_item_daily(day, item_id, views) values (_day, _q, 1)
      on conflict (day, item_id) do update set views = radar_item_daily.views + 1;
  end if;
  -- Batch E: zero-result searches keep only normalised text and a daily-salted visitor key.
  if _kind = 'search' and _results = 0 then
    _norm := public.search_query_normalize(_q);
    if public.search_query_storable(_norm) and public.feature_enabled('unmet_searches') then
      insert into public.radar_search_misses(day, query_norm, visitor) values (_day, _norm, left(_fp, 16))
        on conflict (day, query_norm, visitor) do update set hits = radar_search_misses.hits + 1, last_at = now();
    end if;
  end if;

  if random() < 0.05 then
    delete from public.radar_events where created_at < now() - interval '30 days';
    delete from public.radar_event_limits where window_start < now() - interval '1 hour';
    delete from public.radar_event_visitors where day < _day - 1;
    delete from public.radar_analytics_salt where day < _day - 1;
  end if;
  return 'accepted';
end $function$;
REVOKE ALL ON FUNCTION public.ingest_radar_event(text,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_radar_event(text,text,text,integer) TO service_role;

CREATE FUNCTION public.insights_require_admin() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.insights_require_admin() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.insights_require_admin() TO service_role;

CREATE FUNCTION public.unmet_searches_report(_days integer, _show_all boolean DEFAULT false, _include_dismissed boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result jsonb; min_visitors integer := CASE WHEN coalesce(_show_all,false) THEN 1 ELSE 2 END;
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _days IS NULL OR _days NOT IN (7,30,90) THEN RAISE EXCEPTION 'invalid_period'; END IF;
 WITH agg AS (
  SELECT m.query_norm AS q, sum(m.hits)::int AS searches, count(DISTINCT (m.day, m.visitor))::int AS visitors,
   max(m.last_at) AS last_at, (d.query_norm IS NOT NULL) AS dismissed
  FROM public.radar_search_misses m LEFT JOIN public.radar_search_miss_dismissals d ON d.query_norm=m.query_norm
  WHERE m.day > (now() AT TIME ZONE 'utc')::date - _days
  GROUP BY m.query_norm, d.query_norm
 ), shown AS (
  SELECT * FROM agg WHERE visitors >= min_visitors AND (coalesce(_include_dismissed,false) OR NOT dismissed)
  ORDER BY visitors DESC, searches DESC, q LIMIT 500
 )
 SELECT jsonb_build_object(
  'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('query',q,'searches',searches,'visitors',visitors,'lastSearched',last_at,'dismissed',dismissed) ORDER BY visitors DESC, searches DESC, q) FROM shown),'[]'::jsonb),
  'total', (SELECT count(*) FROM agg WHERE visitors >= 2 AND NOT dismissed),
  'suppressed', (SELECT count(*) FROM agg WHERE visitors < min_visitors AND NOT dismissed),
  'dismissed', (SELECT count(*) FROM agg WHERE dismissed)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.unmet_searches_report(integer,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.unmet_searches_report(integer,boolean,boolean) TO authenticated,service_role;

CREATE FUNCTION public.unmet_search_dismiss(_query text, _reason text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q text := public.search_query_normalize(_query); why text := nullif(btrim(coalesce(_reason,'')),'');
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF q IS NULL THEN RAISE EXCEPTION 'invalid_query'; END IF;
 IF why IS NOT NULL AND length(why) > 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 INSERT INTO public.radar_search_miss_dismissals(query_norm,dismissed_by,reason) VALUES (q,auth.uid(),why)
 ON CONFLICT (query_norm) DO NOTHING;
 PERFORM public.audit_record(auth.uid(),'search.dismiss','unmet_searches','success',left('query: '||q||coalesce(' — '||why,''),1000));
END $$;
REVOKE ALL ON FUNCTION public.unmet_search_dismiss(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.unmet_search_dismiss(text,text) TO authenticated,service_role;

CREATE FUNCTION public.unmet_search_restore(_query text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q text := public.search_query_normalize(_query);
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF q IS NULL THEN RAISE EXCEPTION 'invalid_query'; END IF;
 DELETE FROM public.radar_search_miss_dismissals WHERE query_norm=q;
 PERFORM public.audit_record(auth.uid(),'search.restore','unmet_searches','success',left('query: '||q,1000));
END $$;
REVOKE ALL ON FUNCTION public.unmet_search_restore(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.unmet_search_restore(text) TO authenticated,service_role;

-- Technology page feedback. Voters are salted hashes of a browser token or account id; no identity is stored.
CREATE TABLE public.tech_feedback_salt (
 id boolean PRIMARY KEY DEFAULT true CHECK (id),
 salt text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32),'hex')
);
REVOKE ALL ON public.tech_feedback_salt FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.tech_feedback_salt TO service_role;
ALTER TABLE public.tech_feedback_salt ENABLE ROW LEVEL SECURITY;
INSERT INTO public.tech_feedback_salt(id) VALUES (true);

CREATE TABLE public.tech_feedback (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 item_id text NOT NULL CHECK (length(item_id) BETWEEN 1 AND 120),
 helpful boolean NOT NULL,
 reasons text[] NOT NULL DEFAULT '{}' CHECK (reasons <@ ARRAY['outdated','missing_info','unclear','wrong_ring']::text[] AND cardinality(reasons) <= 4),
 comment text CHECK (comment IS NULL OR (length(comment) BETWEEN 1 AND 500 AND comment !~ '[<>]')),
 voter text NOT NULL CHECK (voter ~ '^[0-9a-f]{64}$'),
 voter_kind text NOT NULL CHECK (voter_kind IN ('browser','account')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (NOT helpful OR (cardinality(reasons) = 0 AND comment IS NULL))
);
COMMENT ON TABLE public.tech_feedback IS 'Was-this-helpful votes; hashed voter only; comments admin-readable via tech_feedback_report; 12-month retention.';
CREATE INDEX tech_feedback_voter_idx ON public.tech_feedback(voter, item_id, created_at DESC);
CREATE INDEX tech_feedback_created_idx ON public.tech_feedback(created_at);
REVOKE ALL ON public.tech_feedback FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.tech_feedback TO service_role;
ALTER TABLE public.tech_feedback ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.tech_feedback_submit(_item text, _helpful boolean, _reasons text[], _comment text, _browser text, _user uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $$
DECLARE r text[] := coalesce(_reasons,'{}'); c text := nullif(btrim(coalesce(_comment,'')),''); s text; v text; k text;
BEGIN
 IF NOT public.feature_enabled('tech_feedback') THEN RETURN 'disabled'; END IF;
 IF _item IS NULL OR length(_item) > 120 OR _helpful IS NULL
    OR NOT EXISTS (SELECT 1 FROM public.radar_items_public WHERE id=_item) THEN RETURN 'rejected'; END IF;
 IF array_position(r, NULL) IS NOT NULL OR cardinality(r) > 4
    OR NOT (r <@ ARRAY['outdated','missing_info','unclear','wrong_ring']::text[])
    OR (SELECT count(DISTINCT x) FROM unnest(r) x) <> cardinality(r) THEN RETURN 'rejected'; END IF;
 IF c IS NOT NULL AND (length(c) > 500 OR c ~ '[<>]') THEN RETURN 'rejected'; END IF;
 IF _helpful AND (cardinality(r) > 0 OR c IS NOT NULL) THEN RETURN 'rejected'; END IF;
 IF _user IS NULL AND (_browser IS NULL OR _browser !~ '^[A-Za-z0-9_-]{22,64}$') THEN RETURN 'rejected'; END IF;
 IF _user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=_user AND (u.banned_until IS NULL OR u.banned_until <= now())) THEN RETURN 'rejected'; END IF;
 SELECT salt INTO s FROM public.tech_feedback_salt WHERE id;
 k := CASE WHEN _user IS NULL THEN 'browser' ELSE 'account' END;
 v := encode(sha256(convert_to(s||'|'||k||'|'||coalesce(_user::text,_browser),'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtext('feedback:'||v||':'||_item));
 IF EXISTS (SELECT 1 FROM public.tech_feedback WHERE voter=v AND item_id=_item AND created_at > now() - interval '30 days') THEN RETURN 'duplicate'; END IF;
 INSERT INTO public.tech_feedback(item_id,helpful,reasons,comment,voter,voter_kind) VALUES (_item,_helpful,r,c,v,k);
 RETURN 'accepted';
END $$;
REVOKE ALL ON FUNCTION public.tech_feedback_submit(text,boolean,text[],text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tech_feedback_submit(text,boolean,text[],text,text,uuid) TO service_role;

CREATE FUNCTION public.tech_feedback_report(_days integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('tech_feedback', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _days IS NULL OR _days NOT IN (7,30,90,365) THEN RAISE EXCEPTION 'invalid_period'; END IF;
 WITH f AS (SELECT * FROM public.tech_feedback WHERE created_at > now() - make_interval(days => _days)),
 per AS (SELECT item_id, count(*)::int AS votes, count(*) FILTER (WHERE helpful)::int AS yes, max(created_at) AS last_at FROM f GROUP BY item_id)
 SELECT jsonb_build_object(
  'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'itemId', p.item_id, 'name', coalesce(pub.data->>'name', p.item_id), 'nameAr', coalesce(pub.data->>'nameAr',''),
    'votes', p.votes, 'helpful', p.yes, 'notHelpful', p.votes - p.yes, 'helpfulPct', round(100.0 * p.yes / p.votes)::int,
    'lastAt', p.last_at,
    'reasons', coalesce((SELECT jsonb_object_agg(x.reason, x.n) FROM (SELECT unnest(reasons) AS reason, count(*) AS n FROM f WHERE f.item_id=p.item_id GROUP BY 1) x), '{}'::jsonb),
    'comments', coalesce((SELECT jsonb_agg(jsonb_build_object('text', y.comment, 'at', y.created_at) ORDER BY y.created_at DESC)
       FROM (SELECT comment, created_at FROM f WHERE f.item_id=p.item_id AND comment IS NOT NULL ORDER BY created_at DESC LIMIT 5) y), '[]'::jsonb)
   ) ORDER BY (p.yes::numeric / p.votes), p.votes DESC, p.item_id)
   FROM per p LEFT JOIN public.radar_items_public pub ON pub.id = p.item_id), '[]'::jsonb),
  'totals', jsonb_build_object('votes', (SELECT count(*) FROM f), 'helpful', (SELECT count(*) FROM f WHERE helpful),
    'comments', (SELECT count(*) FROM f WHERE comment IS NOT NULL))) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.tech_feedback_report(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tech_feedback_report(integer) TO authenticated,service_role;

-- Monthly admin summary: off by default, separate delivery hold, one run per month.
CREATE TABLE public.tech_feedback_settings (
 id boolean PRIMARY KEY DEFAULT true CHECK (id),
 summary_delivery_released boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.tech_feedback_settings FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.tech_feedback_settings TO service_role;
ALTER TABLE public.tech_feedback_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.tech_feedback_settings(id) VALUES (true);

CREATE TABLE public.tech_feedback_summary_runs (
 month text PRIMARY KEY,
 ran_at timestamptz NOT NULL DEFAULT now(),
 result jsonb NOT NULL DEFAULT '{}'
);
REVOKE ALL ON public.tech_feedback_summary_runs FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.tech_feedback_summary_runs TO service_role;
ALTER TABLE public.tech_feedback_summary_runs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.notifications ADD COLUMN feedback_items jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.notifications.feedback_items IS 'Monthly feedback summary: public item IDs/names, helpful % and reason counts only.';

CREATE FUNCTION public.tech_feedback_summary_plan(_from timestamptz, _to timestamptz) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH f AS (SELECT * FROM public.tech_feedback WHERE created_at >= _from AND created_at < _to),
 per AS (SELECT item_id, count(*)::int AS votes, count(*) FILTER (WHERE helpful)::int AS yes FROM f GROUP BY item_id HAVING count(*) FILTER (WHERE NOT helpful) > 0),
 top AS (SELECT * FROM per ORDER BY (yes::numeric / votes), votes DESC, item_id LIMIT 5)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.item_id, 'name', coalesce(p.data->>'name', t.item_id), 'nameAr', coalesce(p.data->>'nameAr',''),
   'votes', t.votes, 'helpfulPct', round(100.0 * t.yes / t.votes)::int,
   'reasons', coalesce((SELECT jsonb_agg(jsonb_build_object('reason', x.reason, 'count', x.n) ORDER BY x.n DESC, x.reason)
     FROM (SELECT unnest(reasons) AS reason, count(*)::int AS n FROM f WHERE f.item_id=t.item_id GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 3) x), '[]'::jsonb))
   ORDER BY (t.yes::numeric / t.votes), t.votes DESC, t.item_id), '[]'::jsonb)
 FROM top t LEFT JOIN public.radar_items_public p ON p.id = t.item_id
$$;
REVOKE ALL ON FUNCTION public.tech_feedback_summary_plan(timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tech_feedback_summary_plan(timestamptz,timestamptz) TO service_role;

CREATE FUNCTION public.tech_feedback_summary_preview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE m timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
BEGIN
 PERFORM public.insights_require_admin();
 RETURN jsonb_build_object(
  'enabled', public.feature_enabled('tech_feedback_summary'),
  'deliveryReleased', (SELECT summary_delivery_released FROM public.tech_feedback_settings WHERE id),
  'lastRun', (SELECT jsonb_build_object('at', ran_at, 'result', result) FROM public.tech_feedback_summary_runs ORDER BY ran_at DESC LIMIT 1),
  'items', public.tech_feedback_summary_plan(m, now()));
END $$;
REVOKE ALL ON FUNCTION public.tech_feedback_summary_preview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tech_feedback_summary_preview() TO authenticated,service_role;

CREATE FUNCTION public.tech_feedback_summary_run() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text := to_char(today,'YYYY-MM');
 period_to timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
 items jsonb; admins uuid[]; key text; result jsonb; n integer;
BEGIN
 IF NOT public.feature_enabled('tech_feedback_summary') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 IF NOT coalesce((SELECT summary_delivery_released FROM public.tech_feedback_settings WHERE id),false) THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day := date_trunc('month', today)::date;
 WHILE extract(isodow FROM first_day) IN (5,6) LOOP first_day := first_day + 1; END LOOP;
 IF today <> first_day THEN RETURN jsonb_build_object('skipped','not_first_working_day'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('feedback-summary:'||month_key));
 IF EXISTS (SELECT 1 FROM public.tech_feedback_summary_runs WHERE month=month_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 items := public.tech_feedback_summary_plan(period_to - interval '1 month', period_to);
 n := jsonb_array_length(items);
 SELECT array_agg(u.id ORDER BY u.id) INTO admins FROM auth.users u
  WHERE (u.banned_until IS NULL OR u.banned_until <= now()) AND public.is_active_admin(u.id) AND public.feature_allowed('follows', u.id);
 IF n > 0 AND cardinality(coalesce(admins,'{}')) > 0 THEN
  key := 'feedback-summary:'||month_key;
  PERFORM public.notify_users(admins, key, 'ops_alert', NULL,
   'Feedback this month: '||n||' technologies were rated least helpful.', '');
  UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('feedback_items', items) WHERE event_key = key;
  UPDATE public.notifications SET feedback_items = items,
   title_ar = 'ملاحظات هذا الشهر: '||n||' تقنيات حصلت على أدنى تقييم للفائدة.'
  WHERE dedupe_key = key;
 END IF;
 result := jsonb_build_object('month', month_key, 'items', n, 'recipients', CASE WHEN n > 0 THEN cardinality(coalesce(admins,'{}')) ELSE 0 END);
 INSERT INTO public.tech_feedback_summary_runs(month, result) VALUES (month_key, result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.tech_feedback_summary_run() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tech_feedback_summary_run() TO service_role;

-- Retention: live bodies unchanged except two new blocks (feedback 12 months, unmet searches 90 days).
CREATE OR REPLACE FUNCTION public.retention_prune(_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r jsonb := '{}'::jsonb;
  n bigint;
BEGIN
  -- Visitor activity: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_events WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM radar_events WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_activity', n);

  -- Temporary visitor fingerprints: 30 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_event_visitors WHERE day < current_date - 30;
  ELSE DELETE FROM radar_event_visitors WHERE day < current_date - 30; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_fingerprints', n);

  -- Rate-limit records: 7 days
  -- Windows that recorded a blocked request (limited_count > 0) are security evidence and are kept.
  IF _dry_run THEN
    SELECT (SELECT count(*) FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0)
         + (SELECT count(*) FROM radar_event_limits WHERE window_start < now() - interval '7 days') INTO n;
  ELSE
    DELETE FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0; GET DIAGNOSTICS n = ROW_COUNT;
    WITH d AS (DELETE FROM radar_event_limits WHERE window_start < now() - interval '7 days' RETURNING 1)
      SELECT n + count(*) INTO n FROM d;
  END IF;
  r := r || jsonb_build_object('rate_limits', n);

  -- User notifications: 180 days (before the outbox, which they reference)
  IF _dry_run THEN SELECT count(*) INTO n FROM notifications WHERE created_at < now() - interval '180 days';
  ELSE DELETE FROM notifications WHERE created_at < now() - interval '180 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('user_notifications', n);

  -- Notification queue: processed more than 90 days ago and no longer referenced
  IF _dry_run THEN
    SELECT count(*) INTO n FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
  ELSE
    -- Same predicate as the dry run, so the preview counts exactly what this deletes.
    DELETE FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('notification_queue', n);

  -- AI usage: 12 months
  IF _dry_run THEN SELECT count(*) INTO n FROM ai_usage WHERE started_at < now() - interval '12 months';
  ELSE DELETE FROM ai_usage WHERE started_at < now() - interval '12 months'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('ai_usage', n);

  -- Assistant question logs: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM assistant_logs WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM assistant_logs WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('assistant_logs', n);

  -- Technology page feedback: 12 months
  IF _dry_run THEN SELECT count(*) INTO n FROM tech_feedback WHERE created_at < now() - interval '12 months';
  ELSE DELETE FROM tech_feedback WHERE created_at < now() - interval '12 months'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('tech_feedback', n);

  -- Zero-result searches: 90 days (same period as visitor activity)
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_search_misses WHERE day < current_date - 90;
  ELSE DELETE FROM radar_search_misses WHERE day < current_date - 90; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('unmet_searches', n);

  -- Radar backups: keep the newest 20
  IF _dry_run THEN
    SELECT count(*) INTO n FROM (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20) s;
  ELSE
    DELETE FROM radar_snapshots WHERE id IN (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20);
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('radar_backups', n);

  RETURN r || jsonb_build_object('dry_run', _dry_run);
END $function$;
REVOKE ALL ON FUNCTION public.retention_prune(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retention_prune(boolean) TO service_role;
