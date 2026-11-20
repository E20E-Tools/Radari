CREATE OR REPLACE FUNCTION public.board_block_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path TO public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'board_decisions' AND TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - array['applied_at','applied_by','change_event_id','citation_id']) = (to_jsonb(OLD) - array['applied_at','applied_by','change_event_id','citation_id'])
     AND OLD.applied_at IS NULL THEN RETURN NEW; END IF;
  -- A citation may be attached once, later, after the decision was applied and an edition published.
  IF TG_TABLE_NAME = 'board_decisions' AND TG_OP = 'UPDATE'
     AND OLD.citation_id IS NULL AND NEW.citation_id IS NOT NULL
     AND (to_jsonb(NEW) - 'citation_id') = (to_jsonb(OLD) - 'citation_id') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'append_only';
END $$;