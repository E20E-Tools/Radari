-- R11 follow-up: state the real read boundary for teams and team_usage.
-- Team names and usage logs stay readable by every signed-in user; the owner id stays
-- admin-only through column grants (teams.owner_user_id has no SELECT for authenticated).
-- Replaces the tautological USING (true) expressions flagged by the security scanner.
ALTER POLICY teams_read ON public.teams USING (auth.uid() IS NOT NULL);
ALTER POLICY team_usage_read ON public.team_usage USING (auth.uid() IS NOT NULL);

-- Re-assert the signed-in column grant so team names keep reading even if a later
-- privilege sweep drops it (owner_user_id deliberately stays out).
GRANT SELECT (id, name, created_at) ON public.teams TO authenticated;