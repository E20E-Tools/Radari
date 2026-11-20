-- R18 rehearsal only. Not installed on the shared backend; staged for review.
-- One admin-only aggregation for the members screen instead of loading up to
-- 10,000 admin_activity + 10,000 assistant_logs rows into the page handler.
-- Reads only; no data is changed or deleted.

CREATE OR REPLACE FUNCTION public.member_activity_stats(_user_ids uuid[])
RETURNS TABLE(user_id uuid, sign_ins bigint, edits bigint, questions bigint, last_activity timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  WITH allowed AS (
    SELECT public.is_active_admin(auth.uid()) AS ok
  ), acts AS (
    SELECT a.user_id,
           count(*) FILTER (WHERE a.action = 'sign_in') AS sign_ins,
           count(*) FILTER (WHERE a.action <> 'sign_in' AND a.action NOT LIKE 'role_%') AS edits,
           max(a.created_at) AS last_act
    FROM public.admin_activity a
    WHERE a.user_id = ANY(_user_ids) AND (SELECT ok FROM allowed)
    GROUP BY a.user_id
  ), qs AS (
    SELECT l.user_id, count(*) AS questions, max(l.created_at) AS last_q
    FROM public.assistant_logs l
    WHERE l.user_id = ANY(_user_ids) AND (SELECT ok FROM allowed)
    GROUP BY l.user_id
  )
  SELECT u.id,
         coalesce(acts.sign_ins, 0),
         coalesce(acts.edits, 0),
         coalesce(qs.questions, 0),
         greatest(acts.last_act, qs.last_q)
  FROM unnest(_user_ids) u(id)
  LEFT JOIN acts ON acts.user_id = u.id
  LEFT JOIN qs ON qs.user_id = u.id
  WHERE (SELECT ok FROM allowed)
$$;

-- Admin-only RPC: callable by signed-in users, but the function itself returns
-- rows only when the caller is an active admin.
REVOKE ALL ON FUNCTION public.member_activity_stats(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.member_activity_stats(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.member_activity_stats(uuid[]) TO service_role;
