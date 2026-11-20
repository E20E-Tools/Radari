-- Owner-approved 2026-11-17. Least-privilege + retirement of empty editions/decision-citation remnants.
-- A1: anon only ever matched RESTRICTIVE policies on these tables; drop the unnecessary SELECT grant.
REVOKE SELECT ON public.notifications, public.request_assignments, public.request_decisions,
  public.tech_assessments, public.tech_assessment_scores, public.tech_assessment_events,
  public.assessment_criteria, public.integration_connectors, public.external_references FROM anon;

-- B1: empty retired tables (triggers, policies, grants and indexes drop with them).
DROP TABLE public.release_note_events;
DROP TABLE public.release_notes_internal;
DROP TABLE public.release_notes;
DROP TABLE public.decision_citations;
DROP FUNCTION public.release_note_act(uuid, text, jsonb, integer, text);
DROP FUNCTION public.decision_cite(uuid, text, text, text, text, text, text);
DROP FUNCTION public.release_immutable();

-- B2: retire the decision_links feature switch (no history rows exist).
DELETE FROM public.feature_flags WHERE key = 'decision_links';
DELETE FROM public.feature_registry WHERE key = 'decision_links';