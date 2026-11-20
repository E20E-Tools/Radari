-- Technology permissions policy (tested as supabase/tests/technology-policy-rehearsal.sql).
-- No historical rows, owners, licenses or dates are backfilled.
CREATE TABLE public.technology_access_state (
 item_id text PRIMARY KEY,
 creator_id uuid,
 owner_id uuid,
 created_on date,
 assigned_by uuid,
 assigned_at timestamptz
);
GRANT SELECT ON public.technology_access_state TO authenticated;
GRANT ALL ON public.technology_access_state TO service_role;
ALTER TABLE public.technology_access_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own access metadata or admin" ON public.technology_access_state FOR SELECT TO authenticated
 USING (owner_id=auth.uid() OR public.is_active_admin(auth.uid()));

CREATE TABLE public.technology_cybersecurity_grants (
 user_id uuid PRIMARY KEY, granted_by uuid NOT NULL, granted_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.technology_cybersecurity_grants TO authenticated;
GRANT ALL ON public.technology_cybersecurity_grants TO service_role;
ALTER TABLE public.technology_cybersecurity_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own cybersecurity grant or admin" ON public.technology_cybersecurity_grants FOR SELECT TO authenticated
 USING (user_id=auth.uid() OR public.is_active_admin(auth.uid()));

CREATE FUNCTION public.technology_explicit_quadrant(_uid uuid, _quadrant text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR
 (public.has_role(_uid,'editor') AND EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid AND quadrant=_quadrant)))
$$;
REVOKE ALL ON FUNCTION public.technology_explicit_quadrant(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technology_explicit_quadrant(uuid,text) TO service_role;

CREATE FUNCTION public.technology_security_allowed(_uid uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR
 EXISTS(SELECT 1 FROM public.technology_cybersecurity_grants WHERE user_id=_uid))
$$;
REVOKE ALL ON FUNCTION public.technology_security_allowed(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technology_security_allowed(uuid) TO service_role;

CREATE FUNCTION public.technology_metadata_allowed(_uid uuid,_id text,_quadrant text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.is_role_holder(_uid) AND (public.technology_explicit_quadrant(_uid,_quadrant) OR
 EXISTS(SELECT 1 FROM public.technology_access_state WHERE item_id=_id AND owner_id=_uid))
$$;
REVOKE ALL ON FUNCTION public.technology_metadata_allowed(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technology_metadata_allowed(uuid,text,text) TO service_role;

CREATE FUNCTION public.technology_review_baseline(_item text) RETURNS date
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT last_reviewed FROM public.technology_stewardship WHERE item_id=_item),
 (SELECT created_on FROM public.technology_access_state WHERE item_id=_item))
$$;
REVOKE ALL ON FUNCTION public.technology_review_baseline(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technology_review_baseline(text) TO service_role;

CREATE FUNCTION public.technology_validate_review(_item text,_date date,_completed date DEFAULT NULL) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE base date:=coalesce(_completed,public.technology_review_baseline(_item));
BEGIN
 IF _date IS NULL THEN RETURN; END IF;
 IF base > current_date THEN RAISE EXCEPTION 'invalid_review_baseline'; END IF;
 IF base IS NULL THEN RAISE EXCEPTION 'review_baseline_missing' USING ERRCODE='23514'; END IF;
 IF _date > (base+interval '6 months')::date THEN RAISE EXCEPTION 'review_exceeds_six_months' USING ERRCODE='23514'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.technology_validate_review(text,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technology_validate_review(text,date,date) TO service_role;

CREATE FUNCTION public.technology_cybersecurity_set(_user uuid,_grant boolean) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 IF _user IS NULL OR _grant IS NULL OR NOT public.is_role_holder(_user) THEN RAISE EXCEPTION 'invalid_user'; END IF;
 IF _grant THEN INSERT INTO public.technology_cybersecurity_grants(user_id,granted_by) VALUES(_user,auth.uid()) ON CONFLICT(user_id) DO NOTHING;
 ELSE DELETE FROM public.technology_cybersecurity_grants WHERE user_id=_user; END IF;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'technology.cybersecurity_grant',_user::text,_grant::text);
END $$;
REVOKE ALL ON FUNCTION public.technology_cybersecurity_set(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.technology_cybersecurity_set(uuid,boolean) TO authenticated;

CREATE FUNCTION public.technology_owner_set(_item text,_owner uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _owner IS NOT NULL AND NOT public.is_role_holder(_owner) THEN RAISE EXCEPTION 'invalid_user'; END IF;
 INSERT INTO public.technology_access_state(item_id,owner_id,assigned_by,assigned_at) VALUES(_item,_owner,auth.uid(),now())
 ON CONFLICT(item_id) DO UPDATE SET owner_id=excluded.owner_id,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at;
 UPDATE public.technology_stewardship SET owner_user_id=_owner WHERE item_id=_item;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'technology.owner_set',_item,coalesce(_owner::text,'unassigned'));
END $$;
REVOKE ALL ON FUNCTION public.technology_owner_set(text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.technology_owner_set(text,uuid) TO authenticated;

CREATE FUNCTION public.technology_policy_status() RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid:=auth.uid(); q text[]; entries jsonb;
BEGIN
 IF uid IS NULL OR NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 SELECT coalesce(array_agg(c->>'id'),'{}') INTO q FROM jsonb_array_elements(coalesce((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c
 WHERE public.technology_explicit_quadrant(uid,c->>'id');
 SELECT coalesce(jsonb_agg(jsonb_build_object('itemId',r.id,
 'metadata',public.technology_metadata_allowed(uid,r.id,r.data->>'quadrant'),
 'cybersecurity',public.technology_security_allowed(uid),
 'move',public.technology_explicit_quadrant(uid,r.data->>'quadrant'),
 'delete',public.technology_explicit_quadrant(uid,r.data->>'quadrant'),
 'quadrants',q,'baseline',public.technology_review_baseline(r.id),
 'reviewLimit',(public.technology_review_baseline(r.id)+interval '6 months')::date,
 'ownerId',CASE WHEN public.is_active_admin(uid) OR s.owner_id=uid THEN s.owner_id ELSE NULL END)),'[]') INTO entries
 FROM public.radar_items r LEFT JOIN public.technology_access_state s ON s.item_id=r.id;
 RETURN jsonb_build_object('installed',true,'items',entries,'createQuadrants',q);
END $$;
REVOKE ALL ON FUNCTION public.technology_policy_status() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.technology_policy_status() TO authenticated;

-- Candidate transition guard covers direct request application as well as RPC writes.
CREATE FUNCTION public.technology_item_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid:=auth.uid(); old_data jsonb; k text; staff boolean; owner boolean; secured boolean; restored boolean:=false;
BEGIN
 IF uid IS NULL THEN
   IF auth.role()='service_role' OR session_user='postgres' THEN RETURN coalesce(NEW,OLD); END IF;
   RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501';
 END IF;
 IF NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF TG_OP='DELETE' THEN
   IF NOT public.technology_explicit_quadrant(uid,OLD.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE='42501'; END IF;
   RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'identity_locked'; END IF;
 IF NEW.data->>'id' IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'identity_locked'; END IF;
 PERFORM public.radar_validate_item_fields(NEW.data);
 old_data:=CASE WHEN TG_OP='UPDATE' THEN OLD.data ELSE '{}' END;
 -- Exact historical restores only; no source flag alone can authorize new legacy values.
 IF TG_OP='INSERT' AND public.is_active_admin(uid) AND current_setting('radar.source',true) LIKE 'restore%' THEN
   SELECT EXISTS(SELECT 1 FROM public.radar_change_events WHERE item_id=NEW.id AND "after"=NEW.data) INTO restored;
 END IF;
 secured:=public.technology_security_allowed(uid);
 IF TG_OP='INSERT' THEN
   IF NOT public.technology_explicit_quadrant(uid,NEW.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE='42501'; END IF;
 ELSE
   staff:=public.technology_explicit_quadrant(uid,OLD.data->>'quadrant') AND public.technology_explicit_quadrant(uid,NEW.data->>'quadrant');
   owner:=EXISTS(SELECT 1 FROM public.technology_access_state WHERE item_id=NEW.id AND owner_id=uid);
   IF NOT staff THEN
     IF NEW.sort IS DISTINCT FROM OLD.sort OR NEW.revision IS DISTINCT FROM OLD.revision THEN RAISE EXCEPTION 'metadata_only' USING ERRCODE='42501'; END IF;
     FOR k IN SELECT key FROM (SELECT jsonb_object_keys(old_data) key UNION SELECT jsonb_object_keys(NEW.data) key) keys
       WHERE old_data->key IS DISTINCT FROM NEW.data->key LOOP
       IF k='securityStatus' AND secured THEN CONTINUE; END IF;
       IF owner AND k=ANY(ARRAY['name','nameAr','tags','badge','badgeAr','description','descriptionAr','rationale','rationaleAr','recommendedAlternative','whenToUse','whenNotToUse','techChampion','teamsUsing','license','nextReviewDate','documentationUrl','adrUrl']) THEN CONTINUE; END IF;
       RAISE EXCEPTION 'technology_field_not_allowed: %',k USING ERRCODE='42501';
     END LOOP;
   END IF;
 END IF;
 IF NOT restored AND coalesce(NEW.data->>'securityStatus','') IS DISTINCT FROM coalesce(old_data->>'securityStatus','') AND NOT secured
 AND NOT (TG_OP='INSERT' AND coalesce(NEW.data->>'securityStatus','') IN ('','Pending review')) THEN
   RAISE EXCEPTION 'cybersecurity_approver_required' USING ERRCODE='42501';
 END IF;
 IF NOT restored AND (TG_OP='INSERT' OR coalesce(NEW.data->>'license','') IS DISTINCT FROM coalesce(old_data->>'license',''))
    AND coalesce(NEW.data->>'license','') NOT IN ('Commercial','Opensource') THEN RAISE EXCEPTION 'license_choice_required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
   -- Direct additions through the new patch/create wrapper record provenance; imports and restores never claim ownership.
   INSERT INTO public.technology_access_state(item_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
 END IF;
 IF NOT restored AND NEW.data->>'nextReviewDate' IS DISTINCT FROM old_data->>'nextReviewDate' THEN
   PERFORM public.technology_validate_review(NEW.id,nullif(NEW.data->>'nextReviewDate','')::date);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_item_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER radar_items_quadrant_guard ON public.radar_items;
CREATE TRIGGER radar_items_00_technology_policy BEFORE INSERT OR UPDATE OR DELETE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION public.technology_item_guard();

-- Narrow update path for owners/approvers: merge under row lock; do not grant imports/admin routes.
CREATE FUNCTION public.technology_patch(_item text,_patch jsonb,_revision integer,_reason text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.radar_items; d jsonb; k text; moved boolean; note text:=left(trim(coalesce(_reason,'')),300);
BEGIN
 IF NOT public.is_role_holder(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 PERFORM public.feature_require_operation('tech_detail');
 IF jsonb_typeof(_patch) IS DISTINCT FROM 'object' OR octet_length(_patch::text)>65536 THEN RAISE EXCEPTION 'invalid_patch'; END IF;
 SELECT * INTO r FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _revision IS NULL OR _revision<>r.revision THEN RAISE EXCEPTION 'stale_revision'; END IF;
 FOR k IN SELECT jsonb_object_keys(_patch) LOOP
   IF k=ANY(ARRAY['id','status','history']) THEN RAISE EXCEPTION 'protected_field'; END IF;
 END LOOP;
 d:=r.data||_patch;
 moved:=d->>'ring' IS DISTINCT FROM r.data->>'ring' OR d->>'quadrant' IS DISTINCT FROM r.data->>'quadrant';
 IF moved THEN
   IF length(note)<3 THEN RAISE EXCEPTION 'reason_required'; END IF;
   d:=d-'pos';
   d:=d||jsonb_build_object('status',CASE WHEN d->>'ring' IS DISTINCT FROM r.data->>'ring' THEN CASE WHEN public.ring_rank(d->>'ring')<public.ring_rank(r.data->>'ring') THEN 'moved-in' ELSE 'moved-out' END ELSE r.data->>'status' END,
   'history',coalesce(r.data->'history','[]')||jsonb_build_array(jsonb_build_object('date',current_date,'ring',d->>'ring','note',note,'noteAr',note)));
 END IF;
 IF public.ring_rank(d->>'ring') IS NULL OR coalesce(d->>'name','')='' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements((SELECT value FROM public.radar_config WHERE key='categories')) c WHERE c->>'id'=d->>'quadrant') THEN RAISE EXCEPTION 'invalid_item'; END IF;
 PERFORM set_config('radar.source','modal',true); PERFORM set_config('radar.reason',note,true);
 UPDATE public.radar_items SET data=d,updated_at=now() WHERE id=_item RETURNING * INTO r;
 RETURN jsonb_build_object('revision',r.revision,'item',r.data);
END $$;
REVOKE ALL ON FUNCTION public.technology_patch(text,jsonb,integer,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.technology_patch(text,jsonb,integer,text) TO authenticated;


CREATE TABLE public.technology_review_receipts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, item_id text NOT NULL,
 actor uuid NOT NULL, completed_on date NOT NULL, transaction_id bigint NOT NULL
);
GRANT ALL ON public.technology_review_receipts TO service_role;
GRANT USAGE,SELECT ON SEQUENCE public.technology_review_receipts_id_seq TO service_role;
ALTER TABLE public.technology_review_receipts ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER technology_receipts_immutable BEFORE UPDATE OR DELETE ON public.technology_review_receipts FOR EACH ROW EXECUTE FUNCTION public.review_events_append_only();

CREATE FUNCTION public.technology_review_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE changed boolean; previous_owner uuid;
BEGIN
 IF auth.uid() IS NOT NULL AND NOT public.technology_metadata_allowed(auth.uid(),NEW.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=NEW.item_id)) THEN
   RAISE EXCEPTION 'technology_not_authorized' USING ERRCODE='42501';
 END IF;
 IF TG_TABLE_NAME='technology_stewardship' THEN
   previous_owner:=CASE WHEN TG_OP='UPDATE' THEN OLD.owner_user_id ELSE NULL END;
   IF NEW.owner_user_id IS DISTINCT FROM previous_owner AND auth.uid() IS NOT NULL AND NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'owner_assignment_admin_only' USING ERRCODE='42501'; END IF;
   IF NEW.owner_user_id IS DISTINCT FROM previous_owner AND NEW.owner_user_id IS DISTINCT FROM (SELECT owner_id FROM public.technology_access_state WHERE item_id=NEW.item_id) THEN RAISE EXCEPTION 'use_technology_owner_assignment'; END IF;
   IF NEW.last_reviewed IS DISTINCT FROM (CASE WHEN TG_OP='UPDATE' THEN OLD.last_reviewed ELSE NULL END) THEN
     IF NOT EXISTS(SELECT 1 FROM public.technology_review_receipts WHERE item_id=NEW.item_id AND actor=auth.uid() AND transaction_id=txid_current() AND completed_on=NEW.last_reviewed) THEN RAISE EXCEPTION 'invalid_review_completion'; END IF;
   END IF;
   changed:=TG_OP='INSERT';
   IF TG_OP='UPDATE' THEN changed:=NEW.next_review IS DISTINCT FROM OLD.next_review OR NEW.last_reviewed IS DISTINCT FROM OLD.last_reviewed; END IF;
   IF changed THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review,NEW.last_reviewed); END IF;
 ELSE
   changed:=TG_OP='INSERT';
   IF TG_OP='UPDATE' THEN changed:=NEW.next_review_date IS DISTINCT FROM OLD.next_review_date OR NEW.item_id IS DISTINCT FROM OLD.item_id; END IF;
   IF changed THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review_date); END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_review_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER technology_review_limit BEFORE INSERT OR UPDATE ON public.technology_stewardship FOR EACH ROW EXECUTE FUNCTION public.technology_review_guard();
CREATE TRIGGER assessment_review_limit BEFORE INSERT OR UPDATE ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION public.technology_review_guard();

CREATE OR REPLACE FUNCTION public.review_complete(_item text,_note text) RETURNS date
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r text; crit text; days integer; old_d date; nxt date;
BEGIN
 PERFORM public.feature_require_operation('reviews');
 SELECT data->>'ring' INTO r FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF r IS NULL THEN RAISE EXCEPTION 'unknown technology'; END IF;
 IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 INSERT INTO public.technology_stewardship(item_id,updated_by) VALUES(_item,auth.uid()) ON CONFLICT DO NOTHING;
 SELECT criticality,next_review INTO crit,old_d FROM public.technology_stewardship WHERE item_id=_item FOR UPDATE;
 SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring=r AND criticality=crit;
 IF days IS NULL THEN SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring=r AND criticality='normal'; END IF;
 days:=coalesce(days,CASE WHEN r='assess' THEN 90 ELSE 180 END);
 IF crit='critical' THEN days:=least(days,90); END IF;
 nxt:=least(current_date+days,(current_date+interval '6 months')::date);
 INSERT INTO public.technology_review_receipts(item_id,actor,completed_on,transaction_id) VALUES(_item,auth.uid(),current_date,txid_current());
 UPDATE public.technology_stewardship SET last_reviewed=current_date,next_review=nxt,revision=revision+1,updated_at=now(),updated_by=auth.uid() WHERE item_id=_item;
 INSERT INTO public.review_events(item_id,kind,old_date,new_date,reason,actor) VALUES(_item,'reviewed',old_d,nxt,coalesce(_note,''),auth.uid());
 RETURN nxt;
END $$;
-- Preserve the proven mutation implementation behind a private wrapper. No broad role helper changes.
ALTER FUNCTION public.radar_mutate_item(text,jsonb,integer,text,text) RENAME TO technology_mutate_base;
REVOKE ALL ON FUNCTION public.technology_mutate_base(text,jsonb,integer,text,text) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.radar_mutate_item(_op text,_item jsonb,_expected_revision integer,_reason text,_source text DEFAULT 'manage') RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.radar_items; patch jsonb;
BEGIN
 PERFORM public.feature_require_operation('tech_detail');
 IF _op='create' AND _source IN ('manage','modal') AND public.technology_explicit_quadrant(auth.uid(),_item->>'quadrant') THEN
   IF EXISTS(SELECT 1 FROM public.radar_items WHERE id=_item->>'id') THEN RAISE EXCEPTION 'already_exists'; END IF;
   -- Never overwrite a known identity's provenance after delete/re-add or restore.
   INSERT INTO public.technology_access_state(item_id,creator_id,owner_id,created_on)
   VALUES(_item->>'id',auth.uid(),auth.uid(),current_date) ON CONFLICT DO NOTHING;
 END IF;
 IF _op IN ('update','move') AND NOT public.can_edit_items(auth.uid()) THEN
   SELECT * INTO r FROM public.radar_items WHERE id=_item->>'id' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
   SELECT coalesce(jsonb_object_agg(key,value),'{}') INTO patch FROM jsonb_each(_item)
   WHERE key NOT IN ('id','status','history') AND value IS DISTINCT FROM r.data->key;
   RETURN public.technology_patch(r.id,patch,_expected_revision,_reason);
 END IF;
 RETURN public.technology_mutate_base(_op,_item,_expected_revision,_reason,_source);
END $$;
REVOKE ALL ON FUNCTION public.radar_mutate_item(text,jsonb,integer,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.radar_mutate_item(text,jsonb,integer,text,text) TO authenticated,service_role;

-- Replace only the old broad edit predicate, retaining validation, feature gates, CAS and audit.
DO $$
DECLARE def text; old text; name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['review_extend','stewardship_upsert','assessment_upsert'] LOOP
   SELECT pg_get_functiondef(p.oid) INTO def FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=name;
   IF name='review_extend' THEN
     old:='NOT public.can_edit_items(auth.uid())';
     def:=replace(def,old,'NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>''quadrant'' FROM public.radar_items WHERE id=_item))');
   ELSIF name='stewardship_upsert' THEN
     old:='NOT (public.has_role(auth.uid(), ''admin'') OR public.has_role(auth.uid(), ''editor''))';
     def:=replace(def,old,'NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>''quadrant'' FROM public.radar_items WHERE id=_item))');
   ELSE
     old:='NOT public.can_edit_items(auth.uid())';
     def:=replace(def,old,'NOT public.technology_metadata_allowed(auth.uid(),_item_id,(SELECT data->>''quadrant'' FROM public.radar_items WHERE id=_item_id))');
   END IF;
   IF position(old in def)>0 THEN RAISE EXCEPTION 'candidate_predicate_replacement_failed'; END IF;
   EXECUTE def;
 END LOOP;
END $$;
CREATE FUNCTION public.technology_cycle_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.cycle_days IS DISTINCT FROM (CASE WHEN TG_OP='UPDATE' THEN OLD.cycle_days ELSE NULL END) AND (NEW.cycle_days<1 OR NEW.cycle_days>181) THEN
   RAISE EXCEPTION 'review_cycle_exceeds_six_months';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_cycle_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER technology_cycle_limit BEFORE INSERT OR UPDATE ON public.review_cycle_policy FOR EACH ROW EXECUTE FUNCTION public.technology_cycle_guard();