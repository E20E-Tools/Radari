-- Per-person pins for shared AI dashboard panels (review 2026-11-27 L5). Staged 2026-11-27; NOT
-- applied to hosted, awaiting owner approval (root-57: move into Drizzle history byte-for-byte when
-- applied).
--
-- Before: `ai_dashboard_panels.pinned` lives on the panel row, so for a panel an admin shared with
-- role holders the pin was global: the admin unpinning it hid it for everyone, and nobody else could
-- pin or unpin it (RLS), getting "The panel could not be changed."
--
-- After: each person's choice for a shared panel is a row here (one per person and panel). Private
-- panels keep using `ai_dashboard_panels.pinned` as before. For a shared panel the row's own
-- `pinned` is only the default for people who have not chosen. Rows are the person's own: read,
-- write and delete need user_id = auth.uid(), and a pin can only point at a shared panel the person
-- can already see (the panel table's RLS applies inside the check). Writes follow the
-- `ai_dashboard_builder` switch like the panels. A pin goes away with its panel (cascade).
-- Additive only: no existing table, row, policy or function changes. Idempotent.

CREATE TABLE IF NOT EXISTS public.ai_dashboard_panel_pins (
  panel_id uuid NOT NULL REFERENCES public.ai_dashboard_panels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  pinned boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (panel_id, user_id)
);
CREATE INDEX IF NOT EXISTS ai_dashboard_panel_pins_user_idx ON public.ai_dashboard_panel_pins (user_id);
ALTER TABLE public.ai_dashboard_panel_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_dashboard_panel_pins FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_dashboard_panel_pins TO authenticated;
GRANT ALL ON TABLE public.ai_dashboard_panel_pins TO service_role;

-- The person and panel of a pin never change; updated_at follows every edit.
CREATE OR REPLACE FUNCTION public.ai_dashboard_panel_pins_touch() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  NEW.user_id := OLD.user_id;
  NEW.panel_id := OLD.panel_id;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ai_dashboard_panel_pins_touch() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ai_dashboard_panel_pins_touch() TO service_role;

DROP TRIGGER IF EXISTS ai_dashboard_panel_pins_feature_write ON public.ai_dashboard_panel_pins;
CREATE TRIGGER ai_dashboard_panel_pins_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.ai_dashboard_panel_pins
  FOR EACH ROW EXECUTE FUNCTION public.feature_table_write_gate('ai_dashboard_builder');
DROP TRIGGER IF EXISTS ai_dashboard_panel_pins_touch ON public.ai_dashboard_panel_pins;
CREATE TRIGGER ai_dashboard_panel_pins_touch BEFORE UPDATE ON public.ai_dashboard_panel_pins
  FOR EACH ROW EXECUTE FUNCTION public.ai_dashboard_panel_pins_touch();

DROP POLICY IF EXISTS "Read own panel pins" ON public.ai_dashboard_panel_pins;
CREATE POLICY "Read own panel pins" ON public.ai_dashboard_panel_pins FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Pin shared panels you can see" ON public.ai_dashboard_panel_pins;
CREATE POLICY "Pin shared panels you can see" ON public.ai_dashboard_panel_pins FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.is_not_suspended((SELECT auth.uid()))
              AND EXISTS (SELECT 1 FROM public.ai_dashboard_panels p WHERE p.id = panel_id AND p.shared));
DROP POLICY IF EXISTS "Change own panel pins" ON public.ai_dashboard_panel_pins;
CREATE POLICY "Change own panel pins" ON public.ai_dashboard_panel_pins FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.is_not_suspended((SELECT auth.uid())))
  WITH CHECK (user_id = (SELECT auth.uid())
              AND EXISTS (SELECT 1 FROM public.ai_dashboard_panels p WHERE p.id = panel_id AND p.shared));
DROP POLICY IF EXISTS "Remove own panel pins" ON public.ai_dashboard_panel_pins;
CREATE POLICY "Remove own panel pins" ON public.ai_dashboard_panel_pins FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
