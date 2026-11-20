CREATE OR REPLACE FUNCTION public.request_reply_authors(_request_id uuid)
RETURNS TABLE(user_id uuid, display_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.can_access_request(auth.uid(), _request_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT u.id,
         COALESCE(NULLIF(u.raw_user_meta_data->>'full_name',''),
                  NULLIF(u.raw_user_meta_data->>'name',''),
                  NULLIF(u.raw_user_meta_data->>'display_name',''),
                  split_part(u.email::text,'@',1))::text
  FROM auth.users u
  WHERE u.id IN (
    SELECT DISTINCT (c->>'userId')::uuid
    FROM public.technology_requests t, jsonb_array_elements(t.conversation) c
    WHERE t.id = _request_id AND c->>'author' = 'admin'
      AND c->>'userId' ~* '^[0-9a-f-]{36}$'
  );
END $$;
REVOKE ALL ON FUNCTION public.request_reply_authors(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_reply_authors(uuid) TO authenticated;