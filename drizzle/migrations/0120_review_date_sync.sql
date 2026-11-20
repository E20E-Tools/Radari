-- STAGED: owner review and separate application approval required.
-- radar_items.data.nextReviewDate is authoritative; stewardship is its transactional mirror.
-- Existing dates win during backfill. No policy, grant or authorization function is changed.
LOCK TABLE public.radar_items, public.technology_stewardship IN SHARE ROW EXCLUSIVE MODE;
-- Backfill preserves historical dates exactly, even where their baseline predates current limits.
-- The lock excludes concurrent writes; normal validation is restored before the migration ends.
ALTER TABLE public.technology_stewardship DISABLE TRIGGER technology_review_limit;
INSERT INTO public.technology_stewardship(item_id, next_review)
SELECT id, nullif(data->>'nextReviewDate','')::date FROM public.radar_items
ON CONFLICT(item_id) DO UPDATE SET next_review=excluded.next_review;
ALTER TABLE public.technology_stewardship ENABLE TRIGGER technology_review_limit;

CREATE FUNCTION public.review_date_from_item() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE due date:=nullif(NEW.data->>'nextReviewDate','')::date;
BEGIN
 IF TG_OP='UPDATE' AND NEW.data->>'nextReviewDate' IS NOT DISTINCT FROM OLD.data->>'nextReviewDate' THEN RETURN NEW; END IF;
 INSERT INTO public.technology_stewardship(item_id,next_review) VALUES(NEW.id,due)
 ON CONFLICT(item_id) DO UPDATE SET next_review=excluded.next_review,revision=technology_stewardship.revision+1,updated_at=now()
 WHERE technology_stewardship.next_review IS DISTINCT FROM excluded.next_review;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.review_date_from_item() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.review_date_from_stewardship() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE stored text;
BEGIN
 SELECT nullif(data->>'nextReviewDate','') INTO stored FROM public.radar_items WHERE id=NEW.item_id FOR UPDATE;
 -- A metadata-only first save must not erase the already scheduled technology review.
 IF TG_WHEN='BEFORE' THEN
   IF TG_OP='INSERT' AND NEW.next_review IS NULL THEN NEW.next_review:=stored::date; END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND NEW.next_review IS NOT DISTINCT FROM OLD.next_review THEN RETURN NEW; END IF;
 IF stored IS DISTINCT FROM NEW.next_review::text THEN
   UPDATE public.radar_items SET data=CASE WHEN NEW.next_review IS NULL THEN data-'nextReviewDate'
     ELSE jsonb_set(data,'{nextReviewDate}',to_jsonb(NEW.next_review::text)) END,updated_at=now()
   WHERE id=NEW.item_id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.review_date_from_stewardship() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.review_date_from_assessment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 -- An unscheduled new assessment has no date to propose; an explicit update can clear it.
 IF TG_OP='INSERT' AND NEW.next_review_date IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.next_review_date IS NOT DISTINCT FROM OLD.next_review_date THEN RETURN NEW; END IF;
 UPDATE public.radar_items SET data=CASE WHEN NEW.next_review_date IS NULL THEN data-'nextReviewDate'
   ELSE jsonb_set(data,'{nextReviewDate}',to_jsonb(NEW.next_review_date::text)) END,updated_at=now()
 WHERE id=NEW.item_id AND nullif(data->>'nextReviewDate','') IS DISTINCT FROM NEW.next_review_date::text;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.review_date_from_assessment() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER radar_items_review_date AFTER INSERT OR UPDATE OF data ON public.radar_items
FOR EACH ROW EXECUTE FUNCTION public.review_date_from_item();
CREATE TRIGGER stewardship_00_review_date BEFORE INSERT ON public.technology_stewardship
FOR EACH ROW EXECUTE FUNCTION public.review_date_from_stewardship();
CREATE TRIGGER stewardship_review_date AFTER INSERT OR UPDATE OF next_review ON public.technology_stewardship
FOR EACH ROW EXECUTE FUNCTION public.review_date_from_stewardship();
CREATE TRIGGER assessment_review_date AFTER INSERT OR UPDATE OF next_review_date ON public.tech_assessments
FOR EACH ROW EXECUTE FUNCTION public.review_date_from_assessment();

-- Use the same authoritative item date in the reminder, retaining all existing recipient/hold logic.
DO $$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.evaluation_reminder_plan(date,integer)'::regprocedure) INTO definition;
 IF position('coalesce(s.next_review,nullif(i.data->>''nextReviewDate'','''')::date)' in definition)=0 THEN
   RAISE EXCEPTION 'review_date_planner_contract_changed';
 END IF;
 EXECUTE replace(definition,'coalesce(s.next_review,nullif(i.data->>''nextReviewDate'','''')::date)',
   'nullif(i.data->>''nextReviewDate'','''')::date');
END $$;
COMMENT ON COLUMN public.technology_stewardship.next_review IS 'Transactional mirror of radar_items.data.nextReviewDate; write via existing authorized review/stewardship functions.';
