-- Owner-approved improvement (23 Nov 2026): freeze each request's response-time due dates when it
-- enters a tracked stage, so later edits to the targets or the public-holiday calendar do not
-- move the dates of requests already in that stage. Stored by a BEFORE trigger (requests are
-- only changed through definer functions; readers have SELECT only). The client uses the stored
-- dates while the stored stage still matches the request, and computes them otherwise (for
-- example a request moved to "In review" by a reviewer mark, which does not update the row).

ALTER TABLE public.technology_requests
  ADD COLUMN IF NOT EXISTS sla_stage text,
  ADD COLUMN IF NOT EXISTS sla_entered_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_decision_due_at timestamptz;
COMMENT ON COLUMN public.technology_requests.sla_due_at IS 'Working-day due date of the current tracked stage, frozen when the stage began.';

-- End of the n-th Riyadh working day after the start day (n = 0: end of the start day).
-- Mirrors addWorkingDays in src/lib/request-sla.ts.
CREATE OR REPLACE FUNCTION public.add_working_days(_from timestamptz, _n integer)
 RETURNS timestamptz LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE d date := (_from AT TIME ZONE 'Asia/Riyadh')::date; left_n integer := greatest(0, coalesce(_n, 0));
BEGIN
 WHILE left_n > 0 LOOP
  d := d + 1;
  IF public.is_working_day(d) THEN left_n := left_n - 1; END IF;
 END LOOP;
 RETURN ((d + 1)::timestamp AT TIME ZONE 'Asia/Riyadh') - interval '1 millisecond';
END $$;
REVOKE ALL ON FUNCTION public.add_working_days(timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_working_days(timestamptz, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.technology_requests_sla_freeze()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE s text := public.request_track_stage(NEW); t public.request_tracking_settings;
BEGIN
 -- Freeze only on a real stage change. An edit inside the same stage keeps what was stored,
 -- including nothing for requests that predate this migration (their dates stay computed).
 IF TG_OP = 'UPDATE' AND s IS NOT DISTINCT FROM public.request_track_stage(OLD) THEN
  NEW.sla_stage := OLD.sla_stage; NEW.sla_entered_at := OLD.sla_entered_at;
  NEW.sla_due_at := OLD.sla_due_at; NEW.sla_decision_due_at := OLD.sla_decision_due_at;
  RETURN NEW;
 END IF;
 SELECT * INTO t FROM public.request_tracking_settings WHERE id;
 NEW.sla_stage := s;
 NEW.sla_entered_at := now();
 NEW.sla_due_at := CASE s
   WHEN 'submitted' THEN public.add_working_days(now(), coalesce(t.sla_submitted, 5))
   WHEN 'in_review' THEN public.add_working_days(now(), coalesce(t.sla_in_review, 10))
   WHEN 'committee' THEN public.add_working_days(now(), coalesce(t.sla_committee, 10)) END;
 NEW.sla_decision_due_at := CASE s
   WHEN 'submitted' THEN public.add_working_days(now(), coalesce(t.sla_submitted, 5) + coalesce(t.sla_in_review, 10))
   ELSE NEW.sla_due_at END;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_requests_sla_freeze() FROM PUBLIC, anon, authenticated;

-- "zz" sorts after the other BEFORE triggers so the stage is read from the final row.
DROP TRIGGER IF EXISTS technology_requests_zz_sla_freeze ON public.technology_requests;
CREATE TRIGGER technology_requests_zz_sla_freeze BEFORE INSERT OR UPDATE ON public.technology_requests
 FOR EACH ROW EXECUTE FUNCTION public.technology_requests_sla_freeze();
