-- R11 undo: restores the pre-R11 live function bodies (captured 2026-10-31). No data changes.

CREATE OR REPLACE FUNCTION public.can_access_request(_uid uuid, _id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT _uid IS NOT NULL AND (public.can_edit_items(_uid) OR EXISTS (SELECT 1 FROM public.technology_requests WHERE id=_id AND user_id=_uid))
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_items(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role::text in ('admin','editor')
                 and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.has_role(_uid, 'admin')
      OR NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id = _uid AND quadrant = _quadrant);
$function$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
     and public.is_not_suspended(_user_id)
     and public.session_policy_ok(_user_id, _role)
$function$;

CREATE OR REPLACE FUNCTION public.is_active_admin(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.user_roles r join auth.users u on u.id = r.user_id
    where r.user_id = _user_id and r.role = 'admin'
      and (u.banned_until is null or u.banned_until <= now())
  ) and public.session_policy_ok(_user_id, 'admin')
$function$;

CREATE OR REPLACE FUNCTION public.is_not_suspended(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select not exists (select 1 from auth.users u where u.id = _user_id and u.banned_until is not null and u.banned_until > now())
$function$;

CREATE OR REPLACE FUNCTION public.is_role_holder(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from public.user_roles r where r.user_id = _user_id and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$function$;

CREATE OR REPLACE FUNCTION public.feature_allowed(_key text,_uid uuid DEFAULT auth.uid(),_seen text[] DEFAULT '{}') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.feature_registry; f public.feature_flags; role_name text; parent text; any_ok boolean:=false;
BEGIN
 SELECT * INTO r FROM public.feature_registry WHERE key=_key; IF NOT FOUND OR _key=ANY(_seen) THEN RETURN false; END IF;
 IF r.core THEN RETURN true; END IF;
 SELECT * INTO f FROM public.feature_flags WHERE key=_key;
 IF NOT coalesce(f.enabled,r.default_on) THEN RETURN false; END IF;
 SELECT role::text INTO role_name FROM public.user_roles WHERE user_id=_uid;
 IF coalesce(f.audience,'everyone')='signed_in' AND role_name IS NULL THEN RETURN false; END IF;
 IF f.audience='staff' AND coalesce(role_name,'') NOT IN ('editor','admin') THEN RETURN false; END IF;
 IF f.audience='admins' AND (role_name IS DISTINCT FROM 'admin' OR NOT public.is_active_admin(_uid)) THEN RETURN false; END IF;
 FOREACH parent IN ARRAY r.depends_on LOOP IF NOT public.feature_allowed(parent,_uid,_seen||_key) THEN RETURN false; END IF; END LOOP;
 IF cardinality(r.depends_on_any)>0 THEN FOREACH parent IN ARRAY r.depends_on_any LOOP any_ok:=any_ok OR public.feature_allowed(parent,_uid,_seen||_key); END LOOP; IF NOT any_ok THEN RETURN false; END IF; END IF;
 RETURN true;
END $$;

DO $u$ BEGIN IF to_regclass('public.teams') IS NOT NULL THEN GRANT SELECT ON public.teams TO authenticated; END IF; END $u$;
DROP FUNCTION IF EXISTS public.team_owners_admin();
DROP FUNCTION IF EXISTS public.r11_may_inspect(uuid);
