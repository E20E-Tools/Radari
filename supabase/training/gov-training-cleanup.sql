-- Removes the governance committee training scenario (every gov_* row except the settings).
-- Audit-log entries of the training run stay, as every audit entry does.
DELETE FROM public.gov_exceptions;
DELETE FROM public.gov_targets;
DELETE FROM public.gov_actions;
DELETE FROM public.gov_items;      -- cascades to decisions, votes, recusals and circulations
DELETE FROM public.gov_meetings;   -- cascades to attendance and minutes
DELETE FROM public.gov_members;
ALTER TABLE public.gov_items ALTER COLUMN ref RESTART WITH 1;
