DO $$
DECLARE
  t text;
  n bigint;
  f record;
BEGIN
  -- Safety guard: abort if any board table still holds rows
  FOREACH t IN ARRAY ARRAY['board_actions','board_agenda_items','board_attendance','board_decision_summaries','board_decisions','board_directions','board_events','board_meetings','board_members'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
      IF n > 0 THEN
        RAISE EXCEPTION 'Aborting: public.% still has % rows', t, n;
      END IF;
    END IF;
  END LOOP;

  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
    WHERE ns.nspname = 'public'
      AND (p.proname LIKE 'board\_%' OR p.proname LIKE '\_board\_%'
           OR p.proname IN ('can_view_board','is_board_member','is_board_secretary','request_set_board_required'))
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', f.sig);
  END LOOP;
END $$;

DROP TABLE IF EXISTS public.board_decision_summaries CASCADE;
DROP TABLE IF EXISTS public.board_actions CASCADE;
DROP TABLE IF EXISTS public.board_directions CASCADE;
DROP TABLE IF EXISTS public.board_decisions CASCADE;
DROP TABLE IF EXISTS public.board_attendance CASCADE;
DROP TABLE IF EXISTS public.board_agenda_items CASCADE;
DROP TABLE IF EXISTS public.board_events CASCADE;
DROP TABLE IF EXISTS public.board_meetings CASCADE;
DROP TABLE IF EXISTS public.board_members CASCADE;