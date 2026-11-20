DO $$ DECLARE s text; BEGIN
s := pg_get_functiondef('public.board_apply_decision(uuid,text)'::regprocedure);
s := replace(s,'event_id bigint;', 'event_id bigint; before_event bigint;');
s := replace(s,'result := public.radar_mutate_item', 'SELECT coalesce(max(id),0) INTO before_event FROM public.radar_change_events WHERE item_id=iid; result := public.radar_mutate_item');
s := replace(s,'e.xmin::text=pg_current_xact_id()::text','e.id > before_event');
EXECUTE s; END $$;