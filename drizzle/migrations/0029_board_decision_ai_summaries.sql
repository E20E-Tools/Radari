CREATE TABLE public.board_decision_summaries (
  decision_id uuid PRIMARY KEY REFERENCES public.board_decisions(id) ON DELETE CASCADE,
  summary_en text NOT NULL DEFAULT '' CHECK (char_length(summary_en) <= 200),
  summary_ar text NOT NULL DEFAULT '' CHECK (char_length(summary_ar) <= 200),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed')),
  generated_by uuid NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by uuid,
  confirmed_at timestamptz
);
GRANT SELECT ON public.board_decision_summaries TO authenticated;
GRANT ALL ON public.board_decision_summaries TO service_role;
ALTER TABLE public.board_decision_summaries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Board viewers read summaries" ON public.board_decision_summaries
  FOR SELECT TO authenticated USING (public.can_view_board(auth.uid()));

CREATE OR REPLACE FUNCTION public.board_summary_save_draft(_decision_id uuid, _en text, _ar text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  PERFORM public.feature_require('board_review');
  IF NOT public.is_board_member(auth.uid()) THEN RAISE EXCEPTION 'Board members only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.board_decisions WHERE id=_decision_id) THEN RAISE EXCEPTION 'Decision not found'; END IF;
  INSERT INTO public.board_decision_summaries(decision_id, summary_en, summary_ar, status, generated_by)
  VALUES (_decision_id, left(btrim(_en),200), left(btrim(_ar),200), 'draft', auth.uid())
  ON CONFLICT (decision_id) DO UPDATE SET summary_en=EXCLUDED.summary_en, summary_ar=EXCLUDED.summary_ar,
    status='draft', generated_by=EXCLUDED.generated_by, generated_at=now(), confirmed_by=NULL, confirmed_at=NULL;
END $$;

CREATE OR REPLACE FUNCTION public.board_summary_confirm(_decision_id uuid, _en text, _ar text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  PERFORM public.feature_require('board_review');
  IF NOT public.is_board_member(auth.uid()) THEN RAISE EXCEPTION 'Board members only'; END IF;
  IF char_length(btrim(coalesce(_en,''))) < 3 OR char_length(btrim(coalesce(_ar,''))) < 3 THEN RAISE EXCEPTION 'Both summaries are required'; END IF;
  UPDATE public.board_decision_summaries SET summary_en=left(btrim(_en),200), summary_ar=left(btrim(_ar),200),
    status='confirmed', confirmed_by=auth.uid(), confirmed_at=now()
  WHERE decision_id=_decision_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Generate a draft first'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.board_summary_save_draft(uuid,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.board_summary_confirm(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.board_summary_save_draft(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.board_summary_confirm(uuid,text,text) TO authenticated;