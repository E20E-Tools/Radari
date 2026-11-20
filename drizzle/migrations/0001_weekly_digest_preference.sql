ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS weekly_digest boolean NOT NULL DEFAULT false;
INSERT INTO public.notification_preferences (user_id, weekly_digest)
SELECT ur.user_id, true FROM public.user_roles ur
WHERE ur.role::text IN ('admin','editor')
ON CONFLICT (user_id) DO UPDATE SET weekly_digest = true;