-- STAGED: owner review, a disposable-DB rehearsal and separate application approval required (rule root-57).
-- Quarterly management report: optional scheduled email to admin-chosen recipients.
--   * One settings row; the schedule switch is OFF by default and nothing is sent while it is off.
--   * Only active admins read or change it, through the two definer functions below (audited).
--   * The scheduled job (service role) reads the recipient list only while the switch is on.
--   * Delivery itself stays in the app's central sender (email-sender.server.ts), so the
--     recipient policy (.invalid and test accounts never receive mail) applies to every address.
-- Additive: no existing object changes. Rehearsed by src/lib/quarterly-report-schedule.db.test.ts.

CREATE TABLE IF NOT EXISTS public.quarterly_report_schedule (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  recipients text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(recipients) <= 25),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.quarterly_report_schedule(id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.quarterly_report_schedule ENABLE ROW LEVEL SECURITY;
-- No policies: clients never touch the table directly.
REVOKE ALL ON TABLE public.quarterly_report_schedule FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.quarterly_report_schedule TO service_role;

CREATE OR REPLACE FUNCTION public.quarterly_report_schedule_get() RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE s public.quarterly_report_schedule;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.quarterly_report_schedule WHERE id;
  RETURN jsonb_build_object(
    'enabled', COALESCE(s.enabled, false),
    'recipients', to_jsonb(COALESCE(s.recipients, '{}'::text[])),
    'updated_at', s.updated_at);
END $$;

CREATE OR REPLACE FUNCTION public.quarterly_report_schedule_save(_enabled boolean, _recipients text[])
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  u uuid := auth.uid();
  clean text[];
  bad text;
BEGIN
  IF NOT public.is_active_admin(u) THEN
    RAISE EXCEPTION 'Admins only.' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT e ORDER BY e), '{}'::text[]) INTO clean
    FROM (SELECT lower(btrim(x)) AS e FROM unnest(COALESCE(_recipients, '{}'::text[])) x) t
    WHERE e <> '';
  SELECT e INTO bad FROM unnest(clean) e
    WHERE length(e) > 254 OR e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Not a valid email address.' USING ERRCODE = '22023';
  END IF;
  IF cardinality(clean) > 25 THEN
    RAISE EXCEPTION 'At most 25 recipients.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(_enabled, false) AND cardinality(clean) = 0 THEN
    RAISE EXCEPTION 'Add at least one recipient before switching the schedule on.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.quarterly_report_schedule
     SET enabled = COALESCE(_enabled, false), recipients = clean, updated_at = now(), updated_by = u
   WHERE id;
  -- Audit the change without storing the addresses themselves.
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (u, 'quarterly_report.schedule', 'quarterly_report_schedule',
          format('enabled=%s recipients=%s', COALESCE(_enabled, false)::text, cardinality(clean)));
  RETURN public.quarterly_report_schedule_get();
END $$;

-- Service role only: the scheduled job's recipient list, empty while the switch is off.
CREATE OR REPLACE FUNCTION public.quarterly_report_schedule_recipients() RETURNS text[]
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT COALESCE((SELECT recipients FROM public.quarterly_report_schedule WHERE id AND enabled), '{}'::text[])
$$;

REVOKE ALL ON FUNCTION public.quarterly_report_schedule_get() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quarterly_report_schedule_save(boolean, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quarterly_report_schedule_recipients() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarterly_report_schedule_get() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quarterly_report_schedule_save(boolean, text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quarterly_report_schedule_recipients() TO service_role;
