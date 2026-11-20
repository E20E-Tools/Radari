-- Governance V2: remove the V1 committee (13 committee_* tables, all empty except one settings row whose
-- values equal the gov_settings defaults), its ~69 functions and the three trigger functions that tied it
-- to requests and webhooks. Run by the owner from the Supabase SQL editor (destructive; needs confirmation).
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'committee\_%' LOOP
    EXECUTE format('DROP TABLE public.%I CASCADE', r.relname);
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND (p.proname LIKE 'committee\_%'
             OR p.proname IN ('request_committee_agenda_sync', 'request_committee_finalize', 'webhook_committee_enqueue')) LOOP
    EXECUTE format('DROP FUNCTION %s CASCADE', r.f);
  END LOOP;
END $$;
