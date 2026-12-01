-- Supabase performance advisor findings (1 Dec 2026). Staged; apply only with owner approval.
-- 0001 unindexed foreign keys: reply lookups on request comments and alias lookups per item.
CREATE INDEX IF NOT EXISTS request_comments_parent_id_idx ON public.request_comments (parent_id);
CREATE INDEX IF NOT EXISTS usage_aliases_item_id_idx ON public.usage_aliases (item_id);

-- 0003 auth RLS initplan: evaluate auth.uid() once per query instead of once per row.
-- Same rule as before (active admins read), only the call is wrapped in a subselect.
ALTER POLICY active_admin_read ON public.admin_account_action_requests
  USING (public.is_active_admin((SELECT auth.uid())));
