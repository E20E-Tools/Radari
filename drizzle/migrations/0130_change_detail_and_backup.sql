-- Change log shows before/after values, and a scheduled radar backup that is off until approved.
-- 1) log_radar_change keeps every existing behaviour and adds one line per changed field
--    ("field: old → new", values shortened) to the details of technology and setting edits.
-- 2) radar_scheduled_backup(): service role only; stores a full snapshot (operation
--    'scheduled_backup') and keeps the newest 8 of them. Nothing calls it until a schedule is set.
-- 3) Feature switch scheduled_backup, OFF.

CREATE OR REPLACE FUNCTION public.change_short(_v jsonb)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE
    WHEN _v IS NULL OR _v = 'null'::jsonb THEN '—'
    WHEN jsonb_typeof(_v) = 'string' THEN
      CASE WHEN length(_v #>> '{}') > 80 THEN left(regexp_replace(_v #>> '{}', '\s+', ' ', 'g'), 80) || '…'
           WHEN _v #>> '{}' = '' THEN '—'
           ELSE regexp_replace(_v #>> '{}', '\s+', ' ', 'g') END
    ELSE CASE WHEN length(_v::text) > 80 THEN left(_v::text, 80) || '…' ELSE _v::text END
  END
$$;

CREATE OR REPLACE FUNCTION public.change_lines(_old jsonb, _new jsonb, _skip text[])
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT string_agg(k || ': ' || public.change_short(_old -> k) || ' → ' || public.change_short(_new -> k), E'\n' ORDER BY k)
  FROM (
    SELECT k FROM (
      SELECT jsonb_object_keys(COALESCE(_old, '{}'::jsonb)) AS k
      UNION SELECT jsonb_object_keys(COALESCE(_new, '{}'::jsonb))
    ) keys
    WHERE NOT (k = ANY(_skip)) AND k NOT LIKE '%Ar'
      AND (_old -> k) IS DISTINCT FROM (_new -> k)
    ORDER BY k LIMIT 12
  ) changed
$$;

CREATE OR REPLACE FUNCTION public.log_radar_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _target text;
  _details text;
  _action text := TG_TABLE_NAME || '.' || lower(TG_OP);
  _reason text;
  _diff text;
BEGIN
  SELECT email INTO _email FROM auth.users WHERE id = _uid;
  IF TG_TABLE_NAME = 'radar_items' THEN
    _target := COALESCE((CASE WHEN TG_OP = 'DELETE' THEN OLD.data ELSE NEW.data END)->>'name',
                        CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
    IF TG_OP = 'UPDATE' THEN
      IF OLD.data = NEW.data THEN RETURN NEW; END IF;
      IF OLD.data->>'ring' IS DISTINCT FROM NEW.data->>'ring' THEN
        _action := 'radar_items.ring_move';
        _reason := NULLIF(trim(COALESCE(NEW.data->'history'->-1->>'note', NEW.data->'history'->-1->>'noteAr', '')), '');
        IF jsonb_array_length(COALESCE(NEW.data->'history','[]'::jsonb)) <= jsonb_array_length(COALESCE(OLD.data->'history','[]'::jsonb)) THEN
          _reason := NULL;
        END IF;
        _details := concat_ws(' · ',
          coalesce(OLD.data->>'ring','') || ' → ' || coalesce(NEW.data->>'ring',''),
          CASE WHEN OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN 'quadrant: '||coalesce(OLD.data->>'quadrant','')||' → '||coalesce(NEW.data->>'quadrant','') END,
          'Reason: ' || COALESCE(left(_reason, 300), 'not given'));
        _diff := public.change_lines(OLD.data, NEW.data, ARRAY['history','pos','ring','quadrant','status']);
      ELSE
        _details := CASE WHEN OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN 'quadrant: '||coalesce(OLD.data->>'quadrant','')||' → '||coalesce(NEW.data->>'quadrant','') END;
        _diff := public.change_lines(OLD.data, NEW.data, ARRAY['history','pos','quadrant']);
      END IF;
      _details := left(concat_ws(E'\n', NULLIF(_details, ''), _diff), 1500);
    END IF;
  ELSE
    _target := CASE WHEN TG_OP = 'DELETE' THEN OLD.key ELSE NEW.key END;
    IF TG_OP = 'UPDATE' AND OLD.value = NEW.value THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND jsonb_typeof(OLD.value) = 'object' AND jsonb_typeof(NEW.value) = 'object' THEN
      _details := left(public.change_lines(OLD.value, NEW.value, ARRAY[]::text[]), 1500);
    END IF;
  END IF;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (_uid, _email, _action, _target, NULLIF(_details, ''));
  RETURN COALESCE(NEW, OLD);
END $function$;

REVOKE ALL ON FUNCTION public.change_short(jsonb), public.change_lines(jsonb, jsonb, text[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.radar_scheduled_backup()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE _snap uuid;
BEGIN
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items, categories, settings)
  SELECT NULL, 'scheduled_backup', count(*), COALESCE(jsonb_agg(data ORDER BY sort, updated_at), '[]'::jsonb),
    (SELECT value FROM public.radar_config WHERE key = 'categories'),
    (SELECT value FROM public.radar_config WHERE key = 'settings')
  FROM public.radar_items RETURNING id INTO _snap;
  DELETE FROM public.radar_snapshots WHERE id IN (
    SELECT id FROM public.radar_snapshots WHERE operation = 'scheduled_backup'
    ORDER BY created_at DESC OFFSET 8);
  RETURN _snap;
END $$;
REVOKE ALL ON FUNCTION public.radar_scheduled_backup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.radar_scheduled_backup() TO service_role;

INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any)
VALUES ('scheduled_backup',false,false,ARRAY['backups'],'{}') ON CONFLICT(key) DO NOTHING;
INSERT INTO public.feature_flags(key,enabled,audience,reason)
VALUES ('scheduled_backup',false,'everyone','Weekly radar backup; off until the owner approves a schedule') ON CONFLICT(key) DO NOTHING;
