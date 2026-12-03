-- Tech Radar self-hosted: upstream's staged supabase/pending/0168_architecture_drift_notice.sql,
-- adopted early so the monthly architecture snapshot can notify admins (selfhost/db/adopted.json maps
-- the upstream migration to this file once upstream releases it). Same function and grants;
-- CREATE OR REPLACE so it can run after upstream's own copy.

-- Architecture drift notice (staged 2026-12-03, rule root-57).
-- The monthly architecture snapshot compares the live foreign keys of schema public with the ones
-- drawn in diagrams/database-schema-fks.json. When they differ, this tells active admins once per
-- distinct set of differences: the caller passes a short key of the set, and the outbox event key
-- makes a repeated set a no-op. In-app only (no email, no outside delivery). Service role only.

CREATE OR REPLACE FUNCTION public.architecture_drift_notice(_key text, _count integer) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $$
DECLARE
  ob bigint;
  made integer := 0;
  title text;
BEGIN
  IF _key IS NULL OR _key !~ '^[0-9a-f]{8}$' OR _count IS NULL OR _count < 1 OR _count > 10000 THEN
    RAISE EXCEPTION 'invalid drift notice' USING ERRCODE = '22023';
  END IF;
  title := 'The database diagram is out of date: ' || _count
           || CASE WHEN _count = 1 THEN ' foreign key differs' ELSE ' foreign keys differ' END
           || ' from the live database.';
  INSERT INTO public.notification_outbox(event_key, kind, item_id, payload, processed_at)
    VALUES ('architecture_drift:' || _key, 'architecture', NULL,
            jsonb_build_object('title_en', title), now())
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO ob;
  IF ob IS NULL THEN RETURN 0; END IF;
  INSERT INTO public.notifications(user_id, outbox_id, dedupe_key, kind, title_en, title_ar, delivery, email_status)
  SELECT r.user_id, ob, 'architecture_drift:' || _key, 'architecture', title, '', 'instant', 'not_requested'
  FROM public.user_roles r
  LEFT JOIN public.notification_preferences p ON p.user_id = r.user_id
  WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)
    AND NOT coalesce(p.unsubscribed_all, false)
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  GET DIAGNOSTICS made = ROW_COUNT;
  RETURN made;
END $$;
REVOKE ALL ON FUNCTION public.architecture_drift_notice(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.architecture_drift_notice(text, integer) TO service_role;
