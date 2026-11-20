-- Least-privilege hardening for the technology policy tables (review 2026-11-10).
-- Platform default privileges left anon/authenticated with ALL (incl. TRUNCATE, which bypasses RLS,
-- plus TRIGGER/REFERENCES) and USAGE/SELECT/UPDATE on the receipts sequence. All writes go through
-- SECURITY DEFINER functions owned by postgres, so clients only need SELECT under RLS on the first two.
-- Reversible: re-GRANT the previous privileges. No rows, columns or policies change.
REVOKE ALL ON TABLE public.technology_access_state FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.technology_cybersecurity_grants FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.technology_review_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.technology_review_receipts_id_seq FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.technology_access_state TO authenticated;
GRANT SELECT ON TABLE public.technology_cybersecurity_grants TO authenticated;

GRANT ALL ON TABLE public.technology_access_state TO service_role;
GRANT ALL ON TABLE public.technology_cybersecurity_grants TO service_role;
GRANT ALL ON TABLE public.technology_review_receipts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.technology_review_receipts_id_seq TO service_role;
