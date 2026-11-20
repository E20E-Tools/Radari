DROP POLICY IF EXISTS "board viewers or proposer read agenda" ON public.board_agenda_items;
CREATE POLICY "board viewers or proposer read agenda" ON public.board_agenda_items
FOR SELECT TO authenticated
USING (public.can_view_board(auth.uid()) OR (created_by = auth.uid() AND status = 'proposed'));