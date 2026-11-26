-- STAGED: owner review, a disposable-DB rehearsal and separate application approval required (rule root-57).
-- Governance health batch (owner request, Nov 2026):
--   1. Feature switches for the health score, tracked exit plans and radar comparison. All three
--      start OFF. The health score and radar comparison have no tables: the score is derived in
--      `src/lib/health-score.ts` and comparisons are read-only in the browser/server.
--   2. Tracked exit plans: when a technology moves to Hold its owner gets an exit plan with steps,
--      due dates, a replacement technology and a derived percent complete. Tables are SELECT-only
--      for role holders; every write goes through a permission-checked SECURITY DEFINER function and
--      is appended to `exit_plan_events` (append-only, like `review_events`).
--   3. Reminders reuse `notify_users` and the existing adoption delivery hold
--      (`evaluation_reminder_settings.delivery_released`): the job is service-only, feature-gated and
--      sends nothing while delivery is held. Admin previews are read-only.
-- Additive only: no existing table, row, policy or function body is changed.

INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any) VALUES
 ('health_score',false,false,'{}','{}'),
 ('exit_plan_tracking',false,false,ARRAY['reviews'],'{}'),
 ('radar_comparison',false,false,'{}','{}')
ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('health_score',false,'everyone','Derived technology health score (staged, off)'),
 ('exit_plan_tracking',false,'everyone','Tracked exit plans for Hold technologies (staged, off)'),
 ('radar_comparison',false,'admins','Read-only comparison with another radar export (staged, off)')
ON CONFLICT(key) DO NOTHING;

CREATE TABLE public.exit_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 item_id text NOT NULL UNIQUE,
 owner_user_id uuid,
 replacement_id text,
 target_date date,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
 note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
 revision integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid,
 CHECK (replacement_id IS NULL OR replacement_id <> item_id)
);
CREATE TABLE public.exit_plan_steps (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL REFERENCES public.exit_plans(id) ON DELETE CASCADE,
 position integer NOT NULL DEFAULT 0,
 title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
 due_date date,
 done_at timestamptz,
 done_by uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exit_plan_steps_plan ON public.exit_plan_steps(plan_id, position);
CREATE TABLE public.exit_plan_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 plan_id uuid NOT NULL,
 item_id text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('created','reopened','updated','step_added','step_updated',
   'step_done','step_reopened','step_removed','reminder')),
 detail jsonb NOT NULL DEFAULT '{}'::jsonb,
 reason text NOT NULL DEFAULT '',
 actor uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exit_plan_events_plan ON public.exit_plan_events(plan_id, id DESC);
CREATE TRIGGER exit_plan_events_append_only BEFORE UPDATE OR DELETE ON public.exit_plan_events
 FOR EACH ROW EXECUTE FUNCTION public.review_events_append_only();
CREATE TRIGGER exit_plan_events_no_truncate BEFORE TRUNCATE ON public.exit_plan_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.review_events_append_only();

-- Weekly reminder dedupe (service only).
CREATE TABLE public.exit_plan_reminder_runs (
 week text PRIMARY KEY,
 ran_at timestamptz NOT NULL DEFAULT now(),
 result jsonb NOT NULL DEFAULT '{}'
);

REVOKE ALL ON public.exit_plans, public.exit_plan_steps, public.exit_plan_events, public.exit_plan_reminder_runs
 FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.exit_plans, public.exit_plan_steps, public.exit_plan_events TO authenticated;
GRANT ALL ON public.exit_plans, public.exit_plan_steps, public.exit_plan_events, public.exit_plan_reminder_runs TO service_role;
ALTER TABLE public.exit_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exit_plan_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exit_plan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exit_plan_reminder_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY exit_plans_read ON public.exit_plans FOR SELECT TO authenticated
 USING (public.is_role_holder((SELECT auth.uid())) AND public.feature_allowed('exit_plan_tracking',(SELECT auth.uid())));
CREATE POLICY exit_plan_steps_read ON public.exit_plan_steps FOR SELECT TO authenticated
 USING (public.is_role_holder((SELECT auth.uid())) AND public.feature_allowed('exit_plan_tracking',(SELECT auth.uid())));
CREATE POLICY exit_plan_events_read ON public.exit_plan_events FOR SELECT TO authenticated
 USING (public.is_role_holder((SELECT auth.uid())) AND public.feature_allowed('exit_plan_tracking',(SELECT auth.uid())));

-- Who may change a plan: anyone allowed to edit the technology's metadata (admins, quadrant
-- editors, the technology owner) or the plan's own owner.
CREATE FUNCTION public.exit_plan_can_edit(_uid uuid, _plan public.exit_plans) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT _uid IS NOT NULL AND public.is_role_holder(_uid) AND (
   public.technology_metadata_allowed(_uid,_plan.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_plan.item_id))
   OR _plan.owner_user_id = _uid)
$$;
REVOKE ALL ON FUNCTION public.exit_plan_can_edit(uuid,public.exit_plans) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_can_edit(uuid,public.exit_plans) TO service_role;

-- Internal: create (or reopen) the plan for a Hold technology. Owner = stewardship owner, else the
-- technology owner; replacement and target date start from stewardship. Never called by clients.
CREATE FUNCTION public.exit_plan_open_internal(_item text, _actor uuid, _reason text) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE pid uuid; cur public.exit_plans; s public.technology_stewardship; v_owner uuid;
BEGIN
 SELECT * INTO cur FROM public.exit_plans WHERE item_id=_item FOR UPDATE;
 IF FOUND THEN
   IF cur.status <> 'active' THEN
     UPDATE public.exit_plans SET status='active',revision=revision+1,updated_at=now(),updated_by=_actor WHERE id=cur.id;
     INSERT INTO public.exit_plan_events(plan_id,item_id,kind,reason,actor) VALUES(cur.id,_item,'reopened',left(coalesce(_reason,''),1000),_actor);
   END IF;
   RETURN cur.id;
 END IF;
 SELECT * INTO s FROM public.technology_stewardship WHERE item_id=_item;
 v_owner := coalesce(s.owner_user_id,(SELECT owner_id FROM public.technology_access_state WHERE item_id=_item));
 INSERT INTO public.exit_plans(item_id,owner_user_id,replacement_id,target_date,created_by,updated_by)
 VALUES(_item,v_owner,
   CASE WHEN s.replacement_id IS NOT NULL AND s.replacement_id<>_item AND EXISTS(SELECT 1 FROM public.radar_items WHERE id=s.replacement_id) THEN s.replacement_id END,
   s.sunset_date,_actor,_actor)
 RETURNING id INTO pid;
 INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail,reason,actor)
 VALUES(pid,_item,'created',jsonb_build_object('owner_user_id',v_owner),left(coalesce(_reason,''),1000),_actor);
 RETURN pid;
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_open_internal(text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_open_internal(text,uuid,text) TO service_role;

-- Moving a technology to Hold opens its plan (only while the service is on).
CREATE FUNCTION public.radar_items_exit_plan_on_hold() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.data->>'ring' = 'hold'
    AND (TG_OP = 'INSERT' OR OLD.data->>'ring' IS DISTINCT FROM 'hold')
    AND public.feature_enabled('exit_plan_tracking') THEN
   PERFORM public.exit_plan_open_internal(NEW.id, auth.uid(), 'Moved to Hold');
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.radar_items_exit_plan_on_hold() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER radar_items_zz_exit_plan_on_hold AFTER INSERT OR UPDATE OF data ON public.radar_items
 FOR EACH ROW EXECUTE FUNCTION public.radar_items_exit_plan_on_hold();

CREATE FUNCTION public.exit_plan_require(_uid uuid) RETURNS void
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF _uid IS NULL OR NOT public.is_role_holder(_uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('exit_plan_tracking',_uid) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_require(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_require(uuid) TO service_role;

-- Open a plan for a technology already on Hold (e.g. moved before the service was switched on).
CREATE FUNCTION public.exit_plan_open(_item text, _reason text) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid := auth.uid();
BEGIN
 PERFORM public.exit_plan_require(uid);
 IF NOT EXISTS(SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'unknown technology'; END IF;
 IF NOT public.technology_metadata_allowed(uid,_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN
   RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501';
 END IF;
 IF (SELECT data->>'ring' FROM public.radar_items WHERE id=_item) IS DISTINCT FROM 'hold' THEN RAISE EXCEPTION 'not_on_hold'; END IF;
 RETURN public.exit_plan_open_internal(_item,uid,coalesce(nullif(btrim(_reason),''),'Opened manually'));
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_open(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_open(text,text) TO authenticated,service_role;

-- Plan fields: owner, replacement, target date, status, note. Revision-checked (compare and set).
-- Changing the owner or cancelling needs technology edit rights; the plan owner may do the rest.
CREATE FUNCTION public.exit_plan_save(_plan uuid, _p jsonb, _expected_revision integer, _reason text) RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid := auth.uid(); cur public.exit_plans; nxt public.exit_plans; rev integer; meta boolean;
BEGIN
 PERFORM public.exit_plan_require(uid);
 SELECT * INTO cur FROM public.exit_plans WHERE id=_plan FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown plan'; END IF;
 IF NOT public.exit_plan_can_edit(uid,cur) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF cur.revision <> coalesce(_expected_revision,-1) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='40001'; END IF;
 IF jsonb_typeof(coalesce(_p,'null'::jsonb)) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid plan'; END IF;
 meta := public.technology_metadata_allowed(uid,cur.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=cur.item_id));
 nxt := cur;
 IF _p ? 'owner_user_id' THEN nxt.owner_user_id := nullif(_p->>'owner_user_id','')::uuid; END IF;
 IF _p ? 'replacement_id' THEN nxt.replacement_id := nullif(_p->>'replacement_id',''); END IF;
 IF _p ? 'target_date' THEN nxt.target_date := nullif(_p->>'target_date','')::date; END IF;
 IF _p ? 'status' THEN nxt.status := _p->>'status'; END IF;
 IF _p ? 'note' THEN nxt.note := coalesce(_p->>'note',''); END IF;
 IF nxt.status NOT IN ('active','completed','cancelled') THEN RAISE EXCEPTION 'invalid status'; END IF;
 IF length(nxt.note) > 2000 THEN RAISE EXCEPTION 'note too long'; END IF;
 IF nxt.replacement_id IS NOT NULL AND (nxt.replacement_id = cur.item_id OR NOT EXISTS(SELECT 1 FROM public.radar_items WHERE id=nxt.replacement_id)) THEN
   RAISE EXCEPTION 'invalid replacement';
 END IF;
 IF nxt.owner_user_id IS DISTINCT FROM cur.owner_user_id THEN
   IF NOT meta THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
   -- is_role_holder answers only about the caller, so check the new owner's role row directly.
   IF nxt.owner_user_id IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
     WHERE r.user_id=nxt.owner_user_id AND (u.banned_until IS NULL OR u.banned_until<=now())) THEN
     RAISE EXCEPTION 'owner must be a team member';
   END IF;
 END IF;
 IF nxt.status = 'cancelled' AND cur.status <> 'cancelled' THEN
   IF NOT meta THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
   IF length(btrim(coalesce(_reason,''))) < 5 THEN RAISE EXCEPTION 'a reason is required to cancel a plan'; END IF;
 END IF;
 UPDATE public.exit_plans SET owner_user_id=nxt.owner_user_id, replacement_id=nxt.replacement_id,
   target_date=nxt.target_date, status=nxt.status, note=nxt.note, revision=revision+1,
   updated_at=now(), updated_by=uid
 WHERE id=_plan RETURNING revision INTO rev;
 INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail,reason,actor)
 VALUES(_plan,cur.item_id,'updated',
   (SELECT coalesce(jsonb_object_agg(k, jsonb_build_object('from',o.v,'to',n.v)),'{}'::jsonb)
      FROM jsonb_each(to_jsonb(cur)) o(k,v) JOIN jsonb_each(to_jsonb(nxt)) n(k,v) USING(k)
     WHERE k IN ('owner_user_id','replacement_id','target_date','status','note') AND o.v IS DISTINCT FROM n.v),
   left(coalesce(_reason,''),1000),uid);
 RETURN rev;
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_save(uuid,jsonb,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_save(uuid,jsonb,integer,text) TO authenticated,service_role;

-- Steps: add (_step null), edit title/due date, mark done/undone, or remove ({"remove":true}).
-- Each change bumps the plan revision so two editors cannot overwrite each other silently.
CREATE FUNCTION public.exit_plan_step_save(_plan uuid, _step uuid, _p jsonb, _expected_revision integer) RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid := auth.uid(); cur public.exit_plans; st public.exit_plan_steps; sid uuid; rev integer;
 v_kind text; v_title text; v_due date;
BEGIN
 PERFORM public.exit_plan_require(uid);
 SELECT * INTO cur FROM public.exit_plans WHERE id=_plan FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown plan'; END IF;
 IF NOT public.exit_plan_can_edit(uid,cur) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF cur.revision <> coalesce(_expected_revision,-1) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='40001'; END IF;
 IF cur.status <> 'active' THEN RAISE EXCEPTION 'plan is not active'; END IF;
 IF jsonb_typeof(coalesce(_p,'null'::jsonb)) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid step'; END IF;
 IF _step IS NULL THEN
   v_title := btrim(coalesce(_p->>'title',''));
   IF length(v_title) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'step title must be 1 to 200 characters'; END IF;
   IF (SELECT count(*) FROM public.exit_plan_steps WHERE plan_id=_plan) >= 50 THEN RAISE EXCEPTION 'at most 50 steps'; END IF;
   INSERT INTO public.exit_plan_steps(plan_id,position,title,due_date)
   VALUES(_plan,coalesce((SELECT max(position)+1 FROM public.exit_plan_steps WHERE plan_id=_plan),0),v_title,nullif(_p->>'due_date','')::date)
   RETURNING id INTO sid;
   v_kind := 'step_added';
 ELSE
   SELECT * INTO st FROM public.exit_plan_steps WHERE id=_step AND plan_id=_plan FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'unknown step'; END IF;
   sid := _step;
   IF coalesce((_p->>'remove')::boolean,false) THEN
     DELETE FROM public.exit_plan_steps WHERE id=_step;
     v_kind := 'step_removed';
   ELSIF _p ? 'done' THEN
     IF (_p->>'done')::boolean THEN
       UPDATE public.exit_plan_steps SET done_at=coalesce(done_at,now()),done_by=coalesce(done_by,uid) WHERE id=_step;
       v_kind := 'step_done';
     ELSE
       UPDATE public.exit_plan_steps SET done_at=NULL,done_by=NULL WHERE id=_step;
       v_kind := 'step_reopened';
     END IF;
   ELSE
     v_title := CASE WHEN _p ? 'title' THEN btrim(coalesce(_p->>'title','')) ELSE st.title END;
     v_due := CASE WHEN _p ? 'due_date' THEN nullif(_p->>'due_date','')::date ELSE st.due_date END;
     IF length(v_title) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'step title must be 1 to 200 characters'; END IF;
     UPDATE public.exit_plan_steps SET title=v_title, due_date=v_due WHERE id=_step;
     v_kind := 'step_updated';
   END IF;
 END IF;
 UPDATE public.exit_plans SET revision=revision+1,updated_at=now(),updated_by=uid WHERE id=_plan RETURNING revision INTO rev;
 INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail,actor)
 VALUES(_plan,cur.item_id,v_kind,jsonb_build_object('step_id',sid,'before',to_jsonb(st),'change',_p),uid);
 RETURN rev;
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_step_save(uuid,uuid,jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_step_save(uuid,uuid,jsonb,integer) TO authenticated,service_role;

-- One technology's plan with steps, recent history and whether the caller may edit it.
CREATE FUNCTION public.exit_plan_get(_item text) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid := auth.uid(); p public.exit_plans;
BEGIN
 PERFORM public.exit_plan_require(uid);
 SELECT * INTO p FROM public.exit_plans WHERE item_id=_item;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN to_jsonb(p) || jsonb_build_object(
   'owner_label',(SELECT coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email) FROM auth.users u WHERE u.id=p.owner_user_id),
   'can_edit',public.exit_plan_can_edit(uid,p),
   'can_manage',public.technology_metadata_allowed(uid,p.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=p.item_id)),
   'steps',coalesce((SELECT jsonb_agg(to_jsonb(s) - 'plan_id' ORDER BY s.position, s.created_at) FROM public.exit_plan_steps s WHERE s.plan_id=p.id),'[]'::jsonb),
   'events',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'reason',e.reason,'detail',e.detail,'created_at',e.created_at,
       'actor_label',(SELECT coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email) FROM auth.users u WHERE u.id=e.actor)) ORDER BY e.id DESC)
     FROM (SELECT * FROM public.exit_plan_events WHERE plan_id=p.id ORDER BY id DESC LIMIT 50) e),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_get(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_get(text) TO authenticated,service_role;

-- Reminder planner (private): active plans with an owner and an open step due within 7 days or
-- overdue, or a target date already passed.
CREATE FUNCTION public.exit_plan_reminder_plan(_today date) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('planId',x.id,'itemId',x.item_id,'name',x.name,'userId',x.owner_user_id,
   'dueSteps',x.due_steps,'overdueSteps',x.overdue_steps,'targetPassed',x.target_passed) ORDER BY x.item_id),'[]'::jsonb)
 FROM (
   SELECT p.id,p.item_id,coalesce(pub.data->>'name',i.data->>'name',p.item_id) AS name,p.owner_user_id,
     (SELECT count(*) FROM public.exit_plan_steps s WHERE s.plan_id=p.id AND s.done_at IS NULL AND s.due_date BETWEEN _today AND _today+7) AS due_steps,
     (SELECT count(*) FROM public.exit_plan_steps s WHERE s.plan_id=p.id AND s.done_at IS NULL AND s.due_date < _today) AS overdue_steps,
     coalesce(p.target_date < _today,false) AS target_passed
   FROM public.exit_plans p
   JOIN public.radar_items i ON i.id=p.item_id
   LEFT JOIN public.radar_items_public pub ON pub.id=p.item_id
   JOIN auth.users u ON u.id=p.owner_user_id AND (u.banned_until IS NULL OR u.banned_until<=now())
   LEFT JOIN public.notification_preferences pref ON pref.user_id=u.id
   WHERE p.status='active' AND NOT coalesce(pref.unsubscribed_all,false)
     AND public.feature_allowed('exit_plan_tracking',u.id)
 ) x WHERE x.due_steps > 0 OR x.overdue_steps > 0 OR x.target_passed
$$;
REVOKE ALL ON FUNCTION public.exit_plan_reminder_plan(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_reminder_plan(date) TO service_role;

-- Admin preview: read-only even when the service or delivery is off.
CREATE FUNCTION public.exit_plan_reminder_preview() RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 RETURN jsonb_build_object(
   'deliveryReleased',coalesce((SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),false),
   'enabled',public.feature_enabled('exit_plan_tracking'),
   'reminders',public.exit_plan_reminder_plan((now() AT TIME ZONE 'Asia/Riyadh')::date));
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_reminder_preview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_reminder_preview() TO authenticated,service_role;

-- Weekly run (service only). Feature off or delivery held = nothing is sent or recorded.
CREATE FUNCTION public.exit_plan_reminder_run() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; week_key text := to_char(today,'IYYY-"W"IW');
 r jsonb; key text; sent integer := 0; result jsonb; msg text;
BEGIN
 IF NOT public.feature_enabled('exit_plan_tracking') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 IF NOT coalesce((SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),false) THEN
   RETURN jsonb_build_object('skipped','live_delivery_hold');
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('exit-plan:'||week_key));
 IF EXISTS(SELECT 1 FROM public.exit_plan_reminder_runs WHERE week=week_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(public.exit_plan_reminder_plan(today)) LOOP
   key := 'exit-plan:'||week_key||':'||(r->>'planId');
   IF EXISTS(SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
   msg := 'Exit plan for '||(r->>'name')||': '||
     CASE WHEN (r->>'overdueSteps')::int > 0 THEN (r->>'overdueSteps')||' step(s) overdue'
          WHEN (r->>'dueSteps')::int > 0 THEN (r->>'dueSteps')||' step(s) due this week'
          ELSE 'target date has passed' END||'.';
   PERFORM public.notify_users(ARRAY[(r->>'userId')::uuid],key,'team_hold',r->>'itemId',msg,'');
   INSERT INTO public.exit_plan_events(plan_id,item_id,kind,detail)
   VALUES((r->>'planId')::uuid,r->>'itemId','reminder',jsonb_build_object('week',week_key,'due',r->'dueSteps','overdue',r->'overdueSteps','target_passed',r->'targetPassed'));
   sent := sent+1;
 END LOOP;
 result := jsonb_build_object('reminders',sent,'week',week_key);
 INSERT INTO public.exit_plan_reminder_runs(week,result) VALUES(week_key,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.exit_plan_reminder_run() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exit_plan_reminder_run() TO service_role;
