-- Staged (awaiting owner approval; apply only after its rehearsal passes on CI):
-- a reply on a request comment now also tells the person who started the thread, with an in-app
-- notice that links to the request. Until now only people picked with @mention were told.
-- Not sent when the thread starter wrote the reply, is already mentioned in it, or can no longer
-- read the request (requester, active admins, editors). Same function signature, grants and
-- table; no policy change. Rehearsal: src/lib/request-comments.db.test.ts (reply notice case).
CREATE OR REPLACE FUNCTION public.request_comment_add(
  _request uuid, _parent uuid, _body text, _mentions uuid[] DEFAULT '{}'
) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  uid uuid := auth.uid();
  new_id uuid;
  body text := btrim(coalesce(_body, ''));
  allowed uuid[];
  key text;
  starter uuid;
BEGIN
  IF NOT public.request_comment_access(_request) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF length(body) < 1 OR length(body) > 4000 THEN
    RAISE EXCEPTION 'Comments are 1 to 4000 characters.' USING ERRCODE = '22023';
  END IF;
  IF _parent IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.request_comments c
     WHERE c.id = _parent AND c.request_id = _request AND c.parent_id IS NULL) THEN
    RAISE EXCEPTION 'Replies go to a comment on the same request.' USING ERRCODE = '22023';
  END IF;
  -- Only people who could be mentioned on this request, never the author, at most 10.
  SELECT coalesce(array_agg(DISTINCT m), '{}') INTO allowed
    FROM unnest(coalesce(_mentions, '{}')) m
   WHERE m <> uid
     AND m IN (SELECT p.user_id FROM public.request_comment_people(_request) p);
  allowed := allowed[1:10];
  INSERT INTO public.request_comments(request_id, parent_id, author_id, body, mentions)
  VALUES (_request, _parent, uid, body, allowed)
  RETURNING id INTO new_id;
  IF cardinality(allowed) > 0 THEN
    key := 'request-comment:' || new_id;
    PERFORM public.notify_users(allowed, key, 'request_stage', NULL,
      'You were mentioned in a comment on a request.', '');
    UPDATE public.notifications SET request_id = _request WHERE dedupe_key = key;
  END IF;
  -- A reply tells the thread starter, unless they wrote it, were just mentioned, or lost access.
  IF _parent IS NOT NULL THEN
    SELECT c.author_id INTO starter FROM public.request_comments c WHERE c.id = _parent;
    IF starter IS NOT NULL AND starter <> uid AND NOT (starter = ANY(allowed))
       AND public.feature_allowed('requests', starter)
       AND public.feature_allowed('request_comments', starter)
       AND (starter IN (SELECT p.user_id FROM public.request_comment_people(_request) p)
            OR public.can_edit_items(starter)) THEN
      key := 'request-comment-reply:' || new_id;
      PERFORM public.notify_users(ARRAY[starter], key, 'request_stage', NULL,
        'Someone replied to your comment on a request.', '');
      UPDATE public.notifications SET request_id = _request WHERE dedupe_key = key;
    END IF;
  END IF;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.request_comment_add(uuid, uuid, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_comment_add(uuid, uuid, text, uuid[]) TO authenticated;
