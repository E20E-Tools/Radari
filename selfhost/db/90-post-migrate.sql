-- Tech Radar self-hosted: runs as the database owner after every migration run (idempotent).
-- :app_role is the login role the app server uses (psql-style variable replaced by migrate.mjs).

-- The app's login role takes on the request roles per transaction (SET LOCAL ROLE).
GRANT anon, authenticated, service_role TO :app_role;
GRANT USAGE ON SCHEMA selfhost TO :app_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA selfhost TO :app_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA selfhost TO :app_role;
-- Sign-in tables: only the app's own auth service (as the login role) writes them.
GRANT USAGE ON SCHEMA auth TO :app_role;
GRANT USAGE ON SCHEMA extensions, storage TO :app_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA extensions TO :app_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth TO :app_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA storage TO :app_role;
-- The hosted platform let service_role read the sign-in tables; server functions rely on that.
GRANT SELECT ON ALL TABLES IN SCHEMA auth TO service_role;
GRANT DELETE ON auth.sessions TO service_role;

-- Buckets the app uploads to (private; limits as on the hosted project).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
 ('request-attachments', 'request-attachments', false, 10485760, ARRAY['application/pdf','image/png','image/jpeg','image/webp','image/gif','text/plain','text/csv','application/vnd.ms-excel','application/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation']),
 ('branding', 'branding', false, 1048576, ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO NOTHING;

-- File policies that live outside the public schema snapshot. Created only when missing,
-- so an upstream migration that redefines them wins.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
                 AND policyname='Request participants read attachments') THEN
    CREATE POLICY "Request participants read attachments" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'request-attachments' AND public.can_access_request_path(auth.uid(), name));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
                 AND policyname='Request participants delete attachments') THEN
    CREATE POLICY "Request participants delete attachments" ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'request-attachments' AND public.can_access_request_path(auth.uid(), name));
  END IF;
END $$;

-- First-admin trigger on the sign-in table (lives outside the public snapshot).
DO $$ BEGIN
  IF to_regprocedure('public.handle_first_admin()') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_auth_user_created_role') THEN
    CREATE TRIGGER on_auth_user_created_role AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.handle_first_admin();
  END IF;
END $$;

-- Realtime: the tables the app listens to; a row change sends only its key, and the app server
-- reads the row again as each subscriber, so row-level security decides what they receive.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['feature_flags','notifications','radar_items','radar_items_public','radar_config'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION selfhost.notify_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rec jsonb := to_jsonb(coalesce(NEW, OLD));
  key jsonb := '{}';
  c text;
BEGIN
  FOREACH c IN ARRAY TG_ARGV LOOP key := key || jsonb_build_object(c, rec -> c); END LOOP;
  PERFORM pg_notify('selfhost_realtime', jsonb_build_object(
    'schema', TG_TABLE_SCHEMA, 'table', TG_TABLE_NAME, 'type', TG_OP, 'key', key,
    'at', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text);
  RETURN NULL;
END $$;

DO $$ DECLARE r record; pk text; BEGIN
  FOR r IN SELECT schemaname, tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' LOOP
    SELECT string_agg(quote_literal(a.attname), ',' ORDER BY a.attnum) INTO pk
      FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
     WHERE i.indrelid = format('%I.%I', r.schemaname, r.tablename)::regclass AND i.indisprimary;
    IF pk IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS selfhost_realtime ON %I.%I', r.schemaname, r.tablename);
    EXECUTE format('CREATE TRIGGER selfhost_realtime AFTER INSERT OR UPDATE OR DELETE ON %I.%I '
                   'FOR EACH ROW EXECUTE FUNCTION selfhost.notify_change(%s)', r.schemaname, r.tablename, pk);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- operations (admin panel)
-- Requests the admin panel makes; the backup service (its own container) carries them out,
-- so the app never needs access to the container engine.
CREATE TABLE IF NOT EXISTS selfhost.backups (
  id bigserial PRIMARY KEY,
  file text NOT NULL UNIQUE,
  bytes bigint,
  sha256 text,
  kind text NOT NULL DEFAULT 'daily',     -- daily | manual | pre-update | pre-restore | uploaded
  status text NOT NULL DEFAULT 'ok',      -- ok | failed | deleted
  restore_test text,                      -- null | passed | failed
  restore_tested_at timestamptz,
  offsite_status text,                    -- null | copied | failed
  offsite_at timestamptz,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS selfhost.tasks (
  id bigserial PRIMARY KEY,
  kind text NOT NULL,                     -- backup | restore | restore-test | delete | offsite-copy | renew-certificate
  arg text,
  status text NOT NULL DEFAULT 'queued',  -- queued | running | done | failed
  detail text,
  requested_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS tasks_queued_idx ON selfhost.tasks (status, id);
CREATE TABLE IF NOT EXISTS selfhost.rate_limits (
  bucket text PRIMARY KEY,
  hits int NOT NULL,
  window_start timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS selfhost.alerts_sent (
  kind text PRIMARY KEY,
  sent_at timestamptz NOT NULL
);
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA selfhost TO :app_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA selfhost TO :app_role;
REVOKE ALL ON SCHEMA selfhost FROM anon, authenticated, service_role, PUBLIC;

-- Settings singleton that the snapshot's seed statement cannot recreate (its source table was
-- removed later); the app reads it with a default but saves with UPDATE, so the row must exist.
DO $$ BEGIN
  IF to_regclass('public.ai_user_limits') IS NOT NULL THEN
    INSERT INTO public.ai_user_limits(id) VALUES (true) ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- Managed databases whose owner cannot grant BYPASSRLS (see 00-bootstrap.sql): service_role gets
-- the same effect from a permissive allow-all policy on every table with row-level security,
-- including tables added by later migrations (this file runs after every migration run).
DO $$
DECLARE t record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND NOT rolbypassrls) THEN
    FOR t IN
      SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind IN ('r', 'p') AND c.relrowsecurity
         AND n.nspname NOT IN ('pg_catalog', 'information_schema')
         AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = n.nspname
                         AND p.tablename = c.relname AND p.policyname = 'selfhost service_role bypass')
    LOOP
      EXECUTE format('CREATE POLICY "selfhost service_role bypass" ON %I.%I AS PERMISSIVE FOR ALL TO service_role USING (true) WITH CHECK (true)', t.nspname, t.relname);
    END LOOP;
  END IF;
END $$;
