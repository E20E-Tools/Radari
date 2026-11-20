-- STAGED ONLY. Owner approval required before applying to the shared backend.
-- No technology/settings data writes. Dedicated homeLayout row, active-admin CAS RPC.
CREATE OR REPLACE FUNCTION public.home_layout_default() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO public, pg_temp AS $$ SELECT '{"schema":1,"screens":{"entry":{"global":{},"blocks":[{"id":"entry-logo","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-title","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-subtitle","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-choice","type":"builtin","visible":true,"removed":false,"order":3,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-signin","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-guest","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]},"welcome":{"global":{},"blocks":[{"id":"welcome-icon","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-title","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-intro","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"ring-adopt","type":"builtin","visible":true,"removed":false,"order":3,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-trial","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-assess","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-hold","type":"builtin","visible":true,"removed":false,"order":6,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-sections","type":"builtin","visible":true,"removed":false,"order":7,"desktop":{"span":6,"align":"stretch"},"tablet":{"span":6,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-latest","type":"builtin","visible":true,"removed":false,"order":8,"desktop":{"span":6,"align":"stretch"},"tablet":{"span":6,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-explore","type":"builtin","visible":true,"removed":false,"order":9,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]},"radar":{"global":{},"blocks":[{"id":"radar-banner","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-filters","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-chart","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-timeline","type":"builtin","visible":true,"removed":false,"order":3,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-legend","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-list","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]}}}'::jsonb $$;
CREATE OR REPLACE FUNCTION public.home_layout_color_valid(v jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO public, pg_temp AS $$
 SELECT CASE WHEN jsonb_typeof(v)<>'object' THEN false
 WHEN v->>'mode'='token' THEN (v-'mode'-'token')='{}' AND v->>'token' IN ('background','foreground','card','card-foreground','primary','primary-foreground','accent','accent-foreground','muted','muted-foreground','border','destructive')
 WHEN v->>'mode'='custom' THEN (v-'mode'-'light'-'dark')='{}' AND v->>'light' ~ '^#[0-9a-fA-F]{6}$' AND v->>'dark' ~ '^#[0-9a-fA-F]{6}$'
 ELSE false END
$$;
CREATE OR REPLACE FUNCTION public.home_layout_valid(v jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path TO public, pg_temp AS $$
DECLARE s text; sc jsonb; b jsonb; k text; x jsonb; field text; n numeric; seen text[]; required text[]; id text; url text;
BEGIN
 IF v IS NULL OR jsonb_typeof(v)<>'object' OR (v-'schema'-'screens')<>'{}' OR v->'schema' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(v->'screens')<>'object' OR ((v->'screens')-'entry'-'welcome'-'radar')<>'{}' THEN RETURN false; END IF;
 FOREACH s IN ARRAY ARRAY['entry','welcome','radar'] LOOP
  sc:=v->'screens'->s;
  IF sc IS NULL OR jsonb_typeof(sc)<>'object' OR (sc-'global'-'blocks')<>'{}' OR jsonb_typeof(sc->'global')<>'object' OR jsonb_typeof(sc->'blocks')<>'array' OR jsonb_array_length(sc->'blocks')>60 THEN RETURN false; END IF;
  required:=CASE s WHEN 'entry' THEN ARRAY['entry-logo','entry-title','entry-subtitle','entry-choice','entry-signin','entry-guest'] WHEN 'welcome' THEN ARRAY['welcome-icon','welcome-title','welcome-intro','ring-adopt','ring-trial','ring-assess','ring-hold','welcome-sections','welcome-latest','welcome-explore'] ELSE ARRAY['radar-banner','radar-filters','radar-chart','radar-timeline','radar-legend','radar-list'] END;
  seen:=ARRAY[]::text[];
  FOR k,x IN SELECT * FROM jsonb_each(sc->'global') LOOP
   IF k IN ('background','primary','accent') THEN IF NOT coalesce(public.home_layout_color_valid(x),false) THEN RETURN false; END IF;
   ELSIF k IN ('headingFont','bodyFont') THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('theme','Space Grotesk','DM Sans','Nunito','IBM Plex Mono','Playfair Display','Alexandria','Geist','Sora','JetBrains Mono','Orbitron','IBM Plex Sans Arabic') THEN RETURN false; END IF;
   ELSIF k IN ('maxWidth','spacing','radius') THEN
    IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric;
    IF n<>trunc(n) OR n<(CASE k WHEN 'maxWidth' THEN 320 ELSE 0 END) OR n>(CASE k WHEN 'maxWidth' THEN 1920 ELSE 64 END) THEN RETURN false; END IF;
   ELSE RETURN false; END IF;
  END LOOP;
  FOR b IN SELECT * FROM jsonb_array_elements(sc->'blocks') LOOP
   IF NOT (b ?& ARRAY['id','type','visible','removed','order','desktop','tablet','mobile','style','props']) OR jsonb_typeof(b)<>'object' OR (b-'id'-'type'-'visible'-'removed'-'order'-'desktop'-'tablet'-'mobile'-'style'-'props')<>'{}' THEN RETURN false; END IF;
   id:=b->>'id';
   IF id IS NULL OR id !~ '^[a-z][a-z0-9-]{0,79}$' OR id=ANY(seen) OR b->>'type' NOT IN ('builtin','heading','text','button','image','card','stats','latest','callout','divider','spacer') THEN RETURN false; END IF;
   seen:=array_append(seen,id);
   IF (b->>'type'='builtin')<>(id=ANY(required)) THEN RETURN false; END IF;
   IF jsonb_typeof(b->'visible')<>'boolean' OR jsonb_typeof(b->'removed')<>'boolean' OR jsonb_typeof(b->'order')<>'number' THEN RETURN false; END IF;
   n:=(b->>'order')::numeric; IF n<>trunc(n) OR n<0 OR n>59 THEN RETURN false; END IF;
   FOREACH field IN ARRAY ARRAY['desktop','tablet','mobile'] LOOP
    x:=b->field; IF x IS NULL OR jsonb_typeof(x)<>'object' OR NOT (x ?& ARRAY['span','align']) OR (x-'span'-'align')<>'{}' OR jsonb_typeof(x->'span')<>'number' OR x->>'align' NOT IN ('start','center','end','stretch') THEN RETURN false; END IF;
    n:=(x->>'span')::numeric; IF n<>trunc(n) OR n<1 OR n>12 THEN RETURN false; END IF;
   END LOOP;
   IF jsonb_typeof(b->'style')<>'object' OR jsonb_typeof(b->'props')<>'object' THEN RETURN false; END IF;
   FOR k,x IN SELECT * FROM jsonb_each(b->'style') LOOP
    IF k IN ('background','color','borderColor') THEN IF NOT coalesce(public.home_layout_color_valid(x),false) THEN RETURN false; END IF;
    ELSIF k='font' THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('theme','Space Grotesk','DM Sans','Nunito','IBM Plex Mono','Playfair Display','Alexandria','Geist','Sora','JetBrains Mono','Orbitron','IBM Plex Sans Arabic') THEN RETURN false; END IF;
    ELSIF k='shadow' THEN IF x#>>'{}' NOT IN ('none','small','medium','large') THEN RETURN false; END IF;
    ELSIF k='fontWeight' THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('400','500','600','700','800') THEN RETURN false; END IF;
    ELSIF k='textAlign' THEN IF x#>>'{}' NOT IN ('start','center','end') THEN RETURN false; END IF;
    ELSIF k IN ('borderWidth','radius','padding','margin','fontSize','width','height') THEN
     IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric;
     IF n<>trunc(n) OR n<(CASE WHEN k='fontSize' THEN 10 WHEN k IN ('width','height') THEN 44 ELSE 0 END) OR n>(CASE WHEN k='borderWidth' THEN 12 WHEN k IN ('radius','margin') THEN 64 WHEN k IN ('width','height') THEN 1600 ELSE 96 END) THEN RETURN false; END IF;
    ELSE RETURN false; END IF;
   END LOOP;
   FOR k,x IN SELECT * FROM jsonb_each(b->'props') LOOP
    IF k IN ('title','titleAr','text','textAr','label','labelAr','alt') THEN
     IF jsonb_typeof(x)<>'string' OR length(x#>>'{}')>(CASE WHEN k IN ('text','textAr') THEN 4000 ELSE 160 END) OR x#>>'{}' ~ '[<>]' THEN RETURN false; END IF;
    ELSIF k IN ('href','src') THEN
     IF jsonb_typeof(x)<>'string' OR length(x#>>'{}')>1000 THEN RETURN false; END IF;
     url:=x#>>'{}';
     IF url<>'' AND NOT (url ~ '^https://[^[:space:]"<>@]+([/@?#][^[:space:]"<>]*)?$') AND NOT (k='href' AND url IN ('/','/technologies','/history','/compare','/inspector','/timeline','/requests','/trends','/ai-suggest','/dependencies','/reviews','/notifications','/dashboard','/security','/monitoring','/dependency-monitoring','/manage/committee','/manage/integrations','/api-docs','/manage/help')) AND NOT (k='src' AND url ~ '^/brand/logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$') THEN RETURN false; END IF;
    ELSIF k='stats' THEN IF x#>>'{}' NOT IN ('rings','sections') THEN RETURN false; END IF;
    ELSIF k='level' THEN IF x#>>'{}' NOT IN ('h1','h2','h3') THEN RETURN false; END IF;
    ELSIF k='limit' THEN IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric; IF n<>trunc(n) OR n<1 OR n>20 THEN RETURN false; END IF;
    ELSE RETURN false; END IF;
   END LOOP;
   IF b->>'type'='image' AND (coalesce(b->'props'->>'src','')='' OR btrim(coalesce(b->'props'->>'alt',''))='') THEN RETURN false; END IF;
  END LOOP;
  IF NOT required<@seen THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
-- A restrictive row policy preserves every existing policy for other config keys.
CREATE POLICY home_layout_private_read ON public.radar_config AS RESTRICTIVE FOR SELECT TO authenticated
 USING (key<>'homeLayout' OR public.is_active_admin(auth.uid()));
CREATE OR REPLACE FUNCTION public.home_layout_write_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO public, pg_temp AS $$
BEGIN
 IF (CASE WHEN TG_OP='DELETE' THEN OLD.key ELSE NEW.key END)='homeLayout' OR (TG_OP='UPDATE' AND OLD.key='homeLayout') THEN
  IF current_user<>'postgres' OR coalesce(current_setting('app.home_layout_rpc',true),'')<>'yes' THEN RAISE EXCEPTION 'home_layout_rpc_required' USING ERRCODE='42501'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER home_layout_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION public.home_layout_write_guard();
CREATE OR REPLACE FUNCTION public.home_layout_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN
 IF NOT coalesce(public.is_active_admin(auth.uid()),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_build_object('value',value,'updated_at',updated_at) FROM public.radar_config WHERE key='homeLayout'),'{"value":{"draft":null,"published":null,"history":[]},"updated_at":null}'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.home_layout_save(_layout jsonb, _expected timestamptz, _action text, _version text DEFAULT NULL, _confirmation text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE c public.radar_config%ROWTYPE; next jsonb; layout jsonb; history jsonb; at timestamptz:=clock_timestamp(); version_id text:=gen_random_uuid()::text; actor_name text;
BEGIN
 IF NOT coalesce(public.is_active_admin(auth.uid()),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 PERFORM public.feature_require('appearance',auth.uid());
 IF _action NOT IN ('draft','publish','restore','reset','import') THEN RAISE EXCEPTION 'invalid_action'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('homeLayout',0));
 SELECT * INTO c FROM public.radar_config WHERE key='homeLayout' FOR UPDATE;
 IF c.updated_at IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'home_layout_conflict'; END IF;
 next:=coalesce(c.value,'{"draft":null,"published":null,"history":[]}'::jsonb);
 layout:=_layout;
 IF _action='restore' THEN SELECT v->'layout' INTO layout FROM jsonb_array_elements(next->'history') v WHERE v->>'id'=_version; IF layout IS NULL THEN RAISE EXCEPTION 'version_not_found'; END IF; END IF;
 IF _action='reset' THEN IF _confirmation IS DISTINCT FROM 'RESET' THEN RAISE EXCEPTION 'confirmation_required'; END IF; layout:=public.home_layout_default(); END IF;
 IF NOT public.home_layout_valid(layout) THEN RAISE EXCEPTION 'invalid_home_layout'; END IF;
 next:=jsonb_set(next,'{draft}',layout);
 IF _action IN ('publish','restore','reset') THEN
  SELECT left(coalesce(nullif(btrim(raw_user_meta_data->>'full_name'),''), nullif(btrim(raw_user_meta_data->>'name'),''), nullif(btrim(raw_user_meta_data->>'display_name'),'')),120) INTO actor_name FROM auth.users WHERE id=auth.uid();
  IF actor_name ~ '[@<>[:cntrl:]]' THEN actor_name:=NULL; END IF;
  SELECT coalesce(jsonb_agg(v),'[]'::jsonb) INTO history FROM (SELECT v FROM jsonb_array_elements(jsonb_build_array(jsonb_build_object('id',version_id,'actor',auth.uid(),'actorName',actor_name,'at',at,'layout',layout)) || coalesce(next->'history','[]')) WITH ORDINALITY AS e(v,n) ORDER BY n LIMIT 20) x;
  next:=jsonb_set(jsonb_set(next,'{published}',layout),'{history}',history);
 END IF;
 PERFORM set_config('app.home_layout_rpc','yes',true);
 INSERT INTO public.radar_config(key,value,updated_at) VALUES('homeLayout',next,at) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at;
 PERFORM set_config('app.home_layout_rpc','',true);
 PERFORM public.audit_record(auth.uid(),'home_layout.'||_action,'homeLayout','success',version_id);
 RETURN jsonb_build_object('value',next,'updated_at',at);
END $$;

-- Footer credit line: editable prefix and optional https links shared with visitors (validated).
CREATE OR REPLACE FUNCTION public.radar_config_public()
RETURNS TABLE(key text, value jsonb, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT c.key,
    CASE WHEN c.key = 'settings' AND jsonb_typeof(c.value) = 'object' THEN
      jsonb_strip_nulls(jsonb_build_object(
        'title', c.value->'title', 'titleAr', c.value->'titleAr',
        'logo', CASE WHEN public.radar_logo_valid(c.value->'logo') THEN c.value->'logo' END,
        'size', c.value->'size', 'colorTheme', c.value->'colorTheme', 'fontTheme', c.value->'fontTheme',
        'footerFirst', c.value->'footerFirst', 'footerSecond', c.value->'footerSecond',
        'footerPrefix', CASE WHEN jsonb_typeof(c.value->'footerPrefix') = 'string'
                         AND char_length(c.value->>'footerPrefix') <= 80 THEN c.value->'footerPrefix' END,
        'footerFirstUrl', CASE WHEN jsonb_typeof(c.value->'footerFirstUrl') = 'string'
                         AND (c.value->>'footerFirstUrl' = '' OR c.value->>'footerFirstUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerFirstUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerFirstUrl' END,
        'footerSecondUrl', CASE WHEN jsonb_typeof(c.value->'footerSecondUrl') = 'string'
                         AND (c.value->>'footerSecondUrl' = '' OR c.value->>'footerSecondUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerSecondUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerSecondUrl' END,
        'about', CASE WHEN jsonb_typeof(c.value->'about') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'version', CASE WHEN jsonb_typeof(c.value->'about'->'version') = 'string'
              AND char_length(c.value->'about'->>'version') <= 40 THEN c.value->'about'->'version' END,
            'developers', CASE WHEN jsonb_typeof(c.value->'about'->'developers') = 'string'
              AND char_length(c.value->'about'->>'developers') <= 500 THEN c.value->'about'->'developers' END,
            'updates', CASE WHEN jsonb_typeof(c.value->'about'->'updates') = 'string'
              AND char_length(c.value->'about'->>'updates') <= 3000 THEN c.value->'about'->'updates' END)) END,
        'navMenu', c.value->'navMenu', 'guestEntryEnabled', c.value->'guestEntryEnabled',
        'ssoEnabled', to_jsonb(coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'ssoEnforced', to_jsonb(coalesce((c.value->>'ssoEnforced')::boolean, false)
                       AND coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'radarStyle', CASE WHEN c.value->>'radarStyle' IN ('pulse','neon','glass','constellation','blueprint')
                       THEN to_jsonb(c.value->>'radarStyle') END,
        'detailStyle', CASE WHEN c.value->>'detailStyle' IN ('classic','drawer','mission','glass','bento')
                       THEN to_jsonb(c.value->>'detailStyle') END,
        'radarIndicators', CASE WHEN jsonb_typeof(c.value->'radarIndicators') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'change', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'change') = 'boolean' THEN c.value->'radarIndicators'->'change' END,
            'review', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'review') = 'boolean' THEN c.value->'radarIndicators'->'review' END,
            'security', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'security') = 'boolean' THEN c.value->'radarIndicators'->'security' END,
            'licence', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'licence') = 'boolean' THEN c.value->'radarIndicators'->'licence' END))
          END))
    ELSE c.value END,
    c.updated_at
  FROM public.radar_config c
  WHERE c.key IN ('categories', 'settings')
  UNION ALL
  SELECT c.key, c.value->'published', c.updated_at FROM public.radar_config c
  WHERE c.key='homeLayout' AND public.home_layout_valid(c.value->'published');
$$;

ALTER FUNCTION public.home_layout_default() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.home_layout_default() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_layout_default() TO service_role;
ALTER FUNCTION public.home_layout_color_valid(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.home_layout_color_valid(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_layout_color_valid(jsonb) TO service_role;
ALTER FUNCTION public.home_layout_valid(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.home_layout_valid(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_layout_valid(jsonb) TO service_role;
ALTER FUNCTION public.home_layout_write_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.home_layout_write_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_layout_write_guard() TO service_role;
ALTER FUNCTION public.home_layout_read() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.home_layout_read() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_layout_read() TO service_role;
ALTER FUNCTION public.home_layout_save(jsonb,timestamptz,text,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.home_layout_save(jsonb,timestamptz,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_layout_save(jsonb,timestamptz,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.home_layout_read(), public.home_layout_save(jsonb,timestamptz,text,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.radar_config_public() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.radar_config_public() TO anon,authenticated,service_role;
