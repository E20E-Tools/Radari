-- Owner approved on 2026-11-27: switch on the AI report and dashboard builder added in 0156.
-- Audiences stay as staged: admins for the report builder (the Reports screen is admin-only),
-- signed-in people for the dashboard builder. Both still depend on the AI master switch and use
-- the existing AI budget and daily limit.
INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('ai_report_builder',true,'admins','Owner approved activation (2026-11-27)'),
 ('ai_dashboard_builder',true,'signed_in','Owner approved activation (2026-11-27)')
ON CONFLICT(key) DO UPDATE SET enabled=true, reason=excluded.reason, updated_at=now();
