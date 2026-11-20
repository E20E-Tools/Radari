ALTER POLICY "Admins read ai usage" ON public.ai_usage TO authenticated USING (public.is_active_admin(auth.uid()) AND public.feature_enabled('ai'));
CREATE OR REPLACE FUNCTION public.ai_cost_require() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_enabled('ai') THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ai_budget_settings WHERE id=1) THEN RAISE EXCEPTION 'AI budget configuration unavailable' USING ERRCODE='55000'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.ai_cost_require() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_cost_require() TO service_role;