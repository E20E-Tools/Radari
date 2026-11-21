-- Cybersecurity clearance before Adopt (owner decision, 21 Nov 2026).
-- Any change that puts a technology into Adopt — a ring move, a new technology created in Adopt,
-- an approved request, a committee decision, an Archy proposal — needs an unused clearance
-- given by a person holding the Cybersecurity approver grant (admins do not count), who is not
-- the person making the change. Clearances are for one technology or one request, single-use,
-- and expire after 90 days. Technologies already in Adopt are unaffected; exact restores and
-- import re-inserts of technologies that were already in Adopt keep working.

CREATE TABLE public.adopt_clearances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id text,
  request_id uuid REFERENCES public.technology_requests(id) ON DELETE CASCADE,
  approved_by uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  used_at timestamptz,
  used_by uuid,
  CHECK (item_id IS NOT NULL OR request_id IS NOT NULL)
);
CREATE INDEX adopt_clearances_item ON public.adopt_clearances(item_id) WHERE used_at IS NULL;
CREATE INDEX adopt_clearances_request ON public.adopt_clearances(request_id) WHERE used_at IS NULL;
ALTER TABLE public.adopt_clearances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.adopt_clearances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.adopt_clearances TO authenticated;
GRANT ALL ON public.adopt_clearances TO service_role;
CREATE POLICY "Signed-in staff read clearances" ON public.adopt_clearances FOR SELECT TO authenticated
  USING (public.is_role_holder(auth.uid()));

-- True only for an explicit Cybersecurity approver grant (admin alone is not enough).
CREATE OR REPLACE FUNCTION public.is_cyber_approver(_uid uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT _uid IS NOT NULL AND EXISTS(SELECT 1 FROM public.technology_cybersecurity_grants WHERE user_id=_uid)
   AND public.is_role_holder(_uid) $$;
REVOKE ALL ON FUNCTION public.is_cyber_approver(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_cyber_approver(uuid) TO authenticated;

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
  UPDATE public.adopt_clearances SET used_at=now(), used_by=uid
   WHERE used_at IS NULL AND (item_id=_item OR request_id=_request);  -- one live clearance per target
  INSERT INTO public.adopt_clearances(item_id, request_id, approved_by, note)
  VALUES (_item, _request, uid, left(coalesce(_note,''),1000)) RETURNING id INTO new_id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'technology.adopt_clearance',
          coalesce(_item, 'technology_requests:'||_request::text), nullif(left(coalesce(_note,''),300),''));
  RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.adopt_clearance_withdraw(_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid(); c public.adopt_clearances;
BEGIN
  SELECT * INTO c FROM public.adopt_clearances WHERE id=_id AND used_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Clearance not found'; END IF;
  IF NOT (public.is_cyber_approver(uid) OR public.is_active_admin(uid)) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  DELETE FROM public.adopt_clearances WHERE id=_id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (uid, (SELECT email FROM auth.users WHERE id=uid), 'technology.adopt_clearance_withdrawn',
          coalesce(c.item_id, 'technology_requests:'||c.request_id::text), NULL);
END $$;

REVOKE ALL ON FUNCTION public.adopt_clearance_grant(text, uuid, text), public.adopt_clearance_withdraw(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adopt_clearance_grant(text, uuid, text), public.adopt_clearance_withdraw(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.radar_items_adopt_gate()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE uid uuid := auth.uid(); clr uuid; req_id uuid;
BEGIN
  IF coalesce(NEW.data->>'ring','') <> 'adopt' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND coalesce(OLD.data->>'ring','') = 'adopt' THEN RETURN NEW; END IF;
  -- System jobs without a signed-in person (service role / migrations) are trusted as before.
  IF uid IS NULL AND (auth.role()='service_role' OR session_user='postgres') THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    -- Exact historical restore of this technology as it was.
    IF EXISTS(SELECT 1 FROM public.radar_change_events WHERE item_id=NEW.id AND "after"=NEW.data) THEN RETURN NEW; END IF;
    -- Import/replace re-inserting a technology that was in Adopt in the snapshot taken this transaction.
    IF EXISTS(SELECT 1 FROM public.radar_snapshots s, jsonb_array_elements(coalesce(s.items,'[]'::jsonb)) e
              WHERE s.created_at = now() AND e->>'id' = NEW.id AND e->>'ring' = 'adopt') THEN RETURN NEW; END IF;
  END IF;
  BEGIN
    req_id := nullif(current_setting('radar.request_id', true), '')::uuid;
  EXCEPTION WHEN others THEN req_id := NULL;
  END;
  SELECT id INTO clr FROM public.adopt_clearances
   WHERE used_at IS NULL AND approved_at > now() - interval '90 days'
     AND approved_by IS DISTINCT FROM uid
     AND public.is_cyber_approver(approved_by)
     AND (item_id = NEW.id OR (req_id IS NOT NULL AND request_id = req_id))
   ORDER BY approved_at DESC LIMIT 1;
  IF clr IS NULL THEN
    RAISE EXCEPTION 'adopt_clearance_required' USING ERRCODE='42501',
      HINT = 'A Cybersecurity approver must clear this technology for Adopt first.';
  END IF;
  UPDATE public.adopt_clearances SET used_at=now(), used_by=uid WHERE id=clr;
  NEW.data := NEW.data || jsonb_build_object('securityStatus','Approved');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.radar_items_adopt_gate() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER radar_items_02_adopt_gate BEFORE INSERT OR UPDATE ON public.radar_items
  FOR EACH ROW EXECUTE FUNCTION public.radar_items_adopt_gate();
