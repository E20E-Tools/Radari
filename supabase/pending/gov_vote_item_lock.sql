-- Committee vote/decision race (review 2026-11-27 M2). Staged 2026-11-27; NOT applied to hosted,
-- awaiting owner approval (root-57: move into Drizzle history byte-for-byte when applied).
--
-- gov_decide locks the gov_items row FOR UPDATE, counts the votes, then records the decision.
-- gov_vote_write checked "is voting open?" and upserted the vote without touching that row, so a
-- vote cast or changed while the decision was being recorded could commit after the count: the
-- stored tally would then disagree with gov_votes, or a vote would land on a decided item.
--
-- Fix: take FOR SHARE on the item first, then decide whether voting is open. A vote now waits for
-- a decision in progress and then sees the decided item (refused), and a decision waits for a vote
-- in progress and then counts it. Votes on the same item still run in parallel (FOR SHARE does not
-- conflict with itself). Only the function body changes: same signature, owner, grants and errors.
-- Idempotent (CREATE OR REPLACE).

CREATE OR REPLACE FUNCTION public.gov_vote_write(_item uuid, _member uuid, _vote text, _by uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE ch text; m public.gov_members;
BEGIN
  -- Serialise with gov_decide (which holds FOR UPDATE on the item) before checking the channel.
  PERFORM 1 FROM public.gov_items WHERE id = _item FOR SHARE;
  ch := public.gov_vote_open(_item);
  IF ch IS NULL THEN RAISE EXCEPTION 'Voting is not open for this item.'; END IF;
  SELECT * INTO m FROM public.gov_members WHERE id = _member;
  IF NOT FOUND OR NOT public.gov_is_voter(m) THEN RAISE EXCEPTION 'Only active chairs and members vote.'; END IF;
  IF public.gov_is_recused(_item, _member) THEN RAISE EXCEPTION 'This member is recused from the item.'; END IF;
  INSERT INTO public.gov_votes (item_id, member_id, vote, channel, recorded_by) VALUES (_item, _member, _vote, ch, _by)
  ON CONFLICT (item_id, member_id) DO UPDATE SET vote = excluded.vote, channel = excluded.channel, cast_at = now(), recorded_by = excluded.recorded_by;
END $$;

REVOKE ALL ON FUNCTION public.gov_vote_write(uuid, uuid, text, uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gov_vote_write(uuid, uuid, text, uuid) TO service_role;
