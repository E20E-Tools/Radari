-- Owner-approved improvements (21 Nov 2026):
-- 1) Follow a whole section (quadrant) or ring: user_follow_scopes; notify_fanout also notifies
--    scope followers, for technologies on the public radar only. Item follows work as before.
-- 2) Mentions: "@name" or "@name@domain" in a request conversation notifies the mentioned
--    person when they can already open the request (active admins, the requester, assigned
--    reviewers); in a technology discussion, any signed-in staff member. In-app only.
-- 3) Backup reviewer while away: an admin sets a backup admin and dates; while active, request
--    assignments to the away admin go to the backup, and open assignments move when it starts.
-- 4) Switch "monthly_report_email", OFF (job built; nothing sends until owner approval).

-- 1) Section / ring follows
CREATE TABLE public.user_follow_scopes (
  user_id uuid PRIMARY KEY,
  quadrants text[] NOT NULL DEFAULT '{}' CHECK (cardinality(quadrants) <= 20),
  rings text[] NOT NULL DEFAULT '{}' CHECK (rings <@ ARRAY['adopt','trial','assess','hold']::text[]),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_follow_scopes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_follow_scopes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_follow_scopes TO authenticated;
GRANT ALL ON public.user_follow_scopes TO service_role;
CREATE POLICY "Own follow scopes" ON public.user_follow_scopes FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND public.is_role_holder(auth.uid()));

CREATE OR REPLACE FUNCTION public.notify_fanout(_o notification_outbox)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _n integer; _q text; _r text;
BEGIN
  IF _o.kind <> 'edition' AND _o.item_id IS NOT NULL THEN
    -- Current ring/section (the public copy syncs after this runs); public technologies only.
    SELECT i.data->>'quadrant', i.data->>'ring' INTO _q, _r FROM radar_items i
     WHERE i.id = _o.item_id AND EXISTS (SELECT 1 FROM radar_items_public p WHERE p.id = i.id);
  END IF;
  INSERT INTO notifications(user_id, outbox_id, dedupe_key, kind, item_id, title_en, title_ar, delivery, email_status)
  SELECT who.user_id, _o.id, _o.event_key, _o.kind, _o.item_id,
         left(_o.payload->>'title_en', 300), left(_o.payload->>'title_ar', 300),
         CASE WHEN COALESCE(p.instant, true) THEN 'instant' ELSE 'digest' END,
         CASE WHEN COALESCE(p.email_requested, false) THEN 'unavailable' ELSE 'not_requested' END
  FROM (
    SELECT f.user_id FROM user_follows f
     WHERE (_o.kind = 'edition' OR _o.item_id = ANY(f.item_ids))
       AND (_o.kind = 'edition' OR cardinality(f.item_ids) > 0)
    UNION
    SELECT s.user_id FROM user_follow_scopes s
     WHERE _o.kind <> 'edition' AND (_q IS NOT NULL OR _r IS NOT NULL)
       AND (_q = ANY(s.quadrants) OR _r = ANY(s.rings))
  ) who
  JOIN user_roles r ON r.user_id = who.user_id
  LEFT JOIN notification_preferences p ON p.user_id = who.user_id
  WHERE NOT COALESCE(p.unsubscribed_all, false)
    AND (p.user_id IS NULL OR _o.kind = ANY(p.kinds))
    AND (_o.item_id IS NULL OR p.user_id IS NULL OR NOT (_o.item_id = ANY(p.muted_item_ids)))
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $function$;

-- 2) Mentions
-- People a text mentions, by "@localpart" or "@full@email", among the given candidates.
CREATE OR REPLACE FUNCTION public.mentioned_users(_text text, _candidates uuid[])
 RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT coalesce(array_agg(DISTINCT u.id), '{}')
  FROM (SELECT lower(m[1]) h FROM regexp_matches(coalesce(_text,''), '(?:^|[^A-Za-z0-9._%+-])@([A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?)', 'g') m) t
  JOIN auth.users u ON u.id = ANY(_candidates)
   AND (lower(u.email) = t.h OR lower(split_part(u.email, '@', 1)) = t.h)
$$;
REVOKE ALL ON FUNCTION public.mentioned_users(text, uuid[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.request_notify_mentions()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE i int; e jsonb; who uuid[]; eligible uuid[]; author uuid;
BEGIN
  IF jsonb_array_length(coalesce(NEW.conversation,'[]')) <= jsonb_array_length(coalesce(OLD.conversation,'[]')) THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT x) INTO eligible FROM (
    SELECT NEW.user_id x
    UNION SELECT a.reviewer_id FROM request_assignments a WHERE a.request_id = NEW.id
    UNION SELECT unnest(public.active_admin_ids())
  ) s;
  FOR i IN jsonb_array_length(coalesce(OLD.conversation,'[]')) .. jsonb_array_length(NEW.conversation) - 1 LOOP
    e := NEW.conversation -> i;
    author := nullif(e->>'userId','')::uuid;
    who := public.mentioned_users(coalesce(e->>'message','') || ' ' || coalesce(e->>'reason',''), eligible);
    who := array_remove(who, author);
    IF cardinality(who) > 0 THEN
      PERFORM public.notify_users(who, 'request-mention:'||NEW.id||':'||i, 'request_stage', NEW.item_id,
        'You were mentioned on the request: '||left(coalesce(NEW.payload->>'name',''),120), '');
      UPDATE public.notifications SET request_id = NEW.id
       WHERE dedupe_key = 'request-mention:'||NEW.id||':'||i AND request_id IS NULL;
    END IF;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW; -- notifications never block a request change
END $$;
REVOKE ALL ON FUNCTION public.request_notify_mentions() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER technology_requests_mentions AFTER UPDATE OF conversation ON public.technology_requests
  FOR EACH ROW EXECUTE FUNCTION public.request_notify_mentions();

CREATE OR REPLACE FUNCTION public.item_comment_notify_mentions()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE who uuid[]; staff uuid[];
BEGIN
  SELECT array_agg(DISTINCT user_id) INTO staff FROM user_roles;
  who := array_remove(public.mentioned_users(NEW.body, coalesce(staff,'{}')), NEW.user_id);
  IF cardinality(who) > 0 THEN
    -- Same key as the champion mention in item_comment_add, so nobody is told twice.
    PERFORM public.notify_users(who, 'discussion-mention:'||NEW.id, 'discussion', NEW.item_id,
      'You were mentioned on '||NEW.item_id, '');
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.item_comment_notify_mentions() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER item_comments_mentions AFTER INSERT ON public.item_comments
  FOR EACH ROW EXECUTE FUNCTION public.item_comment_notify_mentions();

-- 3) Backup reviewer while away
CREATE TABLE public.request_review_cover (
  admin_id uuid PRIMARY KEY,
  backup_id uuid NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (backup_id <> admin_id),
  CHECK (ends_on >= starts_on AND ends_on <= starts_on + 120)
);
ALTER TABLE public.request_review_cover ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_review_cover FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.request_review_cover TO authenticated;
GRANT ALL ON public.request_review_cover TO service_role;
CREATE POLICY "Admins read cover" ON public.request_review_cover FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.review_cover_for(_uid uuid)
 RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT c.backup_id FROM public.request_review_cover c
      WHERE c.admin_id = _uid AND current_date BETWEEN c.starts_on AND c.ends_on
        AND public.is_active_admin(c.backup_id) $$;
REVOKE ALL ON FUNCTION public.review_cover_for(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.review_cover_set(_backup uuid, _starts date, _ends date, _note text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _backup IS NULL THEN
    DELETE FROM public.request_review_cover WHERE admin_id = uid;
    INSERT INTO public.admin_activity(user_id, email, action, target, details)
    VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'requests.review_cover_cleared', uid::text, NULL);
    RETURN;
  END IF;
  IF NOT public.is_active_admin(_backup) OR _backup = uid THEN RAISE EXCEPTION 'backup_must_be_another_admin'; END IF;
  IF _ends < _starts OR _ends > _starts + 120 OR _ends < current_date THEN RAISE EXCEPTION 'invalid_dates'; END IF;
  INSERT INTO public.request_review_cover(admin_id, backup_id, starts_on, ends_on, note)
  VALUES (uid, _backup, _starts, _ends, left(coalesce(_note,''),300))
  ON CONFLICT (admin_id) DO UPDATE SET backup_id=EXCLUDED.backup_id, starts_on=EXCLUDED.starts_on,
    ends_on=EXCLUDED.ends_on, note=EXCLUDED.note, updated_at=now();
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'requests.review_cover_set', _backup::text,
          _starts::text || ' → ' || _ends::text);
  IF current_date BETWEEN _starts AND _ends THEN
    UPDATE public.request_assignments a SET reviewer_id = _backup
     FROM public.technology_requests r
     WHERE a.request_id = r.id AND a.reviewer_id = uid AND r.status IN ('pending','needs_info');
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.review_cover_set(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_cover_set(uuid, date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_assignment_cover()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE b uuid;
BEGIN
  b := public.review_cover_for(NEW.reviewer_id);
  IF b IS NOT NULL THEN NEW.reviewer_id := b; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.request_assignment_cover() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER request_assignments_cover BEFORE INSERT OR UPDATE OF reviewer_id ON public.request_assignments
  FOR EACH ROW EXECUTE FUNCTION public.request_assignment_cover();

-- 4) Monthly report email switch (off)
INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any)
VALUES ('monthly_report_email',false,false,ARRAY['reports_activity'],'{}') ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason)
VALUES ('monthly_report_email',false,'everyone','Monthly summary email to admins; off until the owner approves email and a schedule') ON CONFLICT(key) DO NOTHING;
