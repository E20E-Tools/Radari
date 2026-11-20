-- R11: role checks answer only about the caller (or for active admins / internal / service use).
-- Additive: same signatures, grants and return types; only a guard is prepended.

CREATE OR REPLACE FUNCTION public.r11_may_inspect(_target uuid)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
BEGIN
  -- Service role, cron and direct database sessions are not end-user probes.
  IF c IS NULL OR coalesce(c->>'role', '') NOT IN ('authenticated', 'anon') THEN RETURN true; END IF;
  -- Triggers run fixed internal logic (e.g. notifying reviewers), never caller-chosen ids.
  IF pg_trigger_depth() > 0 THEN RETURN true; END IF;
  IF auth.uid() IS NOT NULL AND _target IS NOT DISTINCT FROM auth.uid() THEN RETURN true; END IF;
  RETURN auth.uid() IS NOT NULL AND public.is_active_admin(auth.uid());
END $function$;
REVOKE ALL ON FUNCTION public.r11_may_inspect(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.r11_may_inspect(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
     and public.is_not_suspended(_user_id)
     and public.session_policy_ok(_user_id, _role)
$function$;

CREATE OR REPLACE FUNCTION public.is_active_admin(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select (_user_id is not distinct from auth.uid() or public.r11_may_inspect(_user_id))
    and exists (
    select 1 from public.user_roles r join auth.users u on u.id = r.user_id
    where r.user_id = _user_id and r.role = 'admin'
      and (u.banned_until is null or u.banned_until <= now())
  ) and public.session_policy_ok(_user_id, 'admin')
$function$;

CREATE OR REPLACE FUNCTION public.is_role_holder(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles r where r.user_id = _user_id and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_items(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role::text in ('admin','editor')
                 and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.r11_may_inspect(_uid) AND (
         public.has_role(_uid, 'admin')
      OR NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid AND quadrant = _quadrant));
$function$;

CREATE OR REPLACE FUNCTION public.is_not_suspended(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and not exists (select 1 from auth.users u where u.id = _user_id and u.banned_until is not null and u.banned_until > now())
$function$;

CREATE OR REPLACE FUNCTION public.can_access_request(_uid uuid, _id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT _uid IS NOT NULL AND public.r11_may_inspect(_uid)
    AND (public.can_edit_items(_uid) OR EXISTS (SELECT 1 FROM public.technology_requests WHERE id=_id AND user_id=_uid))
$function$;

CREATE OR REPLACE FUNCTION public.feature_allowed(_key text, _uid uuid DEFAULT auth.uid(), _seen text[] DEFAULT '{}'::text[])
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.feature_registry; f public.feature_flags; role_name text; parent text; any_ok boolean:=false;
BEGIN
 SELECT * INTO r FROM public.feature_registry WHERE key=_key; IF NOT FOUND OR _key=ANY(_seen) THEN RETURN false; END IF;
 IF r.core THEN RETURN true; END IF;
 SELECT * INTO f FROM public.feature_flags WHERE key=_key;
 IF NOT coalesce(f.enabled,r.default_on) THEN RETURN false; END IF;
 -- R11: audience answers for another account would reveal that account's role.
 IF _uid IS NOT NULL AND coalesce(f.audience,'everyone') <> 'everyone' AND NOT public.r11_may_inspect(_uid) THEN RETURN false; END IF;
 SELECT role::text INTO role_name FROM public.user_roles WHERE user_id=_uid;
 IF coalesce(f.audience,'everyone')='signed_in' AND role_name IS NULL THEN RETURN false; END IF;
 IF f.audience='staff' AND coalesce(role_name,'') NOT IN ('editor','admin') THEN RETURN false; END IF;
 IF f.audience='admins' AND (role_name IS DISTINCT FROM 'admin' OR NOT public.is_active_admin(_uid)) THEN RETURN false; END IF;
 FOREACH parent IN ARRAY r.depends_on LOOP IF NOT public.feature_allowed(parent,_uid,_seen||_key) THEN RETURN false; END IF; END LOOP;
 IF cardinality(r.depends_on_any)>0 THEN FOREACH parent IN ARRAY r.depends_on_any LOOP any_ok:=any_ok OR public.feature_allowed(parent,_uid,_seen||_key); END LOOP; IF NOT any_ok THEN RETURN false; END IF; END IF;
 RETURN true;
END $function$;

-- Team owners: visible to admins only; team names and usage stay readable by signed-in users.
DO $r11$ BEGIN
IF to_regclass('public.teams') IS NOT NULL THEN
  REVOKE SELECT ON public.teams FROM authenticated;
  GRANT SELECT (id, name, created_at) ON public.teams TO authenticated;
  CREATE OR REPLACE FUNCTION public.team_owners_admin()
   RETURNS TABLE(team_id uuid, owner_user_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER
   SET search_path TO 'public', 'pg_temp'
  AS $function$
  BEGIN
    IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
    RETURN QUERY SELECT t.id, t.owner_user_id FROM public.teams t;
  END $function$;
  REVOKE ALL ON FUNCTION public.team_owners_admin() FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.team_owners_admin() TO authenticated, service_role;
END IF;
END $r11$;
