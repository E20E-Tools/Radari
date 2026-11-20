INSERT INTO public.ai_budget_settings(id) VALUES (1) ON CONFLICT(id) DO NOTHING;
INSERT INTO public.ai_provider_settings(id) VALUES (1) ON CONFLICT(id) DO NOTHING;
INSERT INTO public.radar_config(key,value) VALUES ('settings','{"title":"Technology Radar","requireAdminMfa":false,"allowGuestAccess":true}') ON CONFLICT(key) DO NOTHING;