CREATE TABLE public.demo_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  note text NOT NULL DEFAULT '',
  item_count integer NOT NULL DEFAULT 0,
  data jsonb NOT NULL
);
GRANT SELECT ON public.demo_snapshots TO authenticated;
GRANT ALL ON public.demo_snapshots TO service_role;
ALTER TABLE public.demo_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY demo_snapshots_admin_read ON public.demo_snapshots FOR SELECT TO authenticated
  USING (public.is_active_admin(auth.uid()));

-- Builds the demo copy: technologies with details, categories, display settings,
-- owners/reviews/relations. Personal account ids and security settings are left out.
CREATE OR REPLACE FUNCTION public.demo_snapshot_build()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'format', 'e20e-radar-demo', 'version', 1, 'generated_at', now(),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'sort', sort, 'data', data) ORDER BY sort, id) FROM radar_items), '[]'::jsonb),
    'categories', coalesce((SELECT value FROM radar_config WHERE key='categories'), '[]'::jsonb),
    'settings', coalesce((SELECT value - 'requireAdminMfa' FROM radar_config WHERE key='settings'), '{}'::jsonb),
    'stewardship', coalesce((SELECT jsonb_agg(to_jsonb(s) - 'owner_user_id' - 'updated_by' - 'revision' - 'updated_at' ORDER BY item_id) FROM technology_stewardship s), '[]'::jsonb)
  );
END $$;

CREATE OR REPLACE FUNCTION public.demo_snapshot_capture(_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d jsonb; nid uuid;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  d := public.demo_snapshot_build();
  INSERT INTO demo_snapshots(created_by, note, item_count, data)
  VALUES (auth.uid(), left(coalesce(_note,''), 200), jsonb_array_length(d->'items'), d)
  RETURNING id INTO nid;
  RETURN nid;
END $$;

REVOKE ALL ON FUNCTION public.demo_snapshot_build() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.demo_snapshot_capture(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demo_snapshot_build() TO authenticated;
GRANT EXECUTE ON FUNCTION public.demo_snapshot_capture(text) TO authenticated;