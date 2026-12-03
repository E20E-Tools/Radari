-- Architecture snapshots (Settings > System health > Architecture & diagrams), adopted from
-- upstream's staged supabase/pending/0167_architecture_snapshots.sql before upstream applies it.
-- Same table, policy, grants and functions; written so it can run again, also after upstream's own
-- migration created them (selfhost/db/adopted.json records that migration instead of running it).
-- Names and counts only, never row contents or secret values. Admins read through RLS; only the
-- service role writes and reads the catalog. The newest 24 snapshots are kept.

CREATE TABLE IF NOT EXISTS public.architecture_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('first_run', 'manual', 'monthly')),
  deployment_id text NOT NULL CHECK (length(deployment_id) BETWEEN 1 AND 200),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) < 500000)
);

-- One first-run snapshot per deployment, even when two requests race.
CREATE UNIQUE INDEX IF NOT EXISTS architecture_snapshots_first_run
  ON public.architecture_snapshots (deployment_id) WHERE source = 'first_run';
CREATE INDEX IF NOT EXISTS architecture_snapshots_created
  ON public.architecture_snapshots (created_at DESC);
CREATE INDEX IF NOT EXISTS architecture_snapshots_manual_by
  ON public.architecture_snapshots (created_by, created_at) WHERE source = 'manual';

ALTER TABLE public.architecture_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read architecture snapshots" ON public.architecture_snapshots;
CREATE POLICY "Admins read architecture snapshots" ON public.architecture_snapshots
  FOR SELECT TO authenticated USING (public.is_active_admin((SELECT auth.uid() AS uid)));
REVOKE ALL ON public.architecture_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.architecture_snapshots TO authenticated;
GRANT ALL ON public.architecture_snapshots TO service_role;

CREATE OR REPLACE FUNCTION public.architecture_snapshots_keep_newest() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $$
BEGIN
  DELETE FROM public.architecture_snapshots
  WHERE id IN (
    SELECT id FROM public.architecture_snapshots ORDER BY created_at DESC, id DESC OFFSET 24
  );
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.architecture_snapshots_keep_newest() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER architecture_snapshots_keep_newest
  AFTER INSERT ON public.architecture_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION public.architecture_snapshots_keep_newest();

-- Catalog read for the snapshot (pg_catalog only): service role only.
CREATE OR REPLACE FUNCTION public.architecture_catalog() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'pg_catalog', 'public', 'pg_temp'
  AS $$
  SELECT jsonb_build_object(
    'postgres', current_setting('server_version'),
    'tables', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'schema', n.nspname, 'name', c.relname,
               'rows', GREATEST(c.reltuples, 0)::bigint) ORDER BY n.nspname, c.relname)
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'auth', 'storage')
    ), '[]'::jsonb),
    'foreign_keys', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'from', fn.nspname || '.' || fc.relname,
               'columns', (SELECT jsonb_agg(a.attname ORDER BY k.ord)
                           FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                           JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum),
               'to', tn.nspname || '.' || tc.relname,
               'on_delete', CASE con.confdeltype WHEN 'c' THEN 'cascade' WHEN 'n' THEN 'set null'
                              WHEN 'r' THEN 'restrict' WHEN 'd' THEN 'set default' ELSE 'no action' END)
             ORDER BY fn.nspname, fc.relname, con.conname)
      FROM pg_constraint con
      JOIN pg_class fc ON fc.oid = con.conrelid JOIN pg_namespace fn ON fn.oid = fc.relnamespace
      JOIN pg_class tc ON tc.oid = con.confrelid JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      WHERE con.contype = 'f' AND fn.nspname IN ('public', 'auth', 'storage')
    ), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.architecture_catalog() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.architecture_catalog() TO service_role;
