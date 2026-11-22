-- Owner-approved (22 Nov 2026): when a request asks for Adopt (new technology straight into Adopt,
-- or a move to Adopt), every Cybersecurity approver gets one in-app notification so the clearance
-- is not left waiting until someone opens the work list. The requester is not notified about their
-- own request. In-app only (email stays off); once per request.

CREATE OR REPLACE FUNCTION public.cyber_approver_ids()
 RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT coalesce(array_agg(DISTINCT u), '{}') FROM (
    SELECT user_id AS u FROM public.technology_cybersecurity_grants
    UNION
    SELECT m.user_id FROM public.perm_group_members m
      JOIN public.perm_groups g ON g.id = m.group_id WHERE g.grants_cyber_approval
  ) s WHERE public.is_cyber_approver(u) AND public.is_not_suspended(u)
$$;
REVOKE ALL ON FUNCTION public.cyber_approver_ids() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cyber_approver_ids() TO service_role;

CREATE OR REPLACE FUNCTION public.technology_requests_notify_cyber()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE who uuid[]; k text;
BEGIN
  IF NEW.kind NOT IN ('add', 'move') OR NEW.payload->>'ring' IS DISTINCT FROM 'adopt'
     OR NEW.status NOT IN ('pending', 'needs_info', 'approved') OR NEW.published_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.payload->>'ring' IS NOT DISTINCT FROM 'adopt' THEN RETURN NEW; END IF;
  SELECT array_agg(u) INTO who FROM unnest(public.cyber_approver_ids()) u WHERE u IS DISTINCT FROM NEW.user_id;
  IF who IS NULL OR cardinality(who) = 0 THEN RETURN NEW; END IF;
  k := 'adopt-request:' || NEW.id;
  PERFORM public.notify_users(who, k, 'request_stage', NEW.item_id,
    'Cybersecurity clearance needed for Adopt: ' || left(coalesce(NEW.payload->>'name', ''), 120), '');
  UPDATE public.notifications SET request_id = NEW.id WHERE dedupe_key = k AND request_id IS NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_requests_notify_cyber() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS technology_requests_notify_cyber ON public.technology_requests;
CREATE TRIGGER technology_requests_notify_cyber
  AFTER INSERT OR UPDATE OF payload ON public.technology_requests
  FOR EACH ROW EXECUTE FUNCTION public.technology_requests_notify_cyber();
