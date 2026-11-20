ALTER TABLE public.ai_usage ADD COLUMN provider text CHECK (provider IS NULL OR provider IN ('groq','openrouter','mistral','deepseek','together','ai_gateway'));
ALTER TABLE public.ai_usage ADD COLUMN cost_basis text NOT NULL DEFAULT 'legacy' CHECK (cost_basis IN ('legacy','actual','estimated','unknown'));
ALTER TABLE public.ai_usage ADD COLUMN provider_request_ids text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.ai_usage ADD COLUMN call_count integer CHECK (call_count IS NULL OR call_count BETWEEN 0 AND 1000);
ALTER TABLE public.ai_usage ADD COLUMN price_version_id uuid;
ALTER TABLE public.ai_budget_settings ADD COLUMN warning_thresholds integer[] NOT NULL DEFAULT ARRAY[70,85,95];
COMMENT ON COLUMN public.ai_usage.cost_basis IS 'Actual = validated provider-reported USD, not invoice reconciled. Legacy provenance is intentionally unknown; never infer history from current settings.';
CREATE TABLE public.ai_price_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), model text NOT NULL CHECK(length(model) BETWEEN 1 AND 200),
 input_usd_per_mtok numeric(12,6) NOT NULL CHECK(input_usd_per_mtok BETWEEN 0 AND 1000),
 output_usd_per_mtok numeric(12,6) NOT NULL CHECK(output_usd_per_mtok BETWEEN 0 AND 1000),
 effective_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 1000), UNIQUE(model,effective_at)
);
GRANT SELECT ON public.ai_price_versions TO authenticated;
GRANT ALL ON public.ai_price_versions TO service_role;
ALTER TABLE public.ai_price_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_price_admin_read ON public.ai_price_versions FOR SELECT TO authenticated USING(public.is_active_admin(auth.uid()) AND public.feature_enabled('ai'));
CREATE FUNCTION public.ai_price_version_locked() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$ BEGIN RAISE EXCEPTION 'Pricing history is immutable' USING ERRCODE='42501'; END $$;
REVOKE ALL ON FUNCTION public.ai_price_version_locked() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ai_price_version_immutable BEFORE UPDATE OR DELETE ON public.ai_price_versions FOR EACH ROW EXECUTE FUNCTION public.ai_price_version_locked();
CREATE TRIGGER ai_price_version_no_truncate BEFORE TRUNCATE ON public.ai_price_versions FOR EACH STATEMENT EXECUTE FUNCTION public.ai_price_version_locked();
ALTER TABLE public.ai_usage ADD CONSTRAINT ai_usage_price_version_fk FOREIGN KEY(price_version_id) REFERENCES public.ai_price_versions(id);
CREATE INDEX ai_price_effective_idx ON public.ai_price_versions(model,effective_at DESC);
CREATE INDEX ai_usage_analytics_idx ON public.ai_usage(started_at DESC,provider,model);
CREATE FUNCTION public.ai_cost_require() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_enabled('ai') THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.ai_cost_require() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_cost_require() TO service_role;
CREATE FUNCTION public.ai_price_save(_model text,_input numeric,_output numeric,_effective timestamptz,_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v uuid; BEGIN
 PERFORM public.ai_cost_require();
 IF _model IS NULL OR length(btrim(_model)) NOT BETWEEN 1 AND 200 OR _input IS NULL OR _output IS NULL OR _input NOT BETWEEN 0 AND 1000 OR _output NOT BETWEEN 0 AND 1000 OR _effective IS NULL OR _effective < transaction_timestamp()-interval '1 minute' OR _effective > now()+interval '366 days' OR _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Invalid pricing' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
 INSERT INTO public.ai_price_versions(model,input_usd_per_mtok,output_usd_per_mtok,effective_at,created_by,reason) VALUES(btrim(_model),_input,_output,_effective,auth.uid(),btrim(_reason)) RETURNING id INTO v;
 IF _effective <= now() THEN INSERT INTO public.ai_model_prices(model,input_usd_per_mtok,output_usd_per_mtok,updated_by) VALUES(btrim(_model),_input,_output,auth.uid()) ON CONFLICT(model) DO UPDATE SET input_usd_per_mtok=excluded.input_usd_per_mtok,output_usd_per_mtok=excluded.output_usd_per_mtok,updated_at=now(),updated_by=excluded.updated_by; END IF;
 PERFORM public.audit_record(auth.uid(),'ai.price_updated',btrim(_model),'success','version='||v::text);
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.ai_price_save(text,numeric,numeric,timestamptz,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_price_save(text,numeric,numeric,timestamptz,text) TO authenticated,service_role;
CREATE FUNCTION public.ai_cost_thresholds_set(_thresholds integer[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 PERFORM public.ai_cost_require();
 IF _thresholds IS NULL OR cardinality(_thresholds) NOT BETWEEN 1 AND 5 OR EXISTS(SELECT 1 FROM unnest(_thresholds) t WHERE t IS NULL OR t NOT BETWEEN 1 AND 100) OR cardinality(_thresholds)<>(SELECT count(DISTINCT t) FROM unnest(_thresholds) t) THEN RAISE EXCEPTION 'Invalid thresholds' USING ERRCODE='22023'; END IF;
 UPDATE public.ai_budget_settings SET warning_thresholds=ARRAY(SELECT t FROM unnest(_thresholds) t ORDER BY t) WHERE id=1;
 PERFORM public.audit_record(auth.uid(),'ai.warning_thresholds_updated','ai_budget','success',array_to_string(_thresholds,','));
END $$;
REVOKE ALL ON FUNCTION public.ai_cost_thresholds_set(integer[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_cost_thresholds_set(integer[]) TO authenticated,service_role;
CREATE FUNCTION public.ai_begin_attributed(_user uuid,_kind text,_key text,_input_chars integer,_model text,_provider text,_scheduled boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r jsonb; p public.ai_price_versions; m text; BEGIN
 IF _provider IS NULL OR _provider NOT IN ('groq','openrouter','mistral','deepseek','together','ai_gateway') OR _scheduled IS NULL THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
 m:=nullif(btrim(_model),''); IF m IS NULL THEN SELECT model INTO m FROM public.ai_provider_settings WHERE id=1; END IF;
 SELECT * INTO p FROM public.ai_price_versions WHERE model=m AND effective_at<=now() ORDER BY effective_at DESC LIMIT 1;
 IF FOUND THEN INSERT INTO public.ai_model_prices(model,input_usd_per_mtok,output_usd_per_mtok,updated_by) VALUES(m,p.input_usd_per_mtok,p.output_usd_per_mtok,p.created_by) ON CONFLICT(model) DO UPDATE SET input_usd_per_mtok=excluded.input_usd_per_mtok,output_usd_per_mtok=excluded.output_usd_per_mtok,updated_at=now(),updated_by=excluded.updated_by; END IF;
 IF _scheduled THEN r:=public.ai_begin_scheduled(_key,_input_chars,m); ELSE r:=public.ai_begin(_user,_kind,_key,_input_chars,m); END IF;
 IF r->>'ok'='true' THEN UPDATE public.ai_usage SET provider=_provider,cost_basis='unknown',price_version_id=p.id WHERE id=(r->>'id')::uuid; END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.ai_begin_attributed(uuid,text,text,integer,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_begin_attributed(uuid,text,text,integer,text,text,boolean) TO service_role;
CREATE FUNCTION public.ai_finish_observed(_id uuid,_status text,_latency integer,_output_chars integer,_tokens_in integer,_tokens_out integer,_cost numeric,_error text,_estimated boolean,_request_ids text[],_calls integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE u public.ai_usage; BEGIN
 IF _status IS NULL OR _status NOT IN ('ok','error','timeout','cancelled') OR _latency IS NULL OR _latency<0 OR _output_chars IS NULL OR _output_chars<0 OR _tokens_in<0 OR _tokens_out<0 OR (_cost IS NOT NULL AND (_cost<0 OR _cost::text IN ('NaN','Infinity','-Infinity'))) OR _calls IS NULL OR _calls NOT BETWEEN 0 AND 1000 OR cardinality(coalesce(_request_ids,'{}'))>1000 OR EXISTS(SELECT 1 FROM unnest(coalesce(_request_ids,'{}')) x WHERE x IS NULL OR x !~ '^[A-Za-z0-9_.:-]{1,200}$') THEN RAISE EXCEPTION 'Invalid usage metadata' USING ERRCODE='22023'; END IF;
 SELECT * INTO u FROM public.ai_usage WHERE id=_id AND status='running' FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM public.ai_finish(_id,_status,_latency,_output_chars,_tokens_in,_tokens_out,_cost,_error,_estimated);
 UPDATE public.ai_usage SET cost_basis=CASE WHEN cost_usd IS NULL THEN 'unknown' WHEN _cost IS NOT NULL THEN 'actual' ELSE 'estimated' END,provider_request_ids=coalesce(_request_ids,'{}'),call_count=_calls WHERE id=_id;
END $$;
REVOKE ALL ON FUNCTION public.ai_finish_observed(uuid,text,integer,integer,integer,integer,numeric,text,boolean,text[],integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_finish_observed(uuid,text,integer,integer,integer,integer,numeric,text,boolean,text[],integer) TO service_role;
CREATE FUNCTION public.ai_cost_report(_from timestamptz,_to timestamptz,_provider text DEFAULT NULL,_model text DEFAULT NULL,_user uuid DEFAULT NULL,_status text DEFAULT NULL,_grain text DEFAULT 'day',_limit integer DEFAULT 50,_offset integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r jsonb; BEGIN
 PERFORM public.ai_cost_require();
 IF _from IS NULL OR _to IS NULL OR _to<=_from OR _to-_from>interval '366 days' OR _grain IS NULL OR _grain NOT IN ('day','week','month') OR _limit IS NULL OR _limit NOT BETWEEN 1 AND 100 OR _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 OR length(_provider)>40 OR length(_model)>200 OR (_status IS NOT NULL AND _status NOT IN ('running','ok','error','timeout','cancelled')) THEN RAISE EXCEPTION 'Invalid report filters' USING ERRCODE='22023'; END IF;
 WITH filtered AS MATERIALIZED(SELECT id,provider,model,user_id,kind,started_at,finished_at,status,tokens_in,tokens_out,tokens_estimated,cost_usd,cost_basis,cost_hold_usd,latency_ms,provider_request_ids,call_count,price_version_id FROM public.ai_usage WHERE started_at>=_from AND started_at<_to AND (_provider IS NULL OR coalesce(provider,'unknown')=_provider) AND (_model IS NULL OR coalesce(model,'unknown')=_model) AND (_user IS NULL OR user_id=_user) AND (_status IS NULL OR status=_status)),
 groups AS(SELECT 'provider' AS dimension,coalesce(provider,'unknown') AS label,count(*) AS requests,coalesce(sum(tokens_in),0) AS input_tokens,coalesce(sum(tokens_out),0) AS output_tokens,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual') AS actual_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated') AS estimated_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy') AS legacy_usd,count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL) AS unknown_requests FROM filtered GROUP BY provider
 UNION ALL SELECT 'model',coalesce(model,'unknown'),count(*),coalesce(sum(tokens_in),0),coalesce(sum(tokens_out),0),sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual'),sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated'),sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy'),count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL) FROM filtered GROUP BY model),
 trend AS(SELECT date_trunc(_grain,started_at AT TIME ZONE 'UTC') AS bucket,count(*) AS requests,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual') AS actual_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated') AS estimated_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy') AS legacy_usd,count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL) AS unknown_requests FROM filtered GROUP BY 1)
 SELECT jsonb_build_object(
 'summary',(SELECT jsonb_build_object('requests',count(*),'success',count(*) FILTER(WHERE status='ok'),'failed',count(*) FILTER(WHERE status IN ('error','timeout','cancelled')),'running',count(*) FILTER(WHERE status='running'),'actual_usd',sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual'),'estimated_usd',sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated'),'legacy_usd',sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy'),'unknown_requests',count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL),'known_requests',count(*) FILTER(WHERE status<>'running' AND cost_usd IS NOT NULL),'average_known_usd',avg(cost_usd) FILTER(WHERE status<>'running' AND cost_usd IS NOT NULL),'input_tokens',coalesce(sum(tokens_in),0),'output_tokens',coalesce(sum(tokens_out),0),'estimated_token_requests',count(*) FILTER(WHERE tokens_estimated),'provider_calls',sum(call_count),'pending_usd',coalesce(sum(cost_hold_usd) FILTER(WHERE status='running'),0)) FROM filtered),
 'groups',coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM(SELECT * FROM groups ORDER BY dimension,coalesce(actual_usd,0)+coalesce(estimated_usd,0)+coalesce(legacy_usd,0) DESC,label LIMIT 400) g),'[]'::jsonb),
 'groups_truncated',(SELECT count(*)>400 FROM groups),
 'trend',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY bucket) FROM trend t),'[]'::jsonb),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM(SELECT * FROM filtered ORDER BY started_at DESC,id DESC LIMIT _limit OFFSET _offset) q),'[]'::jsonb),
 'budget',(SELECT jsonb_build_object('limit_usd',s.org_monthly_usd,'daily_limit',s.org_daily,'monthly_limit',s.org_monthly,'thresholds',s.warning_thresholds,'committed_usd',public.ai_committed_spend(NULL),'settled_usd',(SELECT coalesce(sum(cost_usd),0) FROM public.ai_usage WHERE status<>'running' AND started_at>=date_trunc('month',now())),'pending_usd',(SELECT coalesce(sum(cost_hold_usd),0) FROM public.ai_usage WHERE status='running'),'unknown_requests',(SELECT count(*) FROM public.ai_usage WHERE status<>'running' AND started_at>=date_trunc('month',now()) AND cost_usd IS NULL),'daily_requests',(SELECT count(*) FROM public.ai_usage WHERE started_at>=date_trunc('day',now())),'monthly_requests',(SELECT count(*) FROM public.ai_usage WHERE started_at>=date_trunc('month',now()))) FROM public.ai_budget_settings s WHERE id=1)
 ) INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.ai_cost_report(timestamptz,timestamptz,text,text,uuid,text,text,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_cost_report(timestamptz,timestamptz,text,text,uuid,text,text,integer,integer) TO authenticated,service_role;
CREATE FUNCTION public.ai_prices_list() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN
 PERFORM public.ai_cost_require();
 RETURN jsonb_build_object('versions',coalesce((SELECT jsonb_agg(to_jsonb(v)) FROM(SELECT * FROM public.ai_price_versions ORDER BY created_at DESC LIMIT 200) v),'[]'::jsonb),'current',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM(SELECT * FROM public.ai_model_prices ORDER BY model LIMIT 200) p),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.ai_prices_list() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_prices_list() TO authenticated,service_role;