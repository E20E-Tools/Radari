-- Improvement batch 1, item 4: public first-seen / last-completed-review dates so every view can
-- expire the "New" status (90 days or first completed review) without rewriting stored item data.
-- Returns dates only, and only for items already in the public projection. No other fields.
CREATE OR REPLACE FUNCTION public.radar_item_status_dates()
RETURNS TABLE(item_id text, first_seen_at timestamptz, last_reviewed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RETURN QUERY
  SELECT p.id::text,
    least(
      (SELECT min(e.created_at) FROM public.radar_change_events e WHERE e.item_id = p.id),
      (SELECT a.created_on::timestamptz FROM public.technology_access_state a WHERE a.item_id = p.id)
    ),
    greatest(
      (SELECT max(r.completed_on)::timestamptz FROM public.technology_review_receipts r WHERE r.item_id = p.id),
      (SELECT max(v.created_at) FROM public.review_events v WHERE v.item_id = p.id AND v.kind = 'reviewed'),
      (SELECT s.last_reviewed::timestamptz FROM public.technology_stewardship s WHERE s.item_id = p.id)
    )
  FROM public.radar_items_public p;
END $$;
REVOKE ALL ON FUNCTION public.radar_item_status_dates() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.radar_item_status_dates() TO anon, authenticated, service_role;
