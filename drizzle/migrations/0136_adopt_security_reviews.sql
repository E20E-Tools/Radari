-- Owner-approved improvements (21 Nov 2026):
-- 1) Yearly security re-check for Adopt: cybersecurity approvers record "still approved" or "concern"
--    for a technology already in Adopt. A technology is due when its last check (this table, or the
--    clearance that brought it into Adopt) is over a year old, or there is none.
-- 2) cyber_worklist(): one read for the Cybersecurity approvers' work page (pending Adopt requests,
--    clearances expiring within 14 days, Adopt technologies due a re-check, security status not set).

CREATE TABLE public.adopt_security_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id text NOT NULL REFERENCES public.radar_items(id) ON DELETE CASCADE,
  reviewed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL CHECK (outcome IN ('still_approved', 'concern')),
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 10 AND 2000)
);
CREATE INDEX adopt_security_reviews_item_idx ON public.adopt_security_reviews(item_id, reviewed_at DESC);
CREATE INDEX adopt_security_reviews_by_idx ON public.adopt_security_reviews(reviewed_by);
ALTER TABLE public.adopt_security_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.adopt_security_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.adopt_security_reviews TO authenticated;
CREATE POLICY "Role holders read security re-checks" ON public.adopt_security_reviews
  FOR SELECT TO authenticated USING (public.is_role_holder((SELECT auth.uid())));

-- Last security check per Adopt technology: a re-check, or the clearance used to bring it in.
CREATE OR REPLACE FUNCTION public.adopt_security_due(_days integer DEFAULT 365)
 RETURNS TABLE(item_id text, name text, quadrant text, last_checked_at timestamptz, due boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  WITH adopt AS (
    SELECT i.id, i.data->>'name' AS name, i.data->>'quadrant' AS quadrant
    FROM public.radar_items i WHERE i.data->>'ring' = 'adopt'
  ), checks AS (
    SELECT r.item_id, max(r.reviewed_at) AS at FROM public.adopt_security_reviews r GROUP BY r.item_id
    UNION ALL
    SELECT coalesce(c.item_id, q.item_id), max(c.used_at)
    FROM public.adopt_clearances c LEFT JOIN public.technology_requests q ON q.id = c.request_id
    WHERE c.used_at IS NOT NULL AND c.used_by IS NOT NULL GROUP BY 1
  )
  SELECT a.id, a.name, a.quadrant, max(c.at),
         coalesce(max(c.at) < now() - make_interval(days => greatest(coalesce(_days, 365), 30)), true)
  FROM adopt a LEFT JOIN checks c ON c.item_id = a.id
  WHERE public.is_role_holder(auth.uid()) OR (auth.uid() IS NULL AND auth.role() = 'service_role')
  GROUP BY a.id, a.name, a.quadrant
$$;
REVOKE ALL ON FUNCTION public.adopt_security_due(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adopt_security_due(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.adopt_security_review_add(_item text, _outcome text, _note text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid(); nm text; ring text; new_id uuid;
BEGIN
  IF NOT public.is_cyber_approver(uid) THEN RAISE EXCEPTION 'cyber_approver_only' USING ERRCODE = '42501'; END IF;
  SELECT data->>'name', data->>'ring' INTO nm, ring FROM public.radar_items WHERE id = _item;
  IF NOT FOUND THEN RAISE EXCEPTION 'Technology not found'; END IF;
  IF ring IS DISTINCT FROM 'adopt' THEN RAISE EXCEPTION 'not_in_adopt'; END IF;
  IF _outcome NOT IN ('still_approved', 'concern') THEN RAISE EXCEPTION 'Invalid outcome'; END IF;
  IF length(btrim(coalesce(_note, ''))) < 10 THEN RAISE EXCEPTION 'note_too_short'; END IF;
  INSERT INTO public.adopt_security_reviews(item_id, reviewed_by, outcome, note)
  VALUES (_item, uid, _outcome, left(btrim(_note), 2000)) RETURNING id INTO new_id;
  INSERT INTO public.admin_activity(user_id, email, action, details, source)
  VALUES (uid, (SELECT email FROM auth.users WHERE id = uid), 'security.adopt_recheck',
          nm || ': ' || replace(_outcome, '_', ' '), 'database');
  IF _outcome = 'concern' THEN
    PERFORM public.notify_users(public.active_admin_ids(), 'adopt-concern:' || new_id, 'account_security', _item,
      'Security concern on an Adopt technology: ' || left(coalesce(nm, _item), 120), '');
  END IF;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.adopt_security_review_add(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adopt_security_review_add(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cyber_worklist()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF NOT (public.is_cyber_approver(uid) OR public.is_active_admin(uid)) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'pending', coalesce((SELECT jsonb_agg(x ORDER BY x->>'created_at') FROM (
      SELECT jsonb_build_object('id', q.id, 'kind', q.kind, 'item_id', q.item_id,
        'name', q.payload->>'name', 'status', q.status, 'created_at', q.created_at,
        'cleared', EXISTS (SELECT 1 FROM public.adopt_clearances c WHERE c.request_id = q.id
                           AND c.used_at IS NULL AND c.approved_at > now() - interval '90 days')) AS x
      FROM public.technology_requests q
      WHERE q.kind IN ('add', 'move') AND q.payload->>'ring' = 'adopt' AND q.published_at IS NULL
        AND q.status IN ('pending', 'needs_info', 'approved')) s), '[]'::jsonb),
    'expiring', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'item_id', coalesce(c.item_id, q.item_id),
        'request_id', c.request_id, 'name', coalesce(i.data->>'name', q.payload->>'name'),
        'expires_at', c.approved_at + interval '90 days') ORDER BY c.approved_at)
      FROM public.adopt_clearances c
      LEFT JOIN public.technology_requests q ON q.id = c.request_id
      LEFT JOIN public.radar_items i ON i.id = c.item_id
      WHERE c.used_at IS NULL AND c.approved_at BETWEEN now() - interval '90 days' AND now() - interval '76 days'), '[]'::jsonb),
    'due', coalesce((SELECT jsonb_agg(jsonb_build_object('item_id', d.item_id, 'name', d.name,
        'quadrant', d.quadrant, 'last_checked_at', d.last_checked_at) ORDER BY d.last_checked_at NULLS FIRST)
      FROM public.adopt_security_due(365) d WHERE d.due), '[]'::jsonb),
    'unset', coalesce((SELECT jsonb_agg(jsonb_build_object('item_id', i.id, 'name', i.data->>'name',
        'ring', i.data->>'ring') ORDER BY i.data->>'name')
      FROM public.radar_items i
      WHERE coalesce(btrim(i.data->>'securityStatus'), '') = '' AND i.data->>'ring' IN ('adopt', 'trial')), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.cyber_worklist() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cyber_worklist() TO authenticated;
