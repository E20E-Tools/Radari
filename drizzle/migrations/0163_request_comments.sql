-- Staged (owner approved the feature 2026-11-28; apply only after its rehearsal passes on CI):
-- threaded comments on technology requests. Top-level comments start a thread, replies go one
-- level deep; a thread can be resolved and reopened; people can be mentioned and get an in-app
-- notice that links to the request. Reads follow the request's own access (requester, admins,
-- editors) plus the requests feature switch; every write goes through the functions below.
-- Rehearsal: src/lib/request-comments.db.test.ts.

INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any) VALUES
 ('request_comments',false,false,ARRAY['requests'],'{}')
ON CONFLICT(key) DO NOTHING;
-- On for signed-in people when applied (owner approved 2026-11-28); admins can switch it off.
INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('request_comments',true,'signed_in','Threaded request comments (owner approved 2026-11-28)')
ON CONFLICT(key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.request_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.technology_requests(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.request_comments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  mentions uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(mentions) <= 10),
  resolved_at timestamptz,
  resolved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS request_comments_request_idx ON public.request_comments(request_id, created_at);
ALTER TABLE public.request_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_comments FROM anon, authenticated;
GRANT SELECT ON public.request_comments TO authenticated;

-- Whether the signed-in person may read (and so comment on) this request.
CREATE OR REPLACE FUNCTION public.request_comment_access(_request uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT auth.uid() IS NOT NULL
     AND public.feature_allowed('requests', auth.uid())
     AND public.feature_allowed('request_comments', auth.uid())
     AND EXISTS (
       SELECT 1 FROM public.technology_requests r
        WHERE r.id = _request
          AND (r.user_id = auth.uid()
               OR public.has_role(auth.uid(), 'admin'::public.app_role)
               OR public.can_edit_items(auth.uid())))
$$;
REVOKE ALL ON FUNCTION public.request_comment_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_comment_access(uuid) TO authenticated;

DROP POLICY IF EXISTS "Read comments on readable requests" ON public.request_comments;
CREATE POLICY "Read comments on readable requests" ON public.request_comments
  FOR SELECT TO authenticated USING (public.request_comment_access(request_id));

-- People who can be mentioned on a request: its requester and active admins (labels are the
-- part of the email before @, as for item comments).
CREATE OR REPLACE FUNCTION public.request_comment_people(_request uuid)
    RETURNS TABLE(user_id uuid, display_name text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT public.request_comment_access(_request) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT u.id, split_part(u.email, '@', 1)
      FROM auth.users u
     WHERE u.id IN (SELECT r.user_id FROM public.technology_requests r WHERE r.id = _request)
        OR u.id IN (SELECT a FROM unnest(public.active_admin_ids()) a)
     ORDER BY 2
     LIMIT 50;
END $$;
REVOKE ALL ON FUNCTION public.request_comment_people(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_comment_people(uuid) TO authenticated;

-- Adds a comment (or a reply to a top-level comment) and notifies mentioned people who can read
-- the request. Returns the new comment id.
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
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.request_comment_add(uuid, uuid, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_comment_add(uuid, uuid, text, uuid[]) TO authenticated;

-- Resolves or reopens a thread (top-level comment): its author or an admin.
CREATE OR REPLACE FUNCTION public.request_comment_resolve(_comment uuid, _resolved boolean)
    RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE c public.request_comments;
BEGIN
  SELECT * INTO c FROM public.request_comments WHERE id = _comment;
  IF NOT FOUND OR c.parent_id IS NOT NULL OR NOT public.request_comment_access(c.request_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF c.author_id <> auth.uid() AND NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only the author or an admin can resolve a thread.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.request_comments
     SET resolved_at = CASE WHEN _resolved THEN now() END,
         resolved_by = CASE WHEN _resolved THEN auth.uid() END
   WHERE id = _comment;
END $$;
REVOKE ALL ON FUNCTION public.request_comment_resolve(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_comment_resolve(uuid, boolean) TO authenticated;
