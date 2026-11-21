-- Owner decisions (21 Nov 2026):
-- 1) A "Cybersecurity approvers" group: its members count as Cybersecurity approvers (clear
--    technologies for Adopt, change Cybersecurity Approval), the same as an individual grant.
--    Admins manage its members in Settings → Permissions → Groups. It cannot be deleted.
-- 2) Drop two empty tables nothing uses: email_server_settings (deprecated since 0053) and
--    team_webhooks (never used). Both had 0 rows when dropped.

ALTER TABLE public.perm_groups ADD COLUMN IF NOT EXISTS grants_cyber_approval boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS perm_groups_one_cyber_group ON public.perm_groups (grants_cyber_approval) WHERE grants_cyber_approval;
INSERT INTO public.perm_groups(name, description, grants_cyber_approval)
SELECT 'Cybersecurity approvers',
       'Members clear technologies for Adopt and set Cybersecurity Approval.', true
WHERE NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE grants_cyber_approval);

CREATE OR REPLACE FUNCTION public.is_cyber_approver(_uid uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT _uid IS NOT NULL AND public.is_role_holder(_uid) AND (
   EXISTS(SELECT 1 FROM public.technology_cybersecurity_grants WHERE user_id=_uid)
   OR EXISTS(SELECT 1 FROM public.perm_group_members m JOIN public.perm_groups g ON g.id = m.group_id
             WHERE m.user_id = _uid AND g.grants_cyber_approval)) $$;

CREATE OR REPLACE FUNCTION public.technology_security_allowed(_uid uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR public.is_cyber_approver(_uid)) $$;

CREATE OR REPLACE FUNCTION public.perm_group_delete(_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE g record; n int;
BEGIN
  PERFORM public.perm_require_admin();
  SELECT * INTO g FROM public.perm_groups WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF g.auto_created THEN RAISE EXCEPTION 'quadrant_group_protected'; END IF;
  IF g.grants_cyber_approval THEN RAISE EXCEPTION 'cyber_group_protected'; END IF;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE group_id=_id;
  DELETE FROM public.perm_service_grants WHERE subject_type='group' AND subject_id=_id;
  DELETE FROM public.perm_groups WHERE id=_id;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
  VALUES (auth.uid(), 'group_delete', 'group', _id, g.name, jsonb_build_object('members', n));
END $function$;

DROP TABLE IF EXISTS public.email_server_settings;
DROP TABLE IF EXISTS public.team_webhooks;
