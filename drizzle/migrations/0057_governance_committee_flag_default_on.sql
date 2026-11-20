-- The web app treats a missing switch row as off; record the default-on state for the committee module.
INSERT INTO public.feature_flags (key, enabled, audience, reason)
VALUES ('governance_committee', true, 'everyone', 'Default on: governance committee module introduced')
ON CONFLICT (key) DO NOTHING;