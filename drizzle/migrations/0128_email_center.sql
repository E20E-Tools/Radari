-- Email center: one switch per email topic (all OFF until an admin turns one on), a bridge that
-- emails in-app notifications to people who asked for email copies, and a "new request to
-- review" notice for admins. Nothing is sent without the provider secrets and a scheduled job.

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_email_status_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_email_status_check
  CHECK (email_status = ANY (ARRAY['not_requested', 'unavailable', 'sending', 'sent', 'failed']));

CREATE TABLE IF NOT EXISTS public.email_topics (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]{2,40}$'),
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.email_topics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_topics FROM anon, authenticated;
GRANT SELECT ON public.email_topics TO authenticated;
DROP POLICY IF EXISTS email_topics_admin_read ON public.email_topics;
CREATE POLICY email_topics_admin_read ON public.email_topics FOR SELECT TO authenticated
  USING (public.is_active_admin((SELECT auth.uid())));

/** Admin switch for one topic; every change is logged. */
CREATE OR REPLACE FUNCTION public.email_topic_set(_key text, _enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF _key IS NULL OR _key !~ '^[a-z_]{2,40}$' THEN RAISE EXCEPTION 'Invalid topic'; END IF;
  INSERT INTO public.email_topics(key, enabled, updated_at, updated_by)
    VALUES (_key, coalesce(_enabled, false), now(), auth.uid())
  ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now(), updated_by = auth.uid();
  INSERT INTO public.admin_activity(user_id, action, target, details)
    VALUES (auth.uid(), 'email_topic_' || CASE WHEN _enabled THEN 'on' ELSE 'off' END, _key, NULL);
END $$;
REVOKE ALL ON FUNCTION public.email_topic_set(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.email_topic_set(text, boolean) TO authenticated;

/** Topic that governs email copies of a notification. */
CREATE OR REPLACE FUNCTION public.notification_email_topic(_kind text, _request uuid)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN _kind = 'request_review' THEN 'request_new'
    WHEN _kind = 'committee' THEN 'committee_notices'
    WHEN _request IS NOT NULL THEN 'request_updates'
    ELSE 'followed_changes'
  END
$$;

/** New request → in-app notice for every active admin except the requester. */
CREATE OR REPLACE FUNCTION public.notify_admins_new_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ob bigint;
BEGIN
  -- Notifications hang off an outbox event; this one fans out to admins only (no item, no followers).
  INSERT INTO public.notification_outbox(event_key, kind, item_id, payload, processed_at)
    VALUES ('request_new:' || NEW.id, 'request_review', NULL,
            jsonb_build_object('title_en', left('New request to review: ' || coalesce(NEW.payload->>'name', 'technology'), 300)),
            now())
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO ob;
  IF ob IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(user_id, outbox_id, dedupe_key, kind, title_en, title_ar, request_id, delivery, email_status)
  SELECT r.user_id, ob, 'request_new:' || NEW.id, 'request_review',
         left('New request to review: ' || coalesce(NEW.payload->>'name', 'technology'), 300), '',
         NEW.id, 'instant',
         CASE WHEN coalesce(p.email_requested, false) THEN 'unavailable' ELSE 'not_requested' END
  FROM public.user_roles r
  LEFT JOIN public.notification_preferences p ON p.user_id = r.user_id
  WHERE r.role = 'admin' AND r.user_id <> NEW.user_id AND public.is_active_admin(r.user_id)
    AND NOT coalesce(p.unsubscribed_all, false)
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS technology_requests_notify_admins ON public.technology_requests;
CREATE TRIGGER technology_requests_notify_admins AFTER INSERT ON public.technology_requests
  FOR EACH ROW EXECUTE FUNCTION public.notify_admins_new_request();

/** Bridge (service role only): claim notifications waiting for an email copy whose topic is on. */
CREATE OR REPLACE FUNCTION public.notification_email_claim(_limit integer)
RETURNS TABLE(id bigint, user_id uuid, kind text, title text, item_id text, request_id uuid, topic text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Not allowed'; END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT n.id FROM public.notifications n
    JOIN public.email_topics t ON t.key = public.notification_email_topic(n.kind, n.request_id) AND t.enabled
    WHERE n.email_status = 'unavailable' AND n.created_at > now() - interval '7 days'
    ORDER BY n.id LIMIT greatest(1, least(coalesce(_limit, 25), 100))
    FOR UPDATE OF n SKIP LOCKED
  )
  UPDATE public.notifications n SET email_status = 'sending' FROM picked
  WHERE n.id = picked.id
  RETURNING n.id, n.user_id, n.kind, n.title_en, n.item_id, n.request_id,
            public.notification_email_topic(n.kind, n.request_id);
END $$;
REVOKE ALL ON FUNCTION public.notification_email_claim(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_email_claim(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_email_done(_id bigint, _ok boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Not allowed'; END IF;
  UPDATE public.notifications SET email_status = CASE WHEN _ok THEN 'sent' ELSE 'failed' END
  WHERE id = _id AND email_status = 'sending';
END $$;
REVOKE ALL ON FUNCTION public.notification_email_done(bigint, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_email_done(bigint, boolean) TO service_role;
