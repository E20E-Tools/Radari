-- Review baseline hardening: every technology has a creation date, and a stewardship
-- row that only mirrors the item's existing review date is not re-validated on insert.
-- Idempotent: no-op where every item already has technology_access_state.created_on.
CREATE FUNCTION public.technology_baseline_date(_item text) RETURNS date
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT least(coalesce(
   (SELECT min(e.created_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_change_events e WHERE e.item_id=_item),
   (SELECT (i.updated_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_items i WHERE i.id=_item),
   current_date), current_date)
$$;
REVOKE ALL ON FUNCTION public.technology_baseline_date(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technology_baseline_date(text) TO service_role;

INSERT INTO public.technology_access_state(item_id,created_on)
SELECT i.id, public.technology_baseline_date(i.id) FROM public.radar_items i
ON CONFLICT(item_id) DO UPDATE SET created_on=excluded.created_on
WHERE technology_access_state.created_on IS NULL;

-- Every creation path (manage, import, restore, replace, service role) records a baseline.
-- Existing provenance (creator/owner/date) is never overwritten.
CREATE FUNCTION public.technology_access_state_on_item() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO public.technology_access_state(item_id,created_on)
 VALUES(NEW.id, public.technology_baseline_date(NEW.id))
 ON CONFLICT(item_id) DO UPDATE SET created_on=excluded.created_on
 WHERE technology_access_state.created_on IS NULL;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_access_state_on_item() FROM PUBLIC,anon,authenticated;
-- Name sorts before radar_items_review_date so the baseline exists before the stewardship mirror.
CREATE TRIGGER radar_items_00_access_state AFTER INSERT ON public.radar_items
FOR EACH ROW EXECUTE FUNCTION public.technology_access_state_on_item();

-- Skip validation only when an inserted stewardship row mirrors the item's stored date.
DO $$
DECLARE def text; old text:='IF changed THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review,NEW.last_reviewed); END IF;';
BEGIN
 SELECT pg_get_functiondef('public.technology_review_guard()'::regprocedure) INTO def;
 IF position(old in def)=0 THEN RAISE EXCEPTION 'review_guard_contract_changed'; END IF;
 EXECUTE replace(def,old,'IF changed AND NOT (TG_OP=''INSERT'' AND NEW.last_reviewed IS NULL AND NEW.next_review::text IS NOT DISTINCT FROM (SELECT nullif(data->>''nextReviewDate'','''') FROM public.radar_items WHERE id=NEW.item_id)) THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review,NEW.last_reviewed); END IF;');
END $$;