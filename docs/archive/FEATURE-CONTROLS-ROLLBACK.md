# Feature controls DB gates — rollback (captured 2026-11-06T10:00:54Z before migration 0077)

Emergency forward migration only, after approval. Counts before: feature_flags=44, demo_snapshots=2, ai_suggestions=8; registry rows=51; demo_snapshots_admin_read USING: `is_active_admin(auth.uid())`.
Rollback: delete registry keys demo_data, settings_access, identity_security, help, ai_suggest_email only if no feature_flags rows reference them; restore registry rows below; restore view, functions and policy below.

## Registry rows (key core default_on depends_on depends_on_any)

```
adr_viewer	f	t	{}	{}
ai	f	t	{}	{}
ai_analyst	f	t	{ai}	{}
ai_assistant	f	t	{ai}	{}
ai_classify	f	t	{ai}	{}
ai_insights	f	t	{ai}	{}
ai_monthly_review	f	t	{ai}	{}
ai_trends	f	f	{ai,trends}	{}
api_keys	f	t	{}	{public_api,git_sync}
appearance	t	t	{}	{}
assessments	f	t	{}	{}
backups	t	t	{}	{}
compare	f	t	{}	{}
dashboard	f	t	{}	{}
decision_links	f	t	{}	{}
dependencies	f	t	{}	{}
dependency_monitoring	f	t	{}	{}
discussion	f	t	{}	{}
embed	f	t	{}	{}
excel_import	f	t	{}	{}
follows	f	t	{}	{}
git_sync	f	t	{}	{}
governance_center	t	t	{}	{}
governance_committee	f	t	{}	{}
help_booklet	f	t	{}	{}
history	f	t	{}	{}
inspector	f	t	{}	{}
integrations_center	f	t	{}	{}
intro_video	f	t	{}	{}
ops_monitoring	f	t	{}	{}
print_pdf	f	t	{}	{}
public_api	f	t	{}	{}
public_export_feed	f	t	{}	{}
qr_share	f	t	{}	{}
radar_home	t	t	{}	{}
reports_activity	f	t	{}	{}
requests	f	t	{}	{}
reviews	f	t	{}	{}
saved_views	f	t	{dashboard}	{}
search_palette	f	t	{}	{}
sections	f	t	{}	{}
security_audit	f	t	{}	{}
sso	f	t	{}	{}
team_usage	f	t	{}	{}
tech_detail	t	t	{}	{}
technologies_list	f	t	{}	{}
timeline	f	t	{}	{}
trends	f	t	{}	{}
visitor_analytics	f	t	{}	{}
webhooks	f	t	{}	{}
weekly_digest	f	t	{follows}	{}
```

## View

```sql
CREATE OR REPLACE VIEW public.feature_registry_defaults AS
 SELECT key,
    core,
    true AS default_on,
    depends_on,
    depends_on_any
   FROM ( VALUES ('radar_home'::text,true,'{}'::text[],'{}'::text[]), ('tech_detail'::text,true,'{}'::text[],'{}'::text[]), ('technologies_list'::text,false,'{}'::text[],'{}'::text[]), ('sections'::text,false,'{}'::text[],'{}'::text[]), ('search_palette'::text,false,'{}'::text[],'{}'::text[]), ('compare'::text,false,'{}'::text[],'{}'::text[]), ('inspector'::text,false,'{}'::text[],'{}'::text[]), ('follows'::text,false,'{}'::text[],'{}'::text[]), ('history'::text,false,'{}'::text[],'{}'::text[]), ('timeline'::text,false,'{}'::text[],'{}'::text[]), ('decision_links'::text,false,'{}'::text[],'{}'::text[]), ('trends'::text,false,'{}'::text[],'{}'::text[]), ('requests'::text,false,'{}'::text[],'{}'::text[]), ('assessments'::text,false,'{}'::text[],'{}'::text[]), ('reviews'::text,false,'{}'::text[],'{}'::text[]), ('dashboard'::text,false,'{}'::text[],'{}'::text[]), ('dependencies'::text,false,'{}'::text[],'{}'::text[]), ('governance_center'::text,true,'{}'::text[],'{}'::text[]), ('ai'::text,false,'{}'::text[],'{}'::text[]), ('ai_assistant'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_analyst'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_monthly_review'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_classify'::text,false,'{ai}'::text[],'{}'::text[]), ('ai_insights'::text,false,'{ai}'::text[],'{}'::text[]), ('excel_import'::text,false,'{}'::text[],'{}'::text[]), ('git_sync'::text,false,'{}'::text[],'{}'::text[]), ('reports_activity'::text,false,'{}'::text[],'{}'::text[]), ('appearance'::text,true,'{}'::text[],'{}'::text[]), ('backups'::text,true,'{}'::text[],'{}'::text[]), ('public_api'::text,false,'{}'::text[],'{}'::text[]), ('public_export_feed'::text,false,'{}'::text[],'{}'::text[]), ('embed'::text,false,'{}'::text[],'{}'::text[]), ('integrations_center'::text,false,'{}'::text[],'{}'::text[]), ('webhooks'::text,false,'{}'::text[],'{}'::text[]), ('adr_viewer'::text,false,'{}'::text[],'{}'::text[]), ('sso'::text,false,'{}'::text[],'{}'::text[]), ('api_keys'::text,false,'{}'::text[],'{public_api,git_sync}'::text[]), ('weekly_digest'::text,false,'{follows}'::text[],'{}'::text[]), ('qr_share'::text,false,'{}'::text[],'{}'::text[]), ('print_pdf'::text,false,'{}'::text[],'{}'::text[]), ('intro_video'::text,false,'{}'::text[],'{}'::text[]), ('help_booklet'::text,false,'{}'::text[],'{}'::text[]), ('visitor_analytics'::text,false,'{}'::text[],'{}'::text[]), ('discussion'::text,false,'{}'::text[],'{}'::text[]), ('team_usage'::text,false,'{}'::text[],'{}'::text[]), ('saved_views'::text,false,'{dashboard}'::text[],'{}'::text[]), ('governance_committee'::text,false,'{}'::text[],'{}'::text[]), ('security_audit'::text,false,'{}'::text[],'{}'::text[]), ('ops_monitoring'::text,false,'{}'::text[],'{}'::text[]), ('dependency_monitoring'::text,false,'{}'::text[],'{}'::text[]), ('ai_trends'::text,false,'{ai,trends}'::text[],'{}'::text[])) v(key, core, depends_on, depends_on_any);
```

## Functions

```sql
CREATE OR REPLACE FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.feature_require_operation('ai_monthly_review');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $function$

CREATE OR REPLACE FUNCTION public.demo_snapshot_build()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'format', 'e20e-radar-demo', 'version', 1, 'generated_at', now(),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'sort', sort, 'data', data) ORDER BY sort, id) FROM radar_items), '[]'::jsonb),
    'categories', coalesce((SELECT value FROM radar_config WHERE key='categories'), '[]'::jsonb),
    'settings', coalesce((SELECT value - 'requireAdminMfa' FROM radar_config WHERE key='settings'), '{}'::jsonb),
    'stewardship', coalesce((SELECT jsonb_agg(to_jsonb(s) - 'owner_user_id' - 'updated_by' - 'revision' - 'updated_at' ORDER BY item_id) FROM technology_stewardship s), '[]'::jsonb)
  );
END $function$

CREATE OR REPLACE FUNCTION public.demo_snapshot_capture(_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d jsonb; nid uuid;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  d := public.demo_snapshot_build();
  INSERT INTO demo_snapshots(created_by, note, item_count, data)
  VALUES (auth.uid(), left(coalesce(_note,''), 200), jsonb_array_length(d->'items'), d)
  RETURNING id INTO nid;
  RETURN nid;
END $function$

```
