-- The web app treats a missing switch row as off; record the default-on state for these modules.
INSERT INTO public.feature_flags (key, enabled, audience, reason)
VALUES ('saved_views', true, 'everyone', 'Default on: saved views switch introduced'),
       ('ai_insights', true, 'everyone', 'Default on: AI insights switch introduced')
ON CONFLICT (key) DO NOTHING;