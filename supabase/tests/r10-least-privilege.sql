-- R10: least-privilege table grants for visitors (anon) and signed-in users (authenticated).
-- Grant-only and behaviour-neutral: a privilege is removed only when no access rule could ever
-- allow it. TRUNCATE is always removed because it bypasses row-level rules entirely.
-- Writes through protected database actions run as the owner and are unaffected.
DO $r10$
DECLARE t record; g text; c_cmd text;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
  LOOP
    FOREACH g IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM %I', t.relname, g);
      FOREACH c_cmd IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
        IF NOT EXISTS (
          SELECT 1 FROM pg_policies p
          WHERE p.schemaname = 'public' AND p.tablename = t.relname
            AND p.cmd IN (c_cmd, 'ALL')
            AND (p.roles @> ARRAY[g]::name[] OR p.roles @> ARRAY['public']::name[])
        ) THEN
          EXECUTE format('REVOKE %s ON public.%I FROM %I', c_cmd, t.relname, g);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $r10$;
