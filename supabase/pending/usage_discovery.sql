-- STAGED: owner review and separate application approval required (rule root-57).
-- Technology usage discovery (feature `usage_discovery`, OFF by default).
-- An admin connects GitHub organizations; a scheduled, lease-fenced job reads dependency manifests
-- and stores what it found. Matching to radar technologies (exact names + editor aliases) happens at
-- read time, so alias edits apply without a rescan. Nothing here ever writes radar_items.
-- Tokens are never stored: an organization row keeps only the NAME of a server env secret
-- (USAGE_GITHUB_TOKEN or USAGE_GITHUB_TOKEN_<SUFFIX>), read server-side by the job.

INSERT INTO public.feature_registry(key, core, default_on, depends_on, depends_on_any)
VALUES ('usage_discovery', false, false, '{}', '{}')
ON CONFLICT (key) DO NOTHING;
INSERT INTO public.feature_flags(key, enabled, audience, reason)
VALUES ('usage_discovery', false, 'everyone', 'Technology usage discovery from GitHub dependency manifests')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.usage_orgs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org text NOT NULL CHECK (org ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$'),
  token_secret text NOT NULL DEFAULT 'USAGE_GITHUB_TOKEN'
    CHECK (token_secret ~ '^USAGE_GITHUB_TOKEN(_[A-Z0-9]{1,32})?$'),
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_scan_at timestamptz,
  last_attempt_at timestamptz,
  last_status text CHECK (last_status IN ('complete', 'partial', 'failed')),
  last_error text CHECK (length(last_error) <= 200),
  scan_requested boolean NOT NULL DEFAULT false,
  lease_token uuid,
  lease_until timestamptz
);
CREATE UNIQUE INDEX usage_orgs_org_key ON public.usage_orgs (lower(org));

CREATE TABLE public.usage_repos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES public.usage_orgs(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '^[A-Za-z0-9_.-]{1,100}$'),
  pushed_at timestamptz,
  scanned_at timestamptz NOT NULL DEFAULT now(),
  manifests int NOT NULL DEFAULT 0 CHECK (manifests >= 0),
  truncated boolean NOT NULL DEFAULT false,
  UNIQUE (org_id, name)
);

CREATE TABLE public.usage_findings (
  repo_id bigint NOT NULL REFERENCES public.usage_repos(id) ON DELETE CASCADE,
  ecosystem text NOT NULL CHECK (ecosystem IN ('npm', 'maven', 'gradle', 'pypi', 'go', 'docker', 'nuget')),
  package text NOT NULL CHECK (length(package) BETWEEN 1 AND 214),
  version text CHECK (length(version) <= 100),
  manifest text NOT NULL CHECK (length(manifest) BETWEEN 1 AND 300),
  PRIMARY KEY (repo_id, ecosystem, package, manifest)
);
CREATE INDEX usage_findings_package_idx ON public.usage_findings (ecosystem, package);

-- Editor-maintained aliases. item_id NULL = "not a radar technology" (hidden from the missing list).
-- A trailing * matches by prefix (e.g. org.springframework.boot:*). Ecosystem 'any' matches all.
CREATE TABLE public.usage_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id text REFERENCES public.radar_items(id) ON DELETE CASCADE,
  ecosystem text NOT NULL DEFAULT 'any'
    CHECK (ecosystem IN ('any', 'npm', 'maven', 'gradle', 'pypi', 'go', 'docker', 'nuget')),
  alias text NOT NULL CHECK (alias ~ '^[a-z0-9@][a-z0-9@/._:+-]{0,212}\*?$'),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ecosystem, alias)
);

ALTER TABLE public.usage_orgs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_repos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_aliases ENABLE ROW LEVEL SECURITY;
-- No policies and no browser grants: reachable only through the definer functions below.
REVOKE ALL ON public.usage_orgs, public.usage_repos, public.usage_findings, public.usage_aliases
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.usage_orgs, public.usage_repos, public.usage_findings, public.usage_aliases TO service_role;

-- Name normalisation for exact matching: lower case, letters and digits only ("Node.js" = "nodejs").
CREATE FUNCTION public.usage_norm(_s text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT regexp_replace(lower(coalesce(_s, '')), '[^a-z0-9]+', '', 'g') $$;
REVOKE ALL ON FUNCTION public.usage_norm(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.usage_require(_admin boolean) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.feature_allowed('usage_discovery', uid) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF (_admin AND NOT public.is_active_admin(uid)) OR (NOT _admin AND NOT public.can_edit_items(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN uid;
END $$;
REVOKE ALL ON FUNCTION public.usage_require(boolean) FROM PUBLIC, anon, authenticated;

-- ---------- Admin: organizations ----------
CREATE FUNCTION public.usage_org_save(_org text, _token_secret text, _enabled boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := public.usage_require(true); _id uuid;
BEGIN
  INSERT INTO public.usage_orgs(org, token_secret, enabled, created_by, scan_requested)
  VALUES (_org, coalesce(nullif(_token_secret, ''), 'USAGE_GITHUB_TOKEN'), coalesce(_enabled, true), uid, true)
  ON CONFLICT ((lower(org))) DO UPDATE
    SET token_secret = EXCLUDED.token_secret, enabled = EXCLUDED.enabled
  RETURNING id INTO _id;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.org_saved', _org, format('secret=%s enabled=%s', coalesce(nullif(_token_secret, ''), 'USAGE_GITHUB_TOKEN'), coalesce(_enabled, true)));
  RETURN _id;
END $$;

CREATE FUNCTION public.usage_org_remove(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := public.usage_require(true); _org text;
BEGIN
  DELETE FROM public.usage_orgs WHERE id = _id RETURNING org INTO _org;
  IF _org IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.org_removed', _org, 'repositories and findings deleted');
END $$;

-- Marks an organization due; the next job run (or "Scan now") picks it up.
CREATE FUNCTION public.usage_scan_request(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := public.usage_require(true); _org text;
BEGIN
  UPDATE public.usage_orgs SET scan_requested = true WHERE id = _id RETURNING org INTO _org;
  IF _org IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.scan_requested', _org, NULL);
END $$;

-- ---------- Editors: aliases ----------
CREATE FUNCTION public.usage_alias_save(_item_id text, _ecosystem text, _alias text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := public.usage_require(false); _id uuid; _a text := lower(btrim(coalesce(_alias, '')));
BEGIN
  IF _item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item_id) THEN
    RAISE EXCEPTION 'unknown_technology' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.usage_aliases(item_id, ecosystem, alias, created_by)
  VALUES (_item_id, coalesce(nullif(_ecosystem, ''), 'any'), _a, uid)
  ON CONFLICT (ecosystem, alias) DO UPDATE SET item_id = EXCLUDED.item_id
  RETURNING id INTO _id;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.alias_saved', coalesce(_item_id, '(ignored)'), left(coalesce(nullif(_ecosystem, ''), 'any') || ':' || _a, 240));
  RETURN _id;
END $$;

CREATE FUNCTION public.usage_alias_remove(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := public.usage_require(false); _a text;
BEGIN
  DELETE FROM public.usage_aliases WHERE id = _id RETURNING ecosystem || ':' || alias INTO _a;
  IF _a IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'usage.alias_removed', _id::text, left(_a, 240));
END $$;

-- ---------- Staff: report (read only; never writes the radar) ----------
CREATE FUNCTION public.usage_report() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := public.usage_require(false); _admin boolean; _out jsonb;
BEGIN
  _admin := public.is_active_admin(uid);
  WITH pk AS (
    SELECT f.ecosystem, f.package, r.id AS repo_id, o.org || '/' || r.name AS repo
    FROM public.usage_findings f
    JOIN public.usage_repos r ON r.id = f.repo_id
    JOIN public.usage_orgs o ON o.id = r.org_id
    GROUP BY 1, 2, 3, 4
  ), items AS (
    SELECT i.id, i.data->>'name' AS name, i.data->>'ring' AS ring, i.data->>'quadrant' AS quadrant,
           public.usage_norm(i.data->>'name') AS norm
    FROM public.radar_items i
  ), alias_hit AS (
    -- Longest matching alias wins; exact beats prefix of equal length.
    SELECT DISTINCT ON (pk.ecosystem, pk.package, pk.repo_id)
           pk.ecosystem, pk.package, pk.repo_id, pk.repo, a.item_id, true AS via_alias
    FROM pk JOIN public.usage_aliases a
      ON (a.ecosystem = 'any' OR a.ecosystem = pk.ecosystem)
     AND (a.alias = pk.package
          OR (right(a.alias, 1) = '*' AND starts_with(pk.package, left(a.alias, -1))))
    ORDER BY pk.ecosystem, pk.package, pk.repo_id, (right(a.alias, 1) = '*'), length(a.alias) DESC
  ), name_hit AS (
    SELECT pk.ecosystem, pk.package, pk.repo_id, pk.repo, it.id AS item_id, false AS via_alias
    FROM pk JOIN items it ON it.norm <> '' AND it.norm = public.usage_norm(pk.package)
    WHERE NOT EXISTS (SELECT 1 FROM alias_hit h
                      WHERE h.ecosystem = pk.ecosystem AND h.package = pk.package AND h.repo_id = pk.repo_id)
  ), hits AS (
    SELECT * FROM alias_hit UNION ALL SELECT * FROM name_hit
  ), per_item AS (
    SELECT h.item_id, count(DISTINCT h.repo_id) AS repo_count,
           jsonb_agg(DISTINCT jsonb_build_object('repo', h.repo, 'ecosystem', h.ecosystem, 'package', h.package)) AS uses
    FROM hits h WHERE h.item_id IS NOT NULL GROUP BY h.item_id
  ), unmatched AS (
    SELECT pk.ecosystem, pk.package, count(DISTINCT pk.repo_id) AS repo_count,
           (array_agg(DISTINCT pk.repo ORDER BY pk.repo))[1:5] AS sample
    FROM pk
    WHERE NOT EXISTS (SELECT 1 FROM hits h
                      WHERE h.ecosystem = pk.ecosystem AND h.package = pk.package AND h.repo_id = pk.repo_id)
    GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'technologies', coalesce((
      SELECT jsonb_agg(jsonb_build_object('item_id', it.id, 'name', it.name, 'ring', it.ring,
               'quadrant', it.quadrant, 'repo_count', coalesce(p.repo_count, 0), 'uses', coalesce(p.uses, '[]'::jsonb))
             ORDER BY coalesce(p.repo_count, 0) DESC, it.name)
      FROM items it LEFT JOIN per_item p ON p.item_id = it.id), '[]'::jsonb),
    'missing', coalesce((
      SELECT jsonb_agg(jsonb_build_object('ecosystem', u.ecosystem, 'package', u.package,
               'repo_count', u.repo_count, 'sample', to_jsonb(u.sample)) ORDER BY u.repo_count DESC, u.package)
      FROM (SELECT * FROM unmatched ORDER BY repo_count DESC, package LIMIT 300) u), '[]'::jsonb),
    'missing_total', (SELECT count(*) FROM unmatched),
    'aliases', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'item_id', a.item_id, 'ecosystem', a.ecosystem,
               'alias', a.alias, 'created_at', a.created_at) ORDER BY a.alias)
      FROM public.usage_aliases a), '[]'::jsonb),
    'orgs', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'org', o.org,
               'token_secret', CASE WHEN _admin THEN o.token_secret END,
               'enabled', o.enabled, 'last_scan_at', o.last_scan_at, 'last_status', o.last_status,
               'last_error', CASE WHEN _admin THEN o.last_error END, 'scan_requested', o.scan_requested,
               'scanning', coalesce(o.lease_until > now(), false),
               'repo_count', (SELECT count(*) FROM public.usage_repos r WHERE r.org_id = o.id)) ORDER BY o.org)
      FROM public.usage_orgs o), '[]'::jsonb),
    'is_admin', _admin
  ) INTO _out;
  RETURN _out;
END $$;

-- ---------- Service role: lease-fenced scan job ----------
-- Claims one due organization: enabled, lease free, and requested, unfinished or older than 20 h.
CREATE FUNCTION public.usage_scan_claim(_lease_seconds int DEFAULT 300) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o public.usage_orgs;
BEGIN
  IF NOT public.feature_enabled('usage_discovery') THEN RETURN NULL; END IF;
  UPDATE public.usage_orgs u
     SET lease_token = gen_random_uuid(),
         lease_until = now() + make_interval(secs => greatest(30, least(coalesce(_lease_seconds, 300), 900)))
   WHERE u.id = (
     SELECT id FROM public.usage_orgs
      WHERE enabled AND (lease_until IS NULL OR lease_until < now())
        AND (scan_requested OR last_status IS DISTINCT FROM 'complete'
             OR last_scan_at < now() - interval '20 hours')
        -- A failed org (bad token, missing org) waits an hour unless an admin asks again.
        AND (scan_requested OR last_status IS DISTINCT FROM 'failed'
             OR last_attempt_at < now() - interval '1 hour')
      ORDER BY scan_requested DESC, last_scan_at NULLS FIRST, org
      LIMIT 1 FOR UPDATE SKIP LOCKED)
  RETURNING u.* INTO o;
  IF o.id IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('org_id', o.id, 'org', o.org, 'token_secret', o.token_secret,
    'lease', o.lease_token,
    'known', coalesce((SELECT jsonb_object_agg(r.name, r.pushed_at) FROM public.usage_repos r WHERE r.org_id = o.id), '{}'::jsonb));
END $$;

CREATE FUNCTION public.usage_lease_check(_org_id uuid, _lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- The fence: only the current, unexpired lease holder may write. FOR UPDATE serialises writers.
  PERFORM 1 FROM public.usage_orgs
   WHERE id = _org_id AND lease_token = _lease AND lease_until > now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lease_lost' USING ERRCODE = '55P03'; END IF;
END $$;

-- Replaces one repository's findings atomically (and renews the lease).
CREATE FUNCTION public.usage_scan_store_repo(_org_id uuid, _lease uuid, _repo jsonb, _findings jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _rid bigint; _n int;
BEGIN
  PERFORM public.usage_lease_check(_org_id, _lease);
  IF jsonb_typeof(_findings) <> 'array' OR jsonb_array_length(_findings) > 2000
     OR pg_column_size(_findings) > 524288 THEN
    RAISE EXCEPTION 'invalid_findings' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.usage_repos(org_id, name, pushed_at, scanned_at, manifests, truncated)
  VALUES (_org_id, _repo->>'name', (_repo->>'pushed_at')::timestamptz, now(),
          coalesce((_repo->>'manifests')::int, 0), coalesce((_repo->>'truncated')::boolean, false))
  ON CONFLICT (org_id, name) DO UPDATE
    SET pushed_at = EXCLUDED.pushed_at, scanned_at = now(), manifests = EXCLUDED.manifests,
        truncated = EXCLUDED.truncated
  RETURNING id INTO _rid;
  DELETE FROM public.usage_findings WHERE repo_id = _rid;
  INSERT INTO public.usage_findings(repo_id, ecosystem, package, version, manifest)
  SELECT DISTINCT ON (f->>'ecosystem', lower(f->>'package'), f->>'manifest')
         _rid, f->>'ecosystem', lower(f->>'package'), nullif(left(f->>'version', 100), ''), f->>'manifest'
  FROM jsonb_array_elements(_findings) f;
  GET DIAGNOSTICS _n = ROW_COUNT;
  UPDATE public.usage_orgs SET lease_until = greatest(lease_until, now() + interval '2 minutes') WHERE id = _org_id;
  RETURN _n;
END $$;

-- Ends a run. Only a complete listing removes repositories that no longer exist (or were archived).
CREATE FUNCTION public.usage_scan_finish(_org_id uuid, _lease uuid, _status text, _error text, _seen text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _removed int := 0;
BEGIN
  PERFORM public.usage_lease_check(_org_id, _lease);
  IF _status NOT IN ('complete', 'partial', 'failed') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF _status = 'complete' THEN
    DELETE FROM public.usage_repos WHERE org_id = _org_id AND NOT (name = ANY (coalesce(_seen, '{}')));
    GET DIAGNOSTICS _removed = ROW_COUNT;
  END IF;
  UPDATE public.usage_orgs
     SET lease_token = NULL, lease_until = NULL, last_status = _status,
         last_error = CASE WHEN _status = 'complete' THEN NULL ELSE left(_error, 200) END,
         last_scan_at = CASE WHEN _status = 'complete' THEN now() ELSE last_scan_at END,
         last_attempt_at = now(),
         scan_requested = CASE WHEN _status = 'partial' THEN scan_requested ELSE false END
   WHERE id = _org_id;
  RETURN jsonb_build_object('removed', _removed);
END $$;

REVOKE ALL ON FUNCTION public.usage_require(boolean), public.usage_org_save(text, text, boolean),
  public.usage_org_remove(uuid), public.usage_scan_request(uuid), public.usage_alias_save(text, text, text),
  public.usage_alias_remove(uuid), public.usage_report(), public.usage_scan_claim(int),
  public.usage_lease_check(uuid, uuid), public.usage_scan_store_repo(uuid, uuid, jsonb, jsonb),
  public.usage_scan_finish(uuid, uuid, text, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usage_org_save(text, text, boolean), public.usage_org_remove(uuid),
  public.usage_scan_request(uuid), public.usage_alias_save(text, text, text), public.usage_alias_remove(uuid),
  public.usage_report() TO authenticated;
GRANT EXECUTE ON FUNCTION public.usage_scan_claim(int), public.usage_lease_check(uuid, uuid),
  public.usage_scan_store_repo(uuid, uuid, jsonb, jsonb), public.usage_scan_finish(uuid, uuid, text, text, text[])
  TO service_role;
GRANT EXECUTE ON FUNCTION public.usage_norm(text), public.usage_require(boolean) TO service_role;
