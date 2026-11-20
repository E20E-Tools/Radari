REVOKE ALL ON public.feature_flags FROM PUBLIC,anon,authenticated;
GRANT SELECT(key,enabled,audience) ON public.feature_flags TO anon,authenticated;
REVOKE ALL ON public.feature_registry FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.feature_registry TO anon,authenticated;
REVOKE ALL ON public.feature_registry_defaults FROM PUBLIC,anon,authenticated;
REVOKE ALL ON public.feature_flags_public FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.feature_flags_public TO anon,authenticated;
REVOKE ALL ON public.feature_flag_events FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.feature_flag_events TO authenticated;
DO $fix$ DECLARE definition text; BEGIN definition:=pg_get_functiondef('public.feature_flag_set(jsonb,text)'::regprocedure); definition:=replace(definition,'''feature.toggle'',r.key,''ok'',summary','''feature.toggle'',r.key,''success'',summary'); EXECUTE definition; END $fix$;