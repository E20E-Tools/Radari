-- AI report and dashboard builder (staged 2026-11-27; NOT applied to hosted, awaiting owner approval).
--
-- Two switches, both installed OFF and depending on the AI master switch:
--   ai_report_builder     ask for a report in plain language on the Reports screen (admins)
--   ai_dashboard_builder  ask for dashboard tiles/charts, preview them, pin them to your dashboard
--
-- The AI never writes SQL or code. It returns a declarative view spec (allow-listed sources,
-- fields, filters, groupings and chart types, src/lib/ai-view-spec.ts) that the server validates
-- and runs over the rows the caller's own session can read. Every AI call goes through the
-- existing budgeted runner (ai_begin / ai_finish_observed, daily limit, abuse guards).
--
-- New table ai_dashboard_panels stores pinned dashboard specs (never results). It follows the
-- saved_views sharing pattern: owner-only, admins may share a panel with role holders.
-- Additive only: no existing table, row, policy or function body is changed. Idempotent.

INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any) VALUES
 ('ai_report_builder',false,false,ARRAY['ai'],'{}'),
 ('ai_dashboard_builder',false,false,ARRAY['ai'],'{}')
ON CONFLICT(key) DO NOTHING;

INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('ai_report_builder',false,'admins','AI report builder (staged, off)'),
 ('ai_dashboard_builder',false,'signed_in','AI dashboard builder (staged, off)')
ON CONFLICT(key) DO NOTHING;

-- Structural check of a stored spec; the full allow-list check runs in the server on every read.
CREATE OR REPLACE FUNCTION public.ai_view_spec_ok(_s jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT coalesce(
    jsonb_typeof(_s) = 'object'
    AND _s->>'version' = '1'
    AND _s->>'kind' = 'dashboard'
    AND jsonb_typeof(_s->'blocks') = 'array'
    AND jsonb_array_length(_s->'blocks') BETWEEN 1 AND 6
    AND pg_column_size(_s) < 16000, false)
$$;

CREATE TABLE IF NOT EXISTS public.ai_dashboard_panels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL CONSTRAINT ai_dashboard_panels_title_check CHECK (char_length(title) BETWEEN 1 AND 120),
  spec jsonb NOT NULL CONSTRAINT ai_dashboard_panels_spec_check CHECK (public.ai_view_spec_ok(spec)),
  pinned boolean NOT NULL DEFAULT true,
  shared boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0 CONSTRAINT ai_dashboard_panels_position_check CHECK (position BETWEEN 0 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_dashboard_panels_owner_idx ON public.ai_dashboard_panels (owner_id);
ALTER TABLE public.ai_dashboard_panels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_dashboard_panels FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_dashboard_panels TO authenticated;
GRANT ALL ON TABLE public.ai_dashboard_panels TO service_role;

-- Owner and creation time never change; updated_at follows every edit.
CREATE OR REPLACE FUNCTION public.ai_dashboard_panels_touch() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  NEW.owner_id := OLD.owner_id;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- At most 24 saved panels per person (serialised per owner so parallel saves cannot pass it).
CREATE OR REPLACE FUNCTION public.ai_dashboard_panels_limit() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_dashboard_panels:' || NEW.owner_id::text));
  IF (SELECT count(*) FROM public.ai_dashboard_panels WHERE owner_id = NEW.owner_id) >= 24 THEN
    RAISE EXCEPTION 'panel_limit' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

-- Shared panels are visible to every role holder, so changes to them are audited.
CREATE OR REPLACE FUNCTION public.ai_dashboard_panels_audit() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF (TG_OP = 'DELETE' AND OLD.shared) OR (TG_OP <> 'DELETE' AND (NEW.shared OR (TG_OP = 'UPDATE' AND OLD.shared))) THEN
    INSERT INTO public.admin_activity(user_id, action, target, details, source, outcome, trusted)
    VALUES (auth.uid(), 'shared_ai_panel.' || lower(TG_OP), COALESCE(NEW.title, OLD.title), '', 'database', 'success', true);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

REVOKE ALL ON FUNCTION public.ai_dashboard_panels_touch() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ai_dashboard_panels_limit() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ai_dashboard_panels_audit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_dashboard_panels_touch() TO service_role;
GRANT ALL ON FUNCTION public.ai_dashboard_panels_limit() TO service_role;
GRANT ALL ON FUNCTION public.ai_dashboard_panels_audit() TO service_role;

DROP TRIGGER IF EXISTS ai_dashboard_panels_feature_write ON public.ai_dashboard_panels;
CREATE TRIGGER ai_dashboard_panels_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.ai_dashboard_panels
  FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('ai_dashboard_builder');
DROP TRIGGER IF EXISTS ai_dashboard_panels_touch ON public.ai_dashboard_panels;
CREATE TRIGGER ai_dashboard_panels_touch BEFORE UPDATE ON public.ai_dashboard_panels
  FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panels_touch();
DROP TRIGGER IF EXISTS ai_dashboard_panels_limit ON public.ai_dashboard_panels;
CREATE TRIGGER ai_dashboard_panels_limit BEFORE INSERT ON public.ai_dashboard_panels
  FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panels_limit();
DROP TRIGGER IF EXISTS ai_dashboard_panels_audit ON public.ai_dashboard_panels;
CREATE TRIGGER ai_dashboard_panels_audit AFTER INSERT OR DELETE OR UPDATE ON public.ai_dashboard_panels
  FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panels_audit();

-- Same rules as saved_views: your own panels, plus admin-shared panels for role holders.
DROP POLICY IF EXISTS "Read own or shared AI panels" ON public.ai_dashboard_panels;
CREATE POLICY "Read own or shared AI panels" ON public.ai_dashboard_panels FOR SELECT TO authenticated
  USING (((owner_id = (SELECT auth.uid())) AND public.is_not_suspended((SELECT auth.uid())))
         OR (shared AND public.is_role_holder((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Create own AI panels; only admins share" ON public.ai_dashboard_panels;
CREATE POLICY "Create own AI panels; only admins share" ON public.ai_dashboard_panels FOR INSERT TO authenticated
  WITH CHECK ((owner_id = (SELECT auth.uid())) AND public.is_not_suspended((SELECT auth.uid()))
              AND ((NOT shared) OR public.is_active_admin((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Edit own AI panels or admins edit shared" ON public.ai_dashboard_panels;
CREATE POLICY "Edit own AI panels or admins edit shared" ON public.ai_dashboard_panels FOR UPDATE TO authenticated
  USING (((owner_id = (SELECT auth.uid())) AND public.is_not_suspended((SELECT auth.uid())))
         OR (shared AND public.is_active_admin((SELECT auth.uid()))))
  WITH CHECK (((owner_id = (SELECT auth.uid())) OR public.is_active_admin((SELECT auth.uid())))
              AND ((NOT shared) OR public.is_active_admin((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Delete own AI panels or admins delete shared" ON public.ai_dashboard_panels;
CREATE POLICY "Delete own AI panels or admins delete shared" ON public.ai_dashboard_panels FOR DELETE TO authenticated
  USING (((owner_id = (SELECT auth.uid())) AND public.is_not_suspended((SELECT auth.uid())))
         OR (shared AND public.is_active_admin((SELECT auth.uid()))));
