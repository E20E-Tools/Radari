-- STAGED: owner review, a disposable-DB rehearsal and separate application approval required (rule root-57).
-- Users & permissions: database enforcement of explicit "No access" for the committee services.
--   committee.view   -> no committee reads (RLS via gov_can_read) and no committee RPC (gov_require).
--   committee.manage -> manager, chair and secretary rights drop to member rights
--                       (gov_is_manager, gov_can_run, and the chair checks in fast track / minutes approval).
-- Additive: with no explicit "none" grant nothing changes; admins are never denied (perm_service_denied).
-- Each body is the latest definition (0124_governance_v2 / 0125_gov_hardening) plus only the marked checks.
-- CREATE OR REPLACE keeps existing EXECUTE grants. Server functions already check committee.manage
-- (govMutate, committee access), so this closes the direct-RPC/RLS path.

CREATE OR REPLACE FUNCTION public.gov_can_read(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.gov_self_or_staff(_u) AND public.feature_allowed('governance_committee', _u)
    AND NOT public.perm_service_denied(_u, 'committee.view')
    AND (public.gov_is_manager(_u) OR public.gov_member_of(_u) IS NOT NULL)
$$;

CREATE OR REPLACE FUNCTION public.gov_is_manager(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT _u IS NOT NULL AND public.gov_self_or_staff(_u) AND (public.is_active_admin(_u)
    OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND is_manager)
      AND NOT public.perm_service_denied(_u, 'committee.manage')))
$$;

CREATE OR REPLACE FUNCTION public.gov_can_run(_u uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.gov_self_or_staff(_u) AND (public.gov_is_manager(_u)
    OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = _u AND active AND role IN ('chair', 'secretary'))
      AND NOT public.perm_service_denied(_u, 'committee.manage')))
$$;

CREATE OR REPLACE FUNCTION public.gov_require(_level text) RETURNS uuid
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL OR NOT public.feature_allowed('governance_committee', u) THEN
    RAISE EXCEPTION 'The governance committee is not available.' USING ERRCODE = '42501';
  END IF;
  IF public.perm_service_denied(u, 'committee.view') THEN
    RAISE EXCEPTION 'You do not have permission for this committee action.' USING ERRCODE = '42501';
  END IF;
  IF (_level = 'manager' AND NOT public.gov_is_manager(u))
     OR (_level = 'run' AND NOT public.gov_can_run(u))
     OR (_level = 'read' AND NOT public.gov_can_read(u))
     OR (_level = 'admin' AND NOT public.is_active_admin(u)) THEN
    RAISE EXCEPTION 'You do not have permission for this committee action.' USING ERRCODE = '42501';
  END IF;
  RETURN u;
END $$;

CREATE OR REPLACE FUNCTION public.gov_fast_track(_item uuid, _p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := public.gov_require('read'); cur public.gov_items;
BEGIN
  IF NOT (public.is_active_admin(u) OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = u AND active AND role = 'chair')
          AND NOT public.perm_service_denied(u, 'committee.manage'))) THEN
    RAISE EXCEPTION 'Only the chair or an admin can use the fast track.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO cur FROM public.gov_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND OR cur.status NOT IN ('submitted', 'in_review') THEN RAISE EXCEPTION 'Only open items can be fast-tracked.'; END IF;
  IF NOT cur.fast_track OR cur.risk <> 'low' THEN RAISE EXCEPTION 'Only low-risk items marked for the fast track qualify.'; END IF;
  IF coalesce(_p->>'outcome', '') NOT IN ('approved', 'rejected', 'changes_requested') THEN RAISE EXCEPTION 'Choose approve, reject or request changes.'; END IF;
  RETURN public.gov_record_decision(_item, 'fast_track', _p, '{}'::jsonb, u);
END $$;

CREATE OR REPLACE FUNCTION public.gov_minutes_approve(_meeting uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE u uuid := auth.uid();
BEGIN
  PERFORM public.gov_require('read');
  IF NOT (public.gov_is_manager(u) OR (EXISTS (SELECT 1 FROM public.gov_members WHERE user_id = u AND active AND role = 'chair')
          AND NOT public.perm_service_denied(u, 'committee.manage'))) THEN
    RAISE EXCEPTION 'Only the chair or a manager can approve minutes.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.gov_minutes SET status = 'approved', approved_by = u, approved_at = now()
  WHERE meeting_id = _meeting AND status = 'draft' AND length(btrim(body)) > 0
    AND EXISTS (SELECT 1 FROM public.gov_meetings WHERE id = _meeting AND stage = 'minutes');
  IF NOT FOUND THEN RAISE EXCEPTION 'Write the minutes and finish the session before approving.'; END IF;
  PERFORM public.audit_record(u, 'gov.minutes_approved', 'gov_meetings:' || _meeting, 'success', '');
END $$;
