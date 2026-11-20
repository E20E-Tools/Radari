-- R21 rehearsal only. Not installed on the shared backend; staged for review.
-- Questions & discussion on each technology: one comment table, all writes
-- through SECURITY DEFINER functions, 10 posts/hour per account, authors edit
-- for 15 minutes, active admins hide/unhide with an audited reason.

CREATE TABLE public.item_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id text NOT NULL REFERENCES public.radar_items(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  body text NOT NULL,
  parent_id uuid REFERENCES public.item_comments(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  hidden_by uuid,
  hidden_reason text,
  CONSTRAINT item_comments_body_len CHECK (char_length(body) BETWEEN 1 AND 2000)
);

-- Reads only for signed-in users; every write goes through the definer functions.
GRANT SELECT ON public.item_comments TO authenticated;
GRANT ALL ON public.item_comments TO service_role;

ALTER TABLE public.item_comments ENABLE ROW LEVEL SECURITY;

-- Signed-in users read visible comments; authors keep reading their own hidden
-- ones (write-own policies do not grant read-own); active admins read all.
CREATE POLICY item_comments_read ON public.item_comments
  FOR SELECT TO authenticated
  USING (
    hidden_by IS NULL
    OR user_id = auth.uid()
    OR public.is_active_admin(auth.uid())
  );

-- notify_users lives in r21-r22-notify.sql (one ordered definition for both releases).

-- Post a question or a one-level reply. Rate-limited to 10 per hour per account.
CREATE FUNCTION public.item_comment_add(_item_id text, _body text, _parent_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _body text := btrim(coalesce(_body, ''));
  _parent public.item_comments;
  _id uuid;
  _rate jsonb;
  _champion text;
  _champion_id uuid;
  _followers uuid[];
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF char_length(_body) < 1 OR char_length(_body) > 2000 THEN
    RAISE EXCEPTION 'comment must be 1-2000 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item_id) THEN
    RAISE EXCEPTION 'unknown technology' USING ERRCODE = '22023';
  END IF;
  IF _parent_id IS NOT NULL THEN
    SELECT * INTO _parent FROM public.item_comments WHERE id = _parent_id;
    IF NOT FOUND OR _parent.item_id <> _item_id OR _parent.parent_id IS NOT NULL OR _parent.hidden_by IS NOT NULL THEN
      RAISE EXCEPTION 'invalid reply target' USING ERRCODE = '22023';
    END IF;
  END IF;
  _rate := public.api_rate_hit_window(encode(sha256(convert_to(_uid::text, 'UTF8')), 'hex'), 'item_comment', 10, 3600);
  IF NOT coalesce((_rate->>'allowed')::boolean, false) THEN
    RAISE EXCEPTION 'rate limit reached: 10 comments per hour' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.item_comments(item_id, user_id, body, parent_id)
  VALUES (_item_id, _uid, _body, _parent_id) RETURNING id INTO _id;
  PERFORM public.audit_record(_uid, 'item_comment.add', _item_id, 'success', _id::text);
  -- Followers hear about new top-level questions (never about their own).
  IF _parent_id IS NULL THEN
    SELECT array_agg(f.user_id) INTO _followers
    FROM public.user_follows f
    WHERE _item_id = ANY(f.item_ids) AND f.user_id <> _uid;
    IF _followers IS NOT NULL THEN
      PERFORM public.notify_users(_followers, 'discussion:'||_id::text, 'discussion', _item_id,
        'New question on '||_item_id, '');
    END IF;
  END IF;
  -- Mentioning the tech champion (@name) notifies them when the name resolves
  -- to an account by email local part.
  SELECT data->>'techChampion' INTO _champion FROM public.radar_items WHERE id = _item_id;
  -- Literal substring match: no LIKE pattern, so % and _ in a name match only themselves.
  IF nullif(btrim(_champion), '') IS NOT NULL AND strpos(lower(_body), '@'||lower(btrim(_champion))) > 0 THEN
    SELECT id INTO _champion_id FROM auth.users
    WHERE lower(split_part(email, '@', 1)) = lower(btrim(_champion)) AND id <> _uid
    LIMIT 1;
    IF _champion_id IS NOT NULL THEN
      PERFORM public.notify_users(array[_champion_id], 'discussion-mention:'||_id::text, 'discussion', _item_id,
        'You were mentioned on '||_item_id, '');
    END IF;
  END IF;
  RETURN _id;
END $$;

-- Authors edit their own comment within 15 minutes, while it is visible.
CREATE FUNCTION public.item_comment_edit(_id uuid, _body text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _body text := btrim(coalesce(_body, ''));
  _c public.item_comments;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF char_length(_body) < 1 OR char_length(_body) > 2000 THEN
    RAISE EXCEPTION 'comment must be 1-2000 characters' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _c FROM public.item_comments WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown comment' USING ERRCODE = '22023'; END IF;
  IF _c.user_id <> _uid THEN RAISE EXCEPTION 'only the author can edit' USING ERRCODE = '42501'; END IF;
  IF _c.hidden_by IS NOT NULL THEN RAISE EXCEPTION 'hidden comments cannot be edited' USING ERRCODE = '42501'; END IF;
  IF _c.created_at < now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'edit window closed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.item_comments SET body = _body, edited_at = now() WHERE id = _id;
END $$;

-- Active admins hide with a reason or unhide; both are audited.
CREATE FUNCTION public.item_comment_hide(_id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _reason text := btrim(coalesce(_reason, ''));
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  IF char_length(_reason) < 3 OR char_length(_reason) > 200 THEN
    RAISE EXCEPTION 'reason must be 3-200 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE public.item_comments SET hidden_by = _uid, hidden_reason = _reason
  WHERE id = _id AND hidden_by IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown or already hidden comment' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_record(_uid, 'item_comment.hide', _id::text, 'success', _reason);
END $$;

CREATE FUNCTION public.item_comment_unhide(_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.item_comments SET hidden_by = NULL, hidden_reason = NULL
  WHERE id = _id AND hidden_by IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown or visible comment' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_record(_uid, 'item_comment.unhide', _id::text, 'success', NULL);
END $$;

-- Display names for comment authors (email local part, never full emails).
CREATE FUNCTION public.comment_authors(_ids uuid[])
RETURNS TABLE(user_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT u.id, split_part(u.email, '@', 1)
  FROM auth.users u
  WHERE u.id = ANY(_ids) AND auth.uid() IS NOT NULL
    -- Only authors of comments the caller may read (same rule as item_comments_read).
    AND EXISTS (
      SELECT 1 FROM public.item_comments c
      WHERE c.user_id = u.id
        AND (c.hidden_by IS NULL OR c.user_id = auth.uid() OR public.is_active_admin(auth.uid()))
    )
$$;

REVOKE ALL ON FUNCTION public.comment_authors(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.comment_authors(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.comment_authors(uuid[]) TO service_role;

REVOKE ALL ON FUNCTION public.item_comment_add(text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.item_comment_add(text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.item_comment_add(text, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.item_comment_edit(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.item_comment_edit(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.item_comment_edit(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.item_comment_hide(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.item_comment_hide(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.item_comment_hide(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.item_comment_unhide(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.item_comment_unhide(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.item_comment_unhide(uuid) TO service_role;

-- Feature switch registration: default on, shown to signed-in users.
-- Rebuild from the LIVE view definition so keys added after this file was
-- written are kept; append 'discussion' only when it is missing.
DO $do$
DECLARE _def text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.feature_registry_defaults WHERE key = 'discussion') THEN
    _def := rtrim(btrim(pg_get_viewdef('public.feature_registry_defaults'::regclass, true)), ';');
    EXECUTE 'CREATE OR REPLACE VIEW public.feature_registry_defaults AS '
      || 'SELECT * FROM (' || _def || ') base '
      || 'UNION ALL SELECT ''discussion''::text, false, true, ''{}''::text[], ''{}''::text[]';
  END IF;
END $do$;

INSERT INTO public.feature_registry SELECT * FROM public.feature_registry_defaults ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key, enabled, audience, reason)
VALUES ('discussion', true, 'signed_in', 'R21 discussion launch default')
ON CONFLICT(key) DO NOTHING;
