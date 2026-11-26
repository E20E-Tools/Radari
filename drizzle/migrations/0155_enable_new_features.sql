-- Owner approved on 2026-11-26: switch on the fourteen services added in 0149-0154.
-- Audiences stay as staged (signed in for the assistants, admins for radar comparison and owner
-- suggestion). Outbound delivery keeps its own holds: tickets need TICKETING_* secrets and
-- ticket_connector.delivery_released, exit plan reminders and the quarterly email keep
-- delivery_released / their schedules, usage discovery needs USAGE_GITHUB_TOKEN and the chat bot
-- needs its Slack/Teams signing secrets, so nothing is sent until those are configured.
INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('ticketing',true,'everyone','Owner approved activation (2026-11-26)'),
 ('chat_bot',true,'everyone','Owner approved activation (2026-11-26)'),
 ('health_score',true,'everyone','Owner approved activation (2026-11-26)'),
 ('exit_plan_tracking',true,'everyone','Owner approved activation (2026-11-26)'),
 ('radar_comparison',true,'admins','Owner approved activation (2026-11-26)'),
 ('usage_discovery',true,'everyone','Owner approved activation (2026-11-26)'),
 ('lifecycle_data',true,'everyone','Owner approved activation (2026-11-26)'),
 ('ai_release_notes',true,'everyone','Owner approved activation (2026-11-26)'),
 ('ai_adr_review',true,'signed_in','Owner approved activation (2026-11-26)'),
 ('ai_impact_analysis',true,'signed_in','Owner approved activation (2026-11-26)'),
 ('ai_duplicate_check',true,'signed_in','Owner approved activation (2026-11-26)'),
 ('ai_request_writer',true,'signed_in','Owner approved activation (2026-11-26)'),
 ('ai_committee_questions',true,'signed_in','Owner approved activation (2026-11-26)'),
 ('ai_owner_suggestion',true,'admins','Owner approved activation (2026-11-26)')
ON CONFLICT(key) DO UPDATE SET enabled=true, reason=excluded.reason, updated_at=now();
