-- Improvement batch 2, item 5: history dates may be month-only ("2026-10"). Parse YYYY-MM as the
-- first day of that month (same rule as src/lib/item-status.ts), keep full ISO dates as they are,
-- and ignore unparseable values instead of raising. evaluation_reminder_plan is the only database
-- function that casts data->'history' dates; the other history readers only append entries.
CREATE OR REPLACE FUNCTION public.history_date(_v text) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE t text := btrim(coalesce(_v, ''));
BEGIN
  IF t ~ '^\d{4}-\d{2}$' THEN
    RETURN make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, 1);
  ELSIF t ~ '^\d{4}-\d{2}-\d{2}' THEN
    RETURN make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, substr(t, 9, 2)::int);
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.history_date(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.history_date(text) TO service_role;

-- Internal planner is private. It does not enqueue, record a run, or send.
CREATE OR REPLACE FUNCTION public.evaluation_reminder_plan(_today date,_days integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH stale AS (
 SELECT i.id, coalesce(p.data->>'name',i.id) AS name,i.data->>'quadrant' AS quadrant,
 coalesce(s.owner_user_id,a.owner_id) AS owner,
 CASE WHEN coalesce(s.next_review,nullif(i.data->>'nextReviewDate','')::date)<_today THEN 'overdue' ELSE 'inactive' END AS reason
 FROM public.radar_items i JOIN public.radar_items_public p ON p.id=i.id
 LEFT JOIN public.technology_stewardship s ON s.item_id=i.id
 LEFT JOIN public.technology_access_state a ON a.item_id=i.id
 WHERE coalesce(s.next_review,nullif(i.data->>'nextReviewDate','')::date)<_today OR
 (SELECT max(d) FROM (
 SELECT s.last_reviewed AS d UNION ALL SELECT a.created_on UNION ALL
 SELECT max(e.created_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_change_events e WHERE e.item_id=i.id UNION ALL
 SELECT max(public.history_date(h->>'date')) FROM jsonb_array_elements(coalesce(i.data->'history','[]')) h
 ) dates) <= _today-_days
 ), assigned AS (
 SELECT s.*,u.id AS recipient FROM stale s JOIN auth.users u ON (u.banned_until IS NULL OR u.banned_until<=now())
 AND (
 (s.owner IS NOT NULL AND u.id=s.owner) OR
 (s.owner IS NULL AND EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role='editor') AND public.perm_can_quadrant(u.id,s.quadrant,true)) OR
 (s.owner IS NULL AND public.is_active_admin(u.id) AND NOT EXISTS(
 SELECT 1 FROM public.user_roles r JOIN auth.users e ON e.id=r.user_id WHERE r.role='editor' AND (e.banned_until IS NULL OR e.banned_until<=now()) AND public.perm_can_quadrant(e.id,s.quadrant,true)))
 ) LEFT JOIN public.notification_preferences pref ON pref.user_id=u.id
 WHERE NOT coalesce(pref.unsubscribed_all,false)
 AND public.feature_allowed('reviews',u.id) AND public.feature_allowed('follows',u.id)
 ), grouped AS (
 SELECT recipient,jsonb_agg(jsonb_build_object('id',id,'name',name,'reason',reason) ORDER BY id) AS items FROM assigned GROUP BY recipient
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('userId',g.recipient,'label',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email,g.recipient::text),'items',g.items) ORDER BY g.recipient),'[]'::jsonb)
 FROM grouped g JOIN auth.users u ON u.id=g.recipient
$$;
REVOKE ALL ON FUNCTION public.evaluation_reminder_plan(date,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evaluation_reminder_plan(date,integer) TO service_role;
