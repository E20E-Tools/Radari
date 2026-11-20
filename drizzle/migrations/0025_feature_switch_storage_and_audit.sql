CREATE TABLE public.feature_registry (key text PRIMARY KEY, core boolean NOT NULL DEFAULT false, default_on boolean NOT NULL DEFAULT true, depends_on text[] NOT NULL DEFAULT '{}', depends_on_any text[] NOT NULL DEFAULT '{}');
GRANT SELECT ON public.feature_registry TO anon, authenticated; GRANT ALL ON public.feature_registry TO service_role;
ALTER TABLE public.feature_registry ENABLE ROW LEVEL SECURITY;
CREATE POLICY feature_registry_read ON public.feature_registry FOR SELECT TO anon, authenticated USING (true);
CREATE VIEW public.feature_registry_defaults AS SELECT v.key,v.core,true AS default_on,v.depends_on,v.depends_on_any FROM (VALUES
('radar_home',true,'{}'::text[],'{}'::text[]),('tech_detail',true,'{}','{}'),('technologies_list',false,'{}','{}'),('sections',false,'{}','{}'),('search_palette',false,'{}','{}'),('compare',false,'{}','{}'),('inspector',false,'{}','{}'),('follows',false,'{}','{}'),('editions',false,'{}','{}'),('whats_new',false,'{}','{}'),('history',false,'{}','{}'),('timeline',false,'{}','{}'),('decision_links',false,'{}','{}'),('trends',false,'{}','{}'),('requests',false,'{}','{}'),('assessments',false,'{}','{}'),('reviews',false,'{}','{}'),('dashboard',false,'{}','{}'),('dependencies',false,'{}','{}'),('governance_center',true,'{}','{}'),('ai',false,'{}','{}'),('ai_assistant',false,'{ai}','{}'),('ai_analyst',false,'{ai}','{}'),('ai_monthly_review',false,'{ai}','{}'),('ai_classify',false,'{ai}','{}'),('excel_import',false,'{}','{}'),('git_sync',false,'{}','{}'),('reports_activity',false,'{}','{}'),('appearance',true,'{}','{}'),('backups',true,'{}','{}'),('public_api',false,'{}','{}'),('public_export_feed',false,'{}','{}'),('embed',false,'{}','{}'),('integrations_center',false,'{}','{}'),('webhooks',false,'{}','{}'),('adr_viewer',false,'{}','{}'),('sso',false,'{}','{}'),('api_keys',false,'{}','{public_api,git_sync}'),('email_server',false,'{}','{}'),('weekly_digest',false,'{follows}','{}'),('qr_share',false,'{}','{}'),('print_pdf',false,'{}','{}'),('intro_video',false,'{}','{}'),('help_booklet',false,'{}','{}'),('visitor_analytics',false,'{}','{}'),('board_review',false,'{}','{}')) AS v(key,core,depends_on,depends_on_any);
REVOKE ALL ON public.feature_registry_defaults FROM PUBLIC, anon, authenticated; GRANT SELECT ON public.feature_registry_defaults TO service_role;
-- Backfill the new registry from its immutable schema-defined defaults.
INSERT INTO public.feature_registry SELECT * FROM public.feature_registry_defaults;
CREATE TABLE public.feature_flags (key text PRIMARY KEY REFERENCES public.feature_registry(key), enabled boolean NOT NULL, audience text NOT NULL DEFAULT 'everyone' CHECK(audience IN ('everyone','signed_in','staff','admins')), updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL DEFAULT '');
GRANT ALL ON public.feature_flags TO service_role;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
CREATE VIEW public.feature_flags_public WITH (security_barrier=true) AS SELECT key,enabled,audience FROM public.feature_flags;
GRANT SELECT ON public.feature_flags_public TO anon,authenticated; GRANT ALL ON public.feature_flags_public TO service_role;
CREATE TABLE public.feature_flag_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, key text NOT NULL REFERENCES public.feature_registry(key), old_enabled boolean NOT NULL, new_enabled boolean NOT NULL, old_audience text NOT NULL, new_audience text NOT NULL, reason text NOT NULL, actor uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.feature_flag_events TO authenticated; GRANT ALL ON public.feature_flag_events TO service_role; GRANT USAGE,SELECT ON SEQUENCE public.feature_flag_events_id_seq TO service_role;
ALTER TABLE public.feature_flag_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY feature_event_admin_read ON public.feature_flag_events FOR SELECT TO authenticated USING(public.is_active_admin(auth.uid()));
CREATE FUNCTION public.feature_event_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$ BEGIN RAISE EXCEPTION 'immutable_feature_history'; END $$;
CREATE TRIGGER feature_event_no_update BEFORE UPDATE OR DELETE ON public.feature_flag_events FOR EACH ROW EXECUTE FUNCTION public.feature_event_immutable();
CREATE TRIGGER feature_event_no_truncate BEFORE TRUNCATE ON public.feature_flag_events FOR EACH STATEMENT EXECUTE FUNCTION public.feature_event_immutable();
CREATE FUNCTION public.feature_allowed(_key text,_uid uuid DEFAULT auth.uid(),_seen text[] DEFAULT '{}') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.feature_registry; f public.feature_flags; role_name text; parent text; any_ok boolean:=false;
BEGIN
 SELECT * INTO r FROM public.feature_registry WHERE key=_key; IF NOT FOUND OR _key=ANY(_seen) THEN RETURN false; END IF;
 IF r.core THEN RETURN true; END IF;
 SELECT * INTO f FROM public.feature_flags WHERE key=_key;
 IF NOT coalesce(f.enabled,r.default_on) THEN RETURN false; END IF;
 SELECT role::text INTO role_name FROM public.user_roles WHERE user_id=_uid;
 IF coalesce(f.audience,'everyone')='signed_in' AND role_name IS NULL THEN RETURN false; END IF;
 IF f.audience='staff' AND coalesce(role_name,'') NOT IN ('editor','admin') THEN RETURN false; END IF;
 IF f.audience='admins' AND (role_name IS DISTINCT FROM 'admin' OR NOT public.is_active_admin(_uid)) THEN RETURN false; END IF;
 FOREACH parent IN ARRAY r.depends_on LOOP IF NOT public.feature_allowed(parent,_uid,_seen||_key) THEN RETURN false; END IF; END LOOP;
 IF cardinality(r.depends_on_any)>0 THEN FOREACH parent IN ARRAY r.depends_on_any LOOP any_ok:=any_ok OR public.feature_allowed(parent,_uid,_seen||_key); END LOOP; IF NOT any_ok THEN RETURN false; END IF; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.feature_allowed(text,uuid,text[]) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.feature_allowed(text,uuid,text[]) TO anon,authenticated,service_role;
CREATE FUNCTION public.feature_require(_key text,_uid uuid DEFAULT auth.uid()) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 IF NOT public.feature_allowed(_key,_uid) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.feature_require(text,uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.feature_require(text,uuid) TO anon,authenticated,service_role;
CREATE FUNCTION public.feature_flag_set(_changes jsonb,_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c jsonb; r public.feature_registry; prev public.feature_flags; old_on boolean; old_audience text; summary text; n integer:=0;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF _reason IS NULL OR length(btrim(_reason))<5 OR length(_reason)>1000 THEN RAISE EXCEPTION 'reason_required'; END IF;
 IF jsonb_typeof(_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(_changes)<1 OR jsonb_array_length(_changes)>100 THEN RAISE EXCEPTION 'invalid_changes'; END IF;
 IF (SELECT count(*)<>count(DISTINCT x->>'key') FROM jsonb_array_elements(_changes) x) THEN RAISE EXCEPTION 'duplicate_keys'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('feature_flags'));
 FOR c IN SELECT * FROM jsonb_array_elements(_changes) LOOP
  SELECT * INTO r FROM public.feature_registry WHERE key=c->>'key';
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_feature'; END IF; IF r.core THEN RAISE EXCEPTION 'core_feature'; END IF;
  IF jsonb_typeof(c->'enabled') IS DISTINCT FROM 'boolean' OR coalesce(c->>'audience','') NOT IN ('everyone','signed_in','staff','admins') THEN RAISE EXCEPTION 'invalid_feature_state'; END IF;
  SELECT * INTO prev FROM public.feature_flags WHERE key=r.key FOR UPDATE;
  old_on:=coalesce(prev.enabled,r.default_on); old_audience:=coalesce(prev.audience,'everyone');
  IF old_on=(c->>'enabled')::boolean AND old_audience=c->>'audience' THEN CONTINUE; END IF;
  INSERT INTO public.feature_flags(key,enabled,audience,updated_by,reason) VALUES(r.key,(c->>'enabled')::boolean,c->>'audience',auth.uid(),btrim(_reason)) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled,audience=excluded.audience,updated_by=excluded.updated_by,updated_at=now(),reason=excluded.reason;
  INSERT INTO public.feature_flag_events(key,old_enabled,new_enabled,old_audience,new_audience,reason,actor) VALUES(r.key,old_on,(c->>'enabled')::boolean,old_audience,c->>'audience',btrim(_reason),auth.uid());
  summary:=r.key||': '||CASE WHEN old_on THEN 'on' ELSE 'off' END||'→'||CASE WHEN (c->>'enabled')::boolean THEN 'on' ELSE 'off' END||' (audience '||old_audience||'→'||(c->>'audience')||'); '||btrim(_reason);
  PERFORM public.audit_record(auth.uid(),'feature.toggle',r.key,'ok',summary); n:=n+1;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'changed',n);
END $$;
REVOKE ALL ON FUNCTION public.feature_flag_set(jsonb,text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.feature_flag_set(jsonb,text) TO authenticated;
CREATE FUNCTION public.feature_flags_admin() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(f)) FROM public.feature_flags f),'[]');
END $$;
REVOKE ALL ON FUNCTION public.feature_flags_admin() FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.feature_flags_admin() TO authenticated;
ALTER PUBLICATION supabase_realtime ADD TABLE public.feature_flags;
CREATE POLICY feature_flags_realtime_read ON public.feature_flags FOR SELECT TO anon,authenticated USING(true);
-- Column-level grants ensure realtime/public reads cannot expose actor or reason metadata.
GRANT SELECT(key,enabled,audience) ON public.feature_flags TO anon,authenticated;