-- Governance V2 hardening: helper functions callable by signed-in users answer only about the caller
-- (or for admins and the service role), and tallies/vote state only for committee readers.
-- Row level security keeps calling these with auth.uid(), so its behaviour does not change.
CREATE OR REPLACE FUNCTION public.gov_self_or_staff(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT auth.uid() IS NULL OR _u = auth.uid() OR public.is_active_admin(auth.uid())
$$;

CREATE OR REPLACE FUNCTION public.gov_member_of(_u uuid) RETURNS uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT id FROM public.gov_members WHERE user_id = _u AND active AND public.gov_self_or_staff(_u) LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.gov_is_manager(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT _u IS NOT NULL AND public.gov_self_or_staff(_u) AND (public.is_active_admin(_u)
    OR EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND is_manager))
$$;

CREATE OR REPLACE FUNCTION public.gov_can_run(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.gov_self_or_staff(_u) AND (public.gov_is_manager(_u)
    OR EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND role IN ('chair', 'secretary')))
$$;

CREATE OR REPLACE FUNCTION public.gov_can_read(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.gov_self_or_staff(_u) AND public.feature_allowed('governance_committee', _u)
    AND (public.gov_is_manager(_u) OR public.gov_member_of(_u) IS NOT NULL)
$$;

CREATE OR REPLACE FUNCTION public.gov_is_recused(_item uuid, _member uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT (auth.uid() IS NULL OR public.gov_can_read(auth.uid())) AND (
    EXISTS (SELECT 1 FROM public.gov_recusals WHERE item_id = _item AND member_id = _member)
    OR EXISTS (SELECT 1 FROM public.gov_items i JOIN public.gov_members m ON m.id = _member
               WHERE i.id = _item AND i.requested_by IS NOT NULL AND m.user_id = i.requested_by))
$$;

CREATE OR REPLACE FUNCTION public.gov_vote_open(_item uuid) RETURNS text
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT CASE
    WHEN NOT (auth.uid() IS NULL OR public.gov_can_read(auth.uid())) THEN NULL
    WHEN i.status = 'scheduled' AND m.stage = 'in_session' THEN 'meeting'
    WHEN i.status = 'in_circulation' AND c.closed_at IS NULL AND c.closes_at > now() THEN 'circulation'
    ELSE NULL END
  FROM public.gov_items i LEFT JOIN public.gov_meetings m ON m.id = i.meeting_id
  LEFT JOIN public.gov_circulations c ON c.item_id = i.id WHERE i.id = _item
$$;

CREATE OR REPLACE FUNCTION public.gov_tally(_item uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE s public.gov_settings; n int; q int; f int; a int; ab int; passed boolean;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.gov_can_read(auth.uid()) THEN
    RAISE EXCEPTION 'You do not have permission for this committee action.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.gov_settings WHERE id;
  SELECT count(*) INTO n FROM public.gov_members m WHERE public.gov_is_voter(m) AND NOT public.gov_is_recused(_item, m.id);
  q := CASE WHEN n = 0 THEN NULL WHEN s.quorum_mode = 'fixed' AND s.quorum_fixed > 0 THEN least(s.quorum_fixed, n) ELSE floor(n / 2.0)::int + 1 END;
  SELECT count(*) FILTER (WHERE v.vote = 'approve'), count(*) FILTER (WHERE v.vote = 'reject'), count(*) FILTER (WHERE v.vote = 'abstain')
    INTO f, a, ab
    FROM public.gov_votes v JOIN public.gov_members m ON m.id = v.member_id
   WHERE v.item_id = _item AND public.gov_is_voter(m) AND NOT public.gov_is_recused(_item, m.id);
  passed := CASE s.majority_rule
    WHEN 'unanimous' THEN f > 0 AND a = 0
    WHEN 'two_thirds' THEN f > 0 AND f * 3 >= (f + a) * 2
    ELSE f > a END;
  RETURN jsonb_build_object('voters', n, 'quorum', q, 'for', f, 'against', a, 'abstain', ab,
    'quorum_met', q IS NOT NULL AND f + a + ab >= q, 'passed', passed, 'rule', s.majority_rule);
END $$;

REVOKE ALL ON FUNCTION public.gov_self_or_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gov_self_or_staff(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.gov_requirements_template() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gov_requirements_template() TO service_role;
