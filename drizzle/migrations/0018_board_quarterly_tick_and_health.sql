CREATE OR REPLACE FUNCTION public.board_quarterly_tick(_today date DEFAULT current_date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp AS $$
DECLARE ny int; nq int; created int := 0; collected int := 0; packs int := 0; minutes int := 0; overdue int := 0;
  m record; ids uuid[]; sec uuid[];
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  -- 1. In the last month of a quarter, ensure next quarter's meeting exists as a draft.
  IF extract(month FROM _today)::int IN (3,6,9,12) THEN
    nq := extract(month FROM _today)::int / 3 + 1; ny := extract(year FROM _today)::int;
    IF nq = 5 THEN nq := 1; ny := ny + 1; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.board_meetings WHERE year=ny AND quarter=nq) THEN
      INSERT INTO public.board_meetings(year, quarter, sequence, title_en, title_ar, status)
      VALUES (ny, nq, 1, format('Q%s %s Board review', nq, ny), format('مراجعة المجلس للربع %s %s', nq, ny), 'draft');
      INSERT INTO public.board_events(action, target, details) VALUES ('auto_create_meeting', format('Q%s-%s', nq, ny), '{}');
      created := 1;
    END IF;
  END IF;
  SELECT array_agg(user_id) INTO ids FROM public.board_members WHERE active AND user_id IS NOT NULL;
  SELECT array_agg(user_id) INTO sec FROM public.board_members WHERE active AND user_id IS NOT NULL AND board_role='secretary';
  FOR m IN SELECT * FROM public.board_meetings WHERE meeting_date IS NOT NULL AND locked_at IS NULL AND status <> 'cancelled' LOOP
    -- 2. 21 days before: collect candidates once.
    IF m.status IN ('draft','agenda_ready') AND m.meeting_date::date - _today <= 21 AND m.meeting_date::date >= _today
       AND NOT EXISTS (SELECT 1 FROM public.board_events WHERE meeting_id=m.id AND action='auto_collect') THEN
      PERFORM public.board_collect_candidates(m.id);
      INSERT INTO public.board_events(meeting_id, action, target, details) VALUES (m.id, 'auto_collect', m.id::text, '{}');
      collected := collected + 1;
    END IF;
    -- 3. 7 days before and pack not sent: remind members.
    IF m.status IN ('draft','agenda_ready') AND m.meeting_date::date - _today BETWEEN 0 AND 7 AND ids IS NOT NULL THEN
      PERFORM public.notify_users(ids, 'board-pack-reminder:' || m.id, 'board', NULL,
        format('Board meeting Q%s %s is in %s days and the pack is not sent yet', m.quarter, m.year, m.meeting_date::date - _today),
        format('اجتماع المجلس للربع %s %s بعد %s أيام ولم تُرسل الحزمة بعد', m.quarter, m.year, m.meeting_date::date - _today));
      packs := packs + 1;
    END IF;
    -- 4. 3 days after and minutes still draft: remind secretary.
    IF m.status IN ('in_session','minutes_draft') AND _today - m.meeting_date::date >= 3 AND sec IS NOT NULL THEN
      PERFORM public.notify_users(sec, 'board-minutes-reminder:' || m.id, 'board', NULL,
        format('Minutes for board meeting Q%s %s are still a draft', m.quarter, m.year),
        format('محضر اجتماع المجلس للربع %s %s ما زال مسودة', m.quarter, m.year));
      minutes := minutes + 1;
    END IF;
  END LOOP;
  -- 5. Mark overdue actions.
  UPDATE public.board_actions SET status='overdue', updated_at=now()
   WHERE status IN ('open','in_progress') AND due_date IS NOT NULL AND due_date < _today;
  GET DIAGNOSTICS overdue = ROW_COUNT;
  RETURN jsonb_build_object('created', created, 'collected', collected, 'pack_reminders', packs, 'minutes_reminders', minutes, 'overdue_marked', overdue);
END $$;
REVOKE ALL ON FUNCTION public.board_quarterly_tick(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.board_quarterly_tick(date) TO service_role;

CREATE OR REPLACE FUNCTION public.board_health() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp AS $$
BEGIN
  IF NOT (public.is_active_admin(auth.uid()) OR public.can_view_board(auth.uid())) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'next_meeting', (SELECT meeting_date FROM public.board_meetings WHERE meeting_date >= now() AND status NOT IN ('cancelled','closed') ORDER BY meeting_date LIMIT 1),
    'unapplied_old', (SELECT count(*) FROM public.board_decisions d JOIN public.board_agenda_items g ON g.id=d.agenda_item_id
       WHERE d.decision IN ('approved','approved_with_conditions') AND d.applied_at IS NULL AND g.kind IN ('add','move','remove')
         AND d.decided_at < now() - interval '14 days' AND NOT EXISTS (SELECT 1 FROM public.board_decisions s WHERE s.supersedes_id=d.id)),
    'minutes_awaiting', (SELECT count(*) FROM public.board_meetings WHERE status='minutes_draft' AND minutes_approved_by_secretary IS NOT NULL),
    'overdue_actions', (SELECT count(*) FROM public.board_actions WHERE status='overdue' OR (due_date < current_date AND status IN ('open','in_progress'))));
END $$;
REVOKE ALL ON FUNCTION public.board_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_health() TO authenticated, service_role;