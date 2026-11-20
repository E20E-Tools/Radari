-- Two new service switches: the "What's new" strip and Archy's "Change the radar" mode.
-- Both on by default; no existing rows, policies or settings are changed.
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any)
VALUES ('radar_updates',false,true,'{}','{}'),
 ('ai_radar_changes',false,true,ARRAY['ai'],'{}') ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason)
VALUES ('radar_updates',true,'everyone','What''s new strip under the main menu'),
 ('ai_radar_changes',true,'everyone','Archy prepares radar changes; people confirm them') ON CONFLICT(key) DO NOTHING;
