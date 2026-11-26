-- Technology lifecycle data (staged, not applied). Owner request (Nov 2026): end-of-support dates
-- from endoflife.date, security advisories from OSV.dev, licence change watch, and the on-demand AI
-- release-notes summary. Rehearsal: bun run test:db:current src/lib/lifecycle-data.db.test.ts
--
-- * Both switches start OFF. Nothing is fetched or sent until an admin turns `lifecycle_data` on.
-- * Fetched facts are written only by the service-role job under a lease (`lifecycle_claim` →
--   `lifecycle_record` → `lifecycle_finish`). Editors set only the lookup sources.
-- * Owner end-of-support notices are held by `lifecycle_state.delivery_released` (never set from
--   code). Committee licence notices are held by the existing `gov_settings.notices_released`.
--   A licence change is always recorded and shown on the page, held or not.

INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any) VALUES
 ('lifecycle_data',false,false,'{}','{}'),
 ('ai_release_notes',false,false,ARRAY['ai'],'{}')
ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('lifecycle_data',false,'everyone','End of support, security advisories and licence watch (off until approved)'),
 ('ai_release_notes',false,'everyone','AI summary of a technology''s public release notes (off until approved)')
ON CONFLICT(key) DO NOTHING;

CREATE TABLE public.technology_lifecycle (
 item_id text PRIMARY KEY REFERENCES public.radar_items(id) ON DELETE CASCADE,
 -- Sources (editors, owner, admins through lifecycle_set_sources)
 eol_product text CHECK (eol_product ~ '^[a-z0-9][a-z0-9._+-]{0,79}$'),
 eol_cycle text CHECK (eol_cycle ~ '^[A-Za-z0-9][A-Za-z0-9._+ -]{0,39}$'),
 package_ecosystem text CHECK (package_ecosystem IN ('npm','PyPI','Maven','Go','crates.io','NuGet','RubyGems')),
 package_name text CHECK (package_name ~ '^[A-Za-z0-9@][A-Za-z0-9@/._:+~-]{0,213}$'),
 release_notes_url text CHECK (length(release_notes_url) <= 500 AND release_notes_url ~ '^https://[^\s/@:]+\.[^\s/@:]+(/\S*)?$'),
 CHECK ((package_ecosystem IS NULL) = (package_name IS NULL)),
 sources_updated_by uuid,
 sources_updated_at timestamptz,
 -- Facts (service job only)
 eol_matched text,
 eol_label text,
 eol_releases jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(eol_releases)='array' AND length(eol_releases::text) <= 40000),
 eol_checked_at timestamptz,
 eol_error text CHECK (length(eol_error) <= 60),
 advisory_count integer CHECK (advisory_count >= 0),
 advisory_more boolean NOT NULL DEFAULT false,
 advisory_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(advisory_ids)='array' AND jsonb_array_length(advisory_ids) <= 50),
 advisories_checked_at timestamptz,
 advisory_error text CHECK (length(advisory_error) <= 60),
 licence text CHECK (length(licence) <= 200),
 licence_version text CHECK (length(licence_version) <= 100),
 licence_checked_at timestamptz,
 licence_error text CHECK (length(licence_error) <= 60),
 licence_previous text CHECK (length(licence_previous) <= 200),
 licence_changed_at timestamptz,
 checked_at timestamptz
);
ALTER TABLE public.technology_lifecycle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technology_lifecycle FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.technology_lifecycle TO authenticated;
GRANT ALL ON public.technology_lifecycle TO service_role;
-- Signed-in role holders read (public-source facts and lookup settings); nobody writes directly.
CREATE POLICY technology_lifecycle_read ON public.technology_lifecycle FOR SELECT TO authenticated
 USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = (SELECT auth.uid())));

CREATE TABLE public.lifecycle_state (
 id integer PRIMARY KEY CHECK (id = 1),
 lease_token uuid,
 lease_until timestamptz,
 last_run_at timestamptz,
 last_result jsonb,
 delivery_released boolean NOT NULL DEFAULT false
);
ALTER TABLE public.lifecycle_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lifecycle_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.lifecycle_state TO service_role;
INSERT INTO public.lifecycle_state(id) VALUES (1) ON CONFLICT DO NOTHING;

-- Who may set a technology's lookup sources: active admins, its owner, or editors of its section.
CREATE FUNCTION public.lifecycle_may_edit(_uid uuid, _item text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT _uid IS NOT NULL AND public.is_not_suspended(_uid) AND (
  public.is_active_admin(_uid)
  OR EXISTS (SELECT 1 FROM public.technology_stewardship s WHERE s.item_id=_item AND s.owner_user_id=_uid)
  OR EXISTS (SELECT 1 FROM public.technology_access_state a WHERE a.item_id=_item AND a.owner_id=_uid)
  OR (public.can_edit_items(_uid) AND EXISTS (SELECT 1 FROM public.radar_items i
       WHERE i.id=_item AND public.perm_can_quadrant(_uid, i.data->>'quadrant', true))))
$$;
REVOKE ALL ON FUNCTION public.lifecycle_may_edit(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_may_edit(uuid,text) TO service_role;
-- The page asks only about the caller (R11: no answers about other accounts).
CREATE FUNCTION public.lifecycle_can_edit(_item text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.lifecycle_may_edit(auth.uid(), _item)
$$;
REVOKE ALL ON FUNCTION public.lifecycle_can_edit(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lifecycle_can_edit(text) TO authenticated;

CREATE FUNCTION public.lifecycle_set_sources(_item text, _eol_product text, _eol_cycle text,
 _ecosystem text, _package text, _release_notes text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid := auth.uid(); old public.technology_lifecycle;
 p text := nullif(lower(btrim(_eol_product)),''); c text := nullif(btrim(_eol_cycle),'');
 e text := nullif(btrim(_ecosystem),''); n text := nullif(btrim(_package),''); u text := nullif(btrim(_release_notes),'');
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('lifecycle_data', uid) AND NOT public.feature_allowed('ai_release_notes', uid) THEN
  RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'not_found'; END IF;
 IF NOT public.lifecycle_may_edit(uid, _item) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF (e IS NULL) <> (n IS NULL) THEN RAISE EXCEPTION 'package_needs_ecosystem_and_name'; END IF;
 SELECT * INTO old FROM public.technology_lifecycle WHERE item_id=_item FOR UPDATE;
 INSERT INTO public.technology_lifecycle(item_id) VALUES (_item) ON CONFLICT DO NOTHING;
 UPDATE public.technology_lifecycle SET
  eol_product=p, eol_cycle=c, package_ecosystem=e, package_name=n, release_notes_url=u,
  sources_updated_by=uid, sources_updated_at=now(),
  -- A new source makes earlier facts meaningless: clear them so nothing stale is shown and a
  -- different package's licence is never reported as a licence change.
  eol_matched=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_matched END,
  eol_label=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_label END,
  eol_releases=CASE WHEN p IS DISTINCT FROM old.eol_product THEN '[]'::jsonb ELSE eol_releases END,
  eol_checked_at=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_checked_at END,
  eol_error=CASE WHEN p IS DISTINCT FROM old.eol_product THEN NULL ELSE eol_error END,
  advisory_count=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE advisory_count END,
  advisory_more=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN false ELSE advisory_more END,
  advisory_ids=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN '[]'::jsonb ELSE advisory_ids END,
  advisories_checked_at=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE advisories_checked_at END,
  advisory_error=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE advisory_error END,
  licence=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence END,
  licence_version=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_version END,
  licence_checked_at=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_checked_at END,
  licence_error=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_error END,
  licence_previous=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_previous END,
  licence_changed_at=CASE WHEN (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE licence_changed_at END,
  checked_at=CASE WHEN p IS DISTINCT FROM old.eol_product OR (e,n) IS DISTINCT FROM (old.package_ecosystem,old.package_name) THEN NULL ELSE checked_at END
 WHERE item_id=_item;
 INSERT INTO public.admin_activity(user_id,email,action,target,details)
 VALUES (uid,(SELECT email FROM auth.users WHERE id=uid),'lifecycle.sources_set',_item,
  left(concat_ws(' · ', 'eol=' || coalesce(p,'auto'), 'version=' || coalesce(c,'-'),
   'package=' || coalesce(e || ':' || n,'-'), 'notes=' || CASE WHEN u IS NULL THEN '-' ELSE 'set' END), 500));
END $$;
REVOKE ALL ON FUNCTION public.lifecycle_set_sources(text,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lifecycle_set_sources(text,text,text,text,text,text) TO authenticated;

-- Job lease: one run at a time; an expired lease may be taken over (lookups are idempotent).
-- Returns the technologies due for a check, oldest first.
CREATE FUNCTION public.lifecycle_claim(_limit integer) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.lifecycle_state; token uuid; items jsonb;
BEGIN
 IF NOT public.feature_enabled('lifecycle_data') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF _limit IS NULL OR _limit NOT BETWEEN 1 AND 25 THEN RETURN jsonb_build_object('ok',false,'code','bad_request'); END IF;
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF s.lease_token IS NOT NULL AND s.lease_until > now() THEN RETURN jsonb_build_object('ok',false,'code','busy'); END IF;
 token := gen_random_uuid();
 UPDATE public.lifecycle_state SET lease_token=token, lease_until=now()+interval '5 minutes' WHERE id=1;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'eolProduct',x.eol_product,
   'eolMatched',x.eol_matched,'ecosystem',x.package_ecosystem,'package',x.package_name) ORDER BY x.due NULLS FIRST, x.id),'[]'::jsonb)
 INTO items FROM (
  SELECT i.id, left(coalesce(i.data->>'name', i.id),200) AS name, l.eol_product, l.eol_matched,
         l.package_ecosystem, l.package_name, l.checked_at AS due
  FROM public.radar_items i LEFT JOIN public.technology_lifecycle l ON l.item_id=i.id
  WHERE l.checked_at IS NULL OR l.checked_at < now() - interval '20 hours'
  ORDER BY l.checked_at NULLS FIRST, i.id LIMIT _limit) x;
 RETURN jsonb_build_object('ok',true,'token',token,'items',items);
END $$;
REVOKE ALL ON FUNCTION public.lifecycle_claim(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_claim(integer) TO service_role;

-- Stores one technology's facts. `_facts` may hold `eol`, `advisories` and `licence`; a part with
-- `error` keeps the previous facts (except `not_found`, which clears them).
CREATE FUNCTION public.lifecycle_record(_token uuid, _item text, _facts jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.lifecycle_state; old public.technology_lifecycle; f jsonb; err text; lic text;
 changed boolean := false; name text; held boolean;
BEGIN
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token OR s.lease_until <= now() THEN RETURN jsonb_build_object('ok',false,'code','lease_lost'); END IF;
 IF NOT public.feature_enabled('lifecycle_data') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF jsonb_typeof(_facts) IS DISTINCT FROM 'object' OR length(_facts::text) > 60000 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RETURN jsonb_build_object('ok',false,'code','not_found'); END IF;
 INSERT INTO public.technology_lifecycle(item_id) VALUES (_item) ON CONFLICT DO NOTHING;
 SELECT * INTO old FROM public.technology_lifecycle WHERE item_id=_item FOR UPDATE;

 f := _facts->'eol';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  IF err IS NULL THEN
   IF jsonb_typeof(f->'releases') IS DISTINCT FROM 'array' OR jsonb_array_length(f->'releases') > 80 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
   UPDATE public.technology_lifecycle SET eol_matched=left(f->>'product',80), eol_label=left(f->>'label',120),
    eol_releases=f->'releases', eol_checked_at=now(), eol_error=NULL WHERE item_id=_item;
  ELSIF err='not_found' THEN
   UPDATE public.technology_lifecycle SET eol_matched=NULL, eol_label=NULL, eol_releases='[]', eol_checked_at=now(), eol_error=err WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET eol_checked_at=now(), eol_error=err WHERE item_id=_item;
  END IF;
 END IF;

 f := _facts->'advisories';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  IF err IS NULL THEN
   IF jsonb_typeof(f->'ids') IS DISTINCT FROM 'array' OR (f->>'count')::integer < 0 THEN RAISE EXCEPTION 'invalid_facts'; END IF;
   UPDATE public.technology_lifecycle SET advisory_count=(f->>'count')::integer, advisory_more=coalesce((f->>'more')::boolean,false),
    advisory_ids=(SELECT coalesce(jsonb_agg(v),'[]') FROM (SELECT v FROM jsonb_array_elements(f->'ids') v
                  WHERE jsonb_typeof(v)='string' AND v #>> '{}' ~ '^[A-Za-z0-9._:-]{3,80}$' LIMIT 50) t),
    advisories_checked_at=now(), advisory_error=NULL WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET advisories_checked_at=now(), advisory_error=err WHERE item_id=_item;
  END IF;
 END IF;

 f := _facts->'licence';
 IF jsonb_typeof(f)='object' THEN
  err := left(f->>'error',60);
  lic := nullif(left(btrim(f->>'value'),200),'');
  IF err IS NULL AND lic IS NOT NULL THEN
   changed := old.licence IS NOT NULL AND upper(old.licence) <> upper(lic);
   UPDATE public.technology_lifecycle SET licence=lic, licence_version=left(f->>'version',100), licence_checked_at=now(), licence_error=NULL,
    licence_previous=CASE WHEN changed THEN old.licence ELSE licence_previous END,
    licence_changed_at=CASE WHEN changed THEN now() ELSE licence_changed_at END WHERE item_id=_item;
  ELSE
   UPDATE public.technology_lifecycle SET licence_checked_at=now(), licence_error=coalesce(err,'not_found') WHERE item_id=_item;
  END IF;
 END IF;

 UPDATE public.technology_lifecycle SET checked_at=now() WHERE item_id=_item;

 IF changed THEN
  -- Committee notice through the existing committee path and hold.
  held := NOT public.feature_enabled('governance_committee')
          OR NOT coalesce((SELECT notices_released FROM public.gov_settings WHERE id), false);
  IF NOT held THEN
   SELECT left(coalesce(data->>'name',id),120) INTO name FROM public.radar_items WHERE id=_item;
   PERFORM public.notify_users(ARRAY(SELECT r.user_id FROM public.user_roles r WHERE public.gov_can_read(r.user_id)),
    'lifecycle:licence:' || _item || ':' || md5(upper(old.licence) || '>' || upper(lic)), 'committee', _item,
    left('Licence change for ' || name || ': ' || old.licence || ' → ' || lic || '. Check the terms before new use.',300), '');
  END IF;
  RETURN jsonb_build_object('ok',true,'licenceChanged',true,'committeeNotice',CASE WHEN held THEN 'held' ELSE 'sent' END);
 END IF;
 RETURN jsonb_build_object('ok',true,'licenceChanged',false);
END $$;
REVOKE ALL ON FUNCTION public.lifecycle_record(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_record(uuid,text,jsonb) TO service_role;

-- End-of-support plan for a day: the technology's chosen version in use, its end date and which
-- notice (6 or 3 months) is due. Recipient: the owner, else active admins.
CREATE FUNCTION public.lifecycle_eol_plan(_today date) RETURNS TABLE(item_id text, name text, cycle text, eol date, stage text, recipients uuid[])
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH tracked AS (
  SELECT l.item_id, left(coalesce(i.data->>'name',i.id),120) AS name, l.eol_cycle AS cycle,
   (SELECT CASE WHEN r->>'eolFrom' ~ '^\d{4}-\d{2}-\d{2}$' THEN (r->>'eolFrom')::date END
      FROM jsonb_array_elements(l.eol_releases) r WHERE lower(r->>'name') = lower(l.eol_cycle) LIMIT 1) AS eol,
   coalesce(s.owner_user_id, a.owner_id) AS owner
  FROM public.technology_lifecycle l JOIN public.radar_items i ON i.id=l.item_id
  LEFT JOIN public.technology_stewardship s ON s.item_id=l.item_id
  LEFT JOIN public.technology_access_state a ON a.item_id=l.item_id
  WHERE l.eol_cycle IS NOT NULL AND l.eol_error IS NULL
 )
 SELECT t.item_id, t.name, t.cycle, t.eol,
  CASE WHEN _today >= (t.eol - interval '3 months')::date THEN '3m' ELSE '6m' END,
  CASE WHEN t.owner IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id=t.owner AND (u.banned_until IS NULL OR u.banned_until<=now()))
            AND public.feature_allowed('lifecycle_data', t.owner)
       THEN ARRAY[t.owner]
       ELSE ARRAY(SELECT r.user_id FROM public.user_roles r WHERE r.role='admin' AND public.is_active_admin(r.user_id)) END
 FROM tracked t
 WHERE t.eol IS NOT NULL AND _today >= (t.eol - interval '6 months')::date AND _today < t.eol
$$;
REVOKE ALL ON FUNCTION public.lifecycle_eol_plan(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_eol_plan(date) TO service_role;

-- Ends a run: releases the lease and sends due end-of-support notices (deduped per technology,
-- version, date and stage) unless the delivery hold is on; held runs only count.
CREATE FUNCTION public.lifecycle_finish(_token uuid, _result jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.lifecycle_state; p record; due integer := 0; sent integer := 0; key text;
 today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; out jsonb;
BEGIN
 SELECT * INTO s FROM public.lifecycle_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token THEN RETURN jsonb_build_object('ok',false,'code','lease_lost'); END IF;
 IF public.feature_enabled('lifecycle_data') THEN
  FOR p IN SELECT * FROM public.lifecycle_eol_plan(today) LOOP
   key := 'lifecycle:eol:' || p.item_id || ':' || p.cycle || ':' || p.eol::text || ':' || p.stage;
   IF EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
   due := due + 1;
   IF s.delivery_released AND cardinality(p.recipients) > 0 THEN
    PERFORM public.notify_users(p.recipients, key, 'ops_alert', p.item_id,
     left(p.name || ' ' || p.cycle || ' reaches end of support on ' || p.eol::text || ' (' ||
      CASE WHEN p.stage='3m' THEN 'within 3 months' ELSE 'within 6 months' END || '). Plan the upgrade.', 300), '');
    sent := sent + 1;
   END IF;
  END LOOP;
 END IF;
 out := jsonb_build_object('run', CASE WHEN jsonb_typeof(_result)='object' AND length(_result::text) < 4000 THEN _result ELSE '{}'::jsonb END,
  'eolNoticesDue', due, 'eolNoticesSent', sent, 'delivery', CASE WHEN s.delivery_released THEN 'released' ELSE 'held' END);
 UPDATE public.lifecycle_state SET lease_token=NULL, lease_until=NULL, last_run_at=now(), last_result=out WHERE id=1;
 RETURN jsonb_build_object('ok',true) || out;
END $$;
REVOKE ALL ON FUNCTION public.lifecycle_finish(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lifecycle_finish(uuid,jsonb) TO service_role;
