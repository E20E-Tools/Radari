-- STAGED: owner review and separate application approval required (rule root-57).
-- Ticketing connector (Jira Cloud / Azure DevOps) and the chat bot feature switch.
--
-- * Both services are registered OFF by default.
-- * Committee decisions (approved, approved with conditions, rejected, changes requested) and moves
--   to Hold are queued in `ticket_queue` by triggers only while the connector is enabled, its
--   event list includes the event and the `ticketing` service is on. Triggers never block the
--   committee or radar write: a failed enqueue is skipped with a warning.
-- * Delivery is held: `ticket_claim_batch` returns nothing until the owner sets
--   `ticket_connector.delivery_released` (never set from application code), the connector is
--   enabled and its connection test passed.
-- * Credentials are server env secrets only; the table stores non-secret, strictly shaped
--   provider settings (Atlassian Cloud site, Azure DevOps organisation and project).
-- * Every delivery result is written to `admin_activity` (append-only) by `ticket_record_result`.
-- * The chat bot needs no tables: it reads `radar_items_public` with the public key and uses
--   the existing service-only `api_rate_hit_window` limiter.

INSERT INTO public.feature_registry (key, core, default_on, depends_on, depends_on_any) VALUES
  ('ticketing', false, false, '{}', '{}'),
  ('chat_bot', false, false, '{}', '{}')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.ticket_connector (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  provider text CHECK (provider IN ('jira', 'azure_devops')),
  jira_site text CHECK (jira_site ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$'),
  jira_project text CHECK (jira_project ~ '^[A-Z][A-Z0-9_]{1,9}$'),
  jira_issue_type text CHECK (jira_issue_type ~ '^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$'),
  azdo_org text CHECK (azdo_org ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,48}[A-Za-z0-9])?$'),
  azdo_project text CHECK (azdo_project ~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$'),
  azdo_work_item_type text CHECK (azdo_work_item_type ~ '^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$'),
  events text[] NOT NULL DEFAULT ARRAY['committee_approved', 'committee_rejected', 'committee_changes_requested', 'ring_hold']
    CHECK (events <@ ARRAY['committee_approved', 'committee_rejected', 'committee_changes_requested', 'ring_hold']),
  test_status text NOT NULL DEFAULT 'untested' CHECK (test_status IN ('untested', 'ok', 'failed')),
  last_test_at timestamptz,
  last_error text CHECK (char_length(last_error) <= 200),
  delivery_released boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT ticket_connector_enabled_complete CHECK (NOT enabled OR test_status = 'ok' AND (
    (provider = 'jira' AND jira_site IS NOT NULL AND jira_project IS NOT NULL AND jira_issue_type IS NOT NULL) OR
    (provider = 'azure_devops' AND azdo_org IS NOT NULL AND azdo_project IS NOT NULL AND azdo_work_item_type IS NOT NULL)))
);
INSERT INTO public.ticket_connector (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.ticket_queue (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event text NOT NULL CHECK (event IN ('committee_approved', 'committee_rejected', 'committee_changes_requested', 'ring_hold')),
  source_ref text NOT NULL CHECK (char_length(source_ref) BETWEEN 1 AND 80),
  item_id text CHECK (char_length(item_id) <= 200),
  summary jsonb NOT NULL CHECK (jsonb_typeof(summary) = 'object' AND pg_column_size(summary) < 8000),
  provider text CHECK (provider IN ('jira', 'azure_devops')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'failed', 'sent', 'dead', 'discarded')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  next_attempt_at timestamptz,
  claimed_until timestamptz,
  last_error text CHECK (char_length(last_error) <= 200),
  ticket_key text CHECK (char_length(ticket_key) <= 100),
  ticket_url text CHECK (ticket_url ~ '^https://' AND char_length(ticket_url) <= 500),
  ticket_status text CHECK (char_length(ticket_status) <= 60),
  status_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CONSTRAINT ticket_queue_once UNIQUE (event, source_ref)
);
CREATE INDEX ticket_queue_due ON public.ticket_queue (id) WHERE status IN ('pending', 'failed');
CREATE INDEX ticket_queue_item ON public.ticket_queue (item_id) WHERE item_id IS NOT NULL;

-- Browser roles: admins may read; every write goes through the functions below.
ALTER TABLE public.ticket_connector ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ticket_connector, public.ticket_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ticket_connector, public.ticket_queue TO authenticated;
GRANT ALL ON TABLE public.ticket_connector, public.ticket_queue TO service_role;
CREATE POLICY ticket_connector_admin_read ON public.ticket_connector FOR SELECT TO authenticated
  USING (public.is_active_admin((SELECT auth.uid())));
CREATE POLICY ticket_queue_admin_read ON public.ticket_queue FOR SELECT TO authenticated
  USING (public.is_active_admin((SELECT auth.uid())));

-- True while new events of this kind should be queued.
CREATE FUNCTION public.ticket_wants(_event text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT coalesce((SELECT c.enabled AND _event = ANY (c.events) FROM public.ticket_connector c WHERE c.id = 1), false)
     AND public.feature_allowed('ticketing', NULL::uuid)
$$;

CREATE FUNCTION public.ticket_on_gov_decision() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE ev text; it public.gov_items; nm text;
BEGIN
  ev := CASE NEW.outcome
    WHEN 'approved' THEN 'committee_approved'
    WHEN 'approved_with_conditions' THEN 'committee_approved'
    WHEN 'rejected' THEN 'committee_rejected'
    WHEN 'changes_requested' THEN 'committee_changes_requested' END;
  IF ev IS NULL OR NOT public.ticket_wants(ev) THEN RETURN NULL; END IF;
  BEGIN
    SELECT * INTO it FROM public.gov_items WHERE id = NEW.item_id;
    SELECT left(coalesce(r.data->>'name', it.title), 150) INTO nm
      FROM (SELECT 1) one LEFT JOIN public.radar_items r ON r.id = it.technology_id;
    -- Decision text only when the committee marked it public; never votes or people.
    INSERT INTO public.ticket_queue (event, source_ref, item_id, summary)
    VALUES (ev, 'gov_decision:' || NEW.id, nullif(it.technology_id, ''), jsonb_strip_nulls(jsonb_build_object(
      'name', nm,
      'outcome', NEW.outcome,
      'ref', it.ref,
      'proposedRing', nullif(it.proposed_ring, ''),
      'decision', CASE WHEN NEW.is_public THEN left(NEW.decision, 2000) END,
      'conditions', CASE WHEN NEW.is_public AND NEW.outcome = 'approved_with_conditions' THEN left(NEW.conditions, 1000) END,
      'conditionExpires', CASE WHEN NEW.is_public THEN NEW.condition_expires END,
      'decidedAt', NEW.decided_at)))
    ON CONFLICT ON CONSTRAINT ticket_queue_once DO NOTHING;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'ticket enqueue skipped (%)', SQLSTATE;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER ticket_on_gov_decision AFTER INSERT ON public.gov_decisions
  FOR EACH ROW EXECUTE FUNCTION public.ticket_on_gov_decision();

CREATE FUNCTION public.ticket_on_ring_hold() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NEW.after->>'ring' IS DISTINCT FROM 'hold' OR coalesce(NEW.before->>'ring', '') = 'hold'
     OR NEW.operation = 'delete' OR NOT public.ticket_wants('ring_hold') THEN
    RETURN NULL;
  END IF;
  BEGIN
    INSERT INTO public.ticket_queue (event, source_ref, item_id, summary)
    VALUES ('ring_hold', 'change_event:' || NEW.id, NEW.item_id, jsonb_strip_nulls(jsonb_build_object(
      'name', left(coalesce(NEW.after->>'name', NEW.item_id), 150),
      'fromRing', CASE WHEN NEW.before->>'ring' IN ('adopt', 'trial', 'assess') THEN NEW.before->>'ring' END,
      'toRing', 'hold',
      'reason', left(nullif(btrim(coalesce(NEW.reason, '')), ''), 1000),
      'decidedAt', NEW.created_at)))
    ON CONFLICT ON CONSTRAINT ticket_queue_once DO NOTHING;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'ticket enqueue skipped (%)', SQLSTATE;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER ticket_on_ring_hold AFTER INSERT ON public.radar_change_events
  FOR EACH ROW EXECUTE FUNCTION public.ticket_on_ring_hold();

-- Service only: lease due rows. Empty while delivery is held, the connector is off or untested.
CREATE FUNCTION public.ticket_claim_batch(_limit integer DEFAULT 10) RETURNS SETOF public.ticket_queue
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE c public.ticket_connector;
BEGIN
  SELECT * INTO c FROM public.ticket_connector WHERE id = 1;
  IF NOT FOUND OR NOT (c.enabled AND c.delivery_released AND c.test_status = 'ok')
     OR NOT public.feature_allowed('ticketing', NULL::uuid) THEN
    RETURN;
  END IF;
  RETURN QUERY
  UPDATE public.ticket_queue q SET claimed_until = now() + interval '2 minutes', provider = c.provider
  FROM (SELECT t.id FROM public.ticket_queue t
        WHERE t.status IN ('pending', 'failed') AND t.attempts < 5
          AND coalesce(t.next_attempt_at, '-infinity') <= now()
          AND coalesce(t.claimed_until, '-infinity') < now()
        ORDER BY t.id LIMIT least(greatest(coalesce(_limit, 10), 1), 50)
        FOR UPDATE SKIP LOCKED) s
  WHERE q.id = s.id
  RETURNING q.*;
END $$;

-- Service only: store the outcome of one delivery attempt (retries back off; dead after 5) and audit it.
CREATE FUNCTION public.ticket_record_result(_id bigint, _ok boolean, _error text, _key text, _url text,
  _status text, _retry_seconds integer DEFAULT NULL) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE q public.ticket_queue; st text; err text;
BEGIN
  SELECT * INTO q FROM public.ticket_queue WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF q.status IN ('sent', 'dead', 'discarded') THEN RETURN q.status; END IF;
  IF _ok THEN
    st := 'sent';
    UPDATE public.ticket_queue SET status = st, attempts = least(attempts + 1, 5),
      ticket_key = left(nullif(btrim(coalesce(_key, '')), ''), 100),
      ticket_url = CASE WHEN _url ~ '^https://' AND char_length(_url) <= 500 THEN _url END,
      ticket_status = left(nullif(btrim(coalesce(_status, '')), ''), 60),
      sent_at = now(), status_checked_at = now(), last_error = NULL, claimed_until = NULL, next_attempt_at = NULL
    WHERE id = _id;
  ELSE
    err := left(nullif(regexp_replace(coalesce(_error, ''), '[^A-Za-z0-9_:.-]', '', 'g'), ''), 200);
    st := CASE WHEN q.attempts + 1 >= 5 THEN 'dead' ELSE 'failed' END;
    UPDATE public.ticket_queue SET status = st, attempts = q.attempts + 1, last_error = coalesce(err, 'error'),
      claimed_until = NULL,
      next_attempt_at = CASE WHEN st = 'failed' THEN now() + make_interval(secs =>
        greatest(60, least(coalesce(_retry_seconds, (60 * power(2, q.attempts))::int), 86400))) END
    WHERE id = _id;
  END IF;
  PERFORM public.audit_record(NULL, 'ticket.' || st, 'ticket_queue:' || _id,
    CASE WHEN _ok THEN 'success' ELSE 'failed' END,
    q.event || ' ' || coalesce(q.provider, '-') || ' ' || coalesce(left(_key, 100), err, 'error'));
  RETURN st;
END $$;

-- Service only: sent tickets whose status is oldest (at most 90 days old), for the status refresh.
CREATE FUNCTION public.ticket_status_due(_limit integer DEFAULT 20) RETURNS TABLE (id bigint, provider text, ticket_key text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT q.id, q.provider, q.ticket_key FROM public.ticket_queue q
  WHERE q.status = 'sent' AND q.ticket_key IS NOT NULL AND q.sent_at > now() - interval '90 days'
    AND coalesce(q.status_checked_at, '-infinity') < now() - interval '1 hour'
    AND EXISTS (SELECT 1 FROM public.ticket_connector c WHERE c.id = 1 AND c.enabled AND c.delivery_released AND c.provider = q.provider)
  ORDER BY q.status_checked_at NULLS FIRST LIMIT least(greatest(coalesce(_limit, 20), 1), 50)
$$;

CREATE FUNCTION public.ticket_set_status(_id bigint, _status text) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  UPDATE public.ticket_queue SET ticket_status = coalesce(left(nullif(btrim(coalesce(_status, '')), ''), 60), ticket_status),
    status_checked_at = now()
  WHERE id = _id AND status = 'sent'
$$;

-- Service only: the server records a connection test it actually ran (actor = the admin who asked).
CREATE FUNCTION public.ticket_connector_test_result(_actor uuid, _ok boolean, _error text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE err text := left(nullif(regexp_replace(coalesce(_error, ''), '[^A-Za-z0-9_:.-]', '', 'g'), ''), 200);
BEGIN
  IF _actor IS NULL OR NOT public.is_active_admin(_actor) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  UPDATE public.ticket_connector SET test_status = CASE WHEN _ok THEN 'ok' ELSE 'failed' END,
    -- A failing test switches the connector off: it may only run after a passing test.
    enabled = enabled AND _ok,
    last_test_at = now(), last_error = CASE WHEN _ok THEN NULL ELSE coalesce(err, 'error') END,
    updated_at = now(), updated_by = _actor
  WHERE id = 1;
  PERFORM public.audit_record(_actor, 'ticket.connector_test', 'ticket_connector', CASE WHEN _ok THEN 'success' ELSE 'failed' END,
    coalesce(err, 'ok'));
  RETURN CASE WHEN _ok THEN 'ok' ELSE 'failed' END;
END $$;

-- Admin (MFA when required): save non-secret settings. Changing the target resets the test;
-- enabling needs a passing test. `delivery_released` is never changed here.
CREATE FUNCTION public.ticket_connector_save(_p jsonb) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE c public.ticket_connector; n public.ticket_connector; ev text[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key = 'settings'), false)
     AND coalesce(auth.jwt()->>'aal', '') <> 'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_allowed('ticketing', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(_p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_settings'; END IF;
  SELECT * INTO c FROM public.ticket_connector WHERE id = 1 FOR UPDATE;
  n := c;
  n.provider := nullif(_p->>'provider', '');
  n.jira_site := lower(nullif(btrim(coalesce(_p->>'jira_site', '')), ''));
  n.jira_project := upper(nullif(btrim(coalesce(_p->>'jira_project', '')), ''));
  n.jira_issue_type := nullif(btrim(coalesce(_p->>'jira_issue_type', '')), '');
  n.azdo_org := nullif(btrim(coalesce(_p->>'azdo_org', '')), '');
  n.azdo_project := nullif(btrim(coalesce(_p->>'azdo_project', '')), '');
  n.azdo_work_item_type := nullif(btrim(coalesce(_p->>'azdo_work_item_type', '')), '');
  IF jsonb_typeof(_p->'events') = 'array' THEN
    SELECT coalesce(array_agg(DISTINCT e ORDER BY e), '{}') INTO ev FROM jsonb_array_elements_text(_p->'events') e;
    n.events := ev;
  END IF;
  IF (n.provider, n.jira_site, n.jira_project, n.jira_issue_type, n.azdo_org, n.azdo_project, n.azdo_work_item_type)
     IS DISTINCT FROM (c.provider, c.jira_site, c.jira_project, c.jira_issue_type, c.azdo_org, c.azdo_project, c.azdo_work_item_type) THEN
    n.test_status := 'untested'; n.last_test_at := NULL; n.last_error := NULL;
  END IF;
  n.enabled := coalesce((_p->>'enabled')::boolean, false);
  IF n.enabled AND n.test_status <> 'ok' THEN RAISE EXCEPTION 'test_required'; END IF;
  UPDATE public.ticket_connector SET provider = n.provider, jira_site = n.jira_site, jira_project = n.jira_project,
    jira_issue_type = n.jira_issue_type, azdo_org = n.azdo_org, azdo_project = n.azdo_project,
    azdo_work_item_type = n.azdo_work_item_type, events = n.events, enabled = n.enabled,
    test_status = n.test_status, last_test_at = n.last_test_at, last_error = n.last_error,
    updated_at = now(), updated_by = auth.uid()
  WHERE id = 1;
  PERFORM public.audit_record(auth.uid(), 'ticket.connector_save', 'ticket_connector', 'success',
    coalesce(n.provider, 'none') || ' enabled=' || n.enabled || ' events=' || array_to_string(n.events, ','));
  RETURN (SELECT to_jsonb(t) - 'updated_by' FROM public.ticket_connector t WHERE id = 1);
END $$;

-- Admin: put a dead or failed ticket back in the queue, or discard a queued one.
CREATE FUNCTION public.ticket_retry(_id bigint) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_allowed('ticketing', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
  UPDATE public.ticket_queue SET status = 'pending', attempts = 0, next_attempt_at = NULL, claimed_until = NULL, last_error = NULL
  WHERE id = _id AND status IN ('dead', 'failed');
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM public.audit_record(auth.uid(), 'ticket.retry', 'ticket_queue:' || _id, 'success', 'rows=' || n);
  RETURN n > 0;
END $$;

CREATE FUNCTION public.ticket_discard(_id bigint) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_allowed('ticketing', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
  UPDATE public.ticket_queue SET status = 'discarded', claimed_until = NULL, next_attempt_at = NULL
  WHERE id = _id AND status IN ('pending', 'failed', 'dead');
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM public.audit_record(auth.uid(), 'ticket.discard', 'ticket_queue:' || _id, 'success', 'rows=' || n);
  RETURN n > 0;
END $$;

-- Function EXECUTE is private by default; internal helpers are service_role only.
REVOKE ALL ON FUNCTION public.ticket_wants(text), public.ticket_on_gov_decision(), public.ticket_on_ring_hold(),
  public.ticket_claim_batch(integer), public.ticket_record_result(bigint, boolean, text, text, text, text, integer),
  public.ticket_status_due(integer), public.ticket_set_status(bigint, text),
  public.ticket_connector_test_result(uuid, boolean, text), public.ticket_connector_save(jsonb),
  public.ticket_retry(bigint), public.ticket_discard(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_claim_batch(integer), public.ticket_record_result(bigint, boolean, text, text, text, text, integer),
  public.ticket_status_due(integer), public.ticket_set_status(bigint, text),
  public.ticket_connector_test_result(uuid, boolean, text), public.ticket_wants(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ticket_connector_save(jsonb), public.ticket_retry(bigint), public.ticket_discard(bigint)
  TO authenticated, service_role;

-- Owner activation (manual, after review), for reference only:
--   UPDATE public.ticket_connector SET delivery_released = true WHERE id = 1;
