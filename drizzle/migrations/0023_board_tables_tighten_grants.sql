DO $$ DECLARE t text; BEGIN
FOREACH t IN ARRAY ARRAY['board_actions','board_agenda_items','board_attendance','board_decisions','board_directions','board_events','board_meetings','board_members'] LOOP
  EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM authenticated', t);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
END LOOP; END $$;