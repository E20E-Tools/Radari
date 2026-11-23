-- Owner-approved (24 Nov 2026): give requests that were already open before 0140 the same frozen
-- due dates new stage changes get, so every open request follows one rule. The stage start
-- mirrors stageEnteredAt in src/lib/request-sla.ts; targets and holidays are today's.
-- Only rows with no stored dates in a tracked stage are filled. The revision and the freeze
-- triggers are paused for this one statement so requesters' open edits do not turn stale and
-- the fill is not reverted; no notification trigger reacts to these columns.

CREATE OR REPLACE FUNCTION public.request_stage_entered_at(_r public.technology_requests)
 RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  WITH c AS (
    SELECT e, n, (e->>'date')::timestamptz AS d
    FROM jsonb_array_elements(coalesce(_r.conversation, '[]'::jsonb)) WITH ORDINALITY x(e, n)
    WHERE coalesce(e->>'date', '') <> ''
  ), last_info AS (
    SELECT d FROM c WHERE e->>'action' = 'needs_info' ORDER BY n DESC LIMIT 1
  ), mark AS (
    SELECT min(m.started_at) AS d FROM public.request_review_marks m WHERE m.request_id = _r.id AND m.round = _r.round
  )
  SELECT CASE public.request_track_stage(_r)
    WHEN 'submitted' THEN _r.created_at
    WHEN 'in_review' THEN coalesce(
      (SELECT coalesce((SELECT min(c.d) FROM c WHERE c.e->>'author' = 'requester' AND c.d > li.d
                          AND coalesce(c.e->>'action', '') <> 'withdrawn'), li.d) FROM last_info li),
      least((SELECT d FROM mark), (SELECT min(d) FROM c WHERE e->>'author' = 'admin')),
      _r.created_at)
    WHEN 'committee' THEN coalesce(
      (SELECT d FROM c WHERE coalesce(e->>'message', '') LIKE 'Sent to committee%' ORDER BY n LIMIT 1),
      greatest((SELECT d FROM mark), (SELECT min(d) FROM c WHERE e->>'author' = 'admin')),
      _r.updated_at)
  END
$$;
REVOKE ALL ON FUNCTION public.request_stage_entered_at(public.technology_requests) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_stage_entered_at(public.technology_requests) TO service_role;

ALTER TABLE public.technology_requests DISABLE TRIGGER technology_requests_zz_sla_freeze;
ALTER TABLE public.technology_requests DISABLE TRIGGER technology_requests_defaults;
WITH t AS (SELECT * FROM public.request_tracking_settings WHERE id),
calc AS (
  SELECT r.id, public.request_track_stage(r) AS s, public.request_stage_entered_at(r) AS at
  FROM public.technology_requests r
  WHERE r.sla_stage IS NULL AND public.request_track_stage(r) IN ('submitted', 'in_review', 'committee')
)
UPDATE public.technology_requests r SET
  sla_stage = calc.s,
  sla_entered_at = calc.at,
  sla_due_at = public.add_working_days(calc.at, CASE calc.s
      WHEN 'submitted' THEN coalesce(t.sla_submitted, 5)
      WHEN 'in_review' THEN coalesce(t.sla_in_review, 10)
      ELSE coalesce(t.sla_committee, 10) END),
  sla_decision_due_at = public.add_working_days(calc.at, CASE calc.s
      WHEN 'submitted' THEN coalesce(t.sla_submitted, 5) + coalesce(t.sla_in_review, 10)
      WHEN 'in_review' THEN coalesce(t.sla_in_review, 10)
      ELSE coalesce(t.sla_committee, 10) END)
FROM calc, t
WHERE r.id = calc.id AND calc.at IS NOT NULL;
ALTER TABLE public.technology_requests ENABLE TRIGGER technology_requests_defaults;
ALTER TABLE public.technology_requests ENABLE TRIGGER technology_requests_zz_sla_freeze;
