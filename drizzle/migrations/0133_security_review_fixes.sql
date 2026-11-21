-- Security and logic review (21 Nov 2026). No change to who can read or do what.
-- 1) Fixed search_path on three helper functions (advisor: function_search_path_mutable).
-- 2) Trigger functions are not callable through the API (they never were usable that way;
--    EXECUTE is only checked when a trigger is created, so the triggers keep firing).
-- 3) Access rules evaluate the signed-in user once per query instead of once per row.
-- 4) Indexes for committee foreign keys.
-- 5) A clearance replaced by a newer one is marked "replaced" (used_by NULL), not "used".
-- 6) Move requests must explain themselves in the database too (why now, evidence, what
--    changes; 20+ characters each), matching the screen and server checks. Checked when a
--    request is created or its reason changes; system jobs are exempt.

ALTER FUNCTION public.gov_is_voter(gov_members) SET search_path = public, pg_temp;
ALTER FUNCTION public.gov_requirements_done(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION public.notification_email_topic(text, uuid) SET search_path = public, pg_temp;

DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prorettype = 'trigger'::regtype LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
  END LOOP;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gov_actions','gov_attendance','gov_circulations','gov_decisions','gov_exceptions',
    'gov_items','gov_meetings','gov_members','gov_minutes','gov_recusals','gov_settings','gov_targets'] LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I USING (public.gov_can_read((SELECT auth.uid())))', t || '_read', t);
  END LOOP;
END $$;
ALTER POLICY gov_votes_read ON public.gov_votes USING (
  public.gov_can_read((SELECT auth.uid())) AND
  (public.gov_can_run((SELECT auth.uid())) OR member_id = public.gov_member_of((SELECT auth.uid()))));
ALTER POLICY "Signed-in staff read clearances" ON public.adopt_clearances
  USING (public.is_role_holder((SELECT auth.uid())));
ALTER POLICY "Admins read cover" ON public.request_review_cover
  USING (public.is_active_admin((SELECT auth.uid())));
ALTER POLICY "Own follow scopes" ON public.user_follow_scopes
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.is_role_holder((SELECT auth.uid())));

CREATE INDEX IF NOT EXISTS gov_actions_item_id_idx ON public.gov_actions(item_id);
CREATE INDEX IF NOT EXISTS gov_actions_owner_member_idx ON public.gov_actions(owner_member);
CREATE INDEX IF NOT EXISTS gov_attendance_member_id_idx ON public.gov_attendance(member_id);
CREATE INDEX IF NOT EXISTS gov_decisions_meeting_id_idx ON public.gov_decisions(meeting_id);
CREATE INDEX IF NOT EXISTS gov_exceptions_decision_id_idx ON public.gov_exceptions(decision_id);
CREATE INDEX IF NOT EXISTS gov_exceptions_technology_id_idx ON public.gov_exceptions(technology_id);
CREATE INDEX IF NOT EXISTS gov_items_presenter_member_idx ON public.gov_items(presenter_member);
CREATE INDEX IF NOT EXISTS gov_items_request_id_idx ON public.gov_items(request_id);
CREATE INDEX IF NOT EXISTS gov_recusals_member_id_idx ON public.gov_recusals(member_id);
CREATE INDEX IF NOT EXISTS gov_targets_owner_member_idx ON public.gov_targets(owner_member);
CREATE INDEX IF NOT EXISTS gov_votes_member_id_idx ON public.gov_votes(member_id);

CREATE OR REPLACE FUNCTION public.adopt_clearance_grant(_item text, _request uuid, _note text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid(); req public.technology_requests; ring text; new_id uuid;
BEGIN
  IF NOT public.is_cyber_approver(uid) THEN RAISE EXCEPTION 'cyber_approver_only' USING ERRCODE='42501'; END IF;
  IF (_item IS NULL) = (_request IS NULL) THEN RAISE EXCEPTION 'one_target_required'; END IF;
  IF _item IS NOT NULL THEN
    SELECT data->>'ring' INTO ring FROM public.radar_items WHERE id=_item;
    IF NOT FOUND THEN RAISE EXCEPTION 'Technology not found'; END IF;
    IF ring='adopt' THEN RAISE EXCEPTION 'already_in_adopt'; END IF;
  ELSE
    SELECT * INTO req FROM public.technology_requests WHERE id=_request;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
    IF req.kind NOT IN ('add','move') OR coalesce(req.payload->>'ring','')<>'adopt' THEN RAISE EXCEPTION 'not_an_adopt_request'; END IF;
    IF req.published_at IS NOT NULL OR req.status IN ('rejected','withdrawn') THEN RAISE EXCEPTION 'request_closed'; END IF;
  END IF;
  -- One live clearance per target: an older one is closed as replaced (used_by stays NULL).
  UPDATE public.adopt_clearances SET used_at=now()
   WHERE used_at IS NULL AND (item_id=_item OR request_id=_request);
  INSERT INTO public.adopt_clearances(item_id, request_id, approved_by, note)
  VALUES (_item, _request, uid, left(coalesce(_note,''),1000)) RETURNING id INTO new_id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'technology.adopt_clearance',
          coalesce(_item, 'technology_requests:'||_request::text), nullif(left(coalesce(_note,''),300),''));
  RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.move_reason_ok(_r text)
 RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE r text := coalesce(_r, ''); a int; b int; c int;
BEGIN
  a := position(E'Why move it now:\n' in r);
  b := position(E'Evidence:\n' in r);
  c := position(E'What changes:\n' in r);
  IF a = 0 OR b = 0 OR c = 0 OR NOT (a < b AND b < c) THEN RETURN false; END IF;
  RETURN length(btrim(substr(r, a + 17, b - a - 17))) >= 20
     AND length(btrim(substr(r, b + 10, c - b - 10))) >= 20
     AND length(btrim(substr(r, c + 14))) >= 20;
END $$;

CREATE OR REPLACE FUNCTION public.technology_requests_move_reason()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.kind <> 'move' THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL AND (auth.role() = 'service_role' OR session_user = 'postgres') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.payload->>'reason') IS NOT DISTINCT FROM (OLD.payload->>'reason') THEN RETURN NEW; END IF;
  IF NOT public.move_reason_ok(NEW.payload->>'reason') THEN
    RAISE EXCEPTION 'move_reason_too_short' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_requests_move_reason() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER technology_requests_move_reason BEFORE INSERT OR UPDATE OF payload ON public.technology_requests
  FOR EACH ROW EXECUTE FUNCTION public.technology_requests_move_reason();
