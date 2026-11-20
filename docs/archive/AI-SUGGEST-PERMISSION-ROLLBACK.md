# AI Suggest permission installation and rollback

Approved production scope: replace only `public.ai_suggestion_review_item(uuid,text,text)` with the tested active-admin guard. No data changes, feature activation, scheduling or publishing.

## Preflight

- Live definition matches the isolated baseline: `can_edit_items(auth.uid())` authorizes editor decisions.
- Owner `postgres`, SECURITY DEFINER, search_path `public, pg_temp`, EXECUTE for authenticated/service_role only.
- Repeated isolated rehearsal: 8/8 pass; existing migration set: 76 entries, valid.
- The replacement preserves signature, status/key validation, draft update and trusted audit behavior. CREATE OR REPLACE is transactional; migration-tool failure rolls the change back automatically.

## Recovery plan

Prefer a new forward-fix retaining active-admin-only decisions if any issue appears. Do not edit historical migrations, alter suggestion rows, or restore broad editor access automatically. The exact pre-install definition is below for a separately approved emergency forward migration. Executing it would reopen editor decisions and requires explicit owner/security approval; it has NOT been executed.

```sql
CREATE OR REPLACE FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('ai_monthly_review');
  IF auth.uid() IS NULL OR NOT can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $function$;
REVOKE ALL ON FUNCTION public.ai_suggestion_review_item(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_suggestion_review_item(uuid,text,text) TO authenticated, service_role;
```

## Before/after integrity evidence

Pre-install counts and full-row ordered MD5 digests (no private row contents saved):

| Object             | Rows | Digest                           |
| ------------------ | ---: | -------------------------------- |
| ai_suggestions     |    8 | db0690b1f2c1f971098a946705a308c7 |
| radar_items        |   24 | d8b88c2529f7803571f06affbb143c77 |
| radar_items_public |   24 | a859d6dae2e80f4ff933829c245f8008 |
| admin_activity     | 1133 | 1eb008d65e19971dff0893f1b573a760 |

Post-install: check installed body, owner/search_path/ACL and the same digests. No successful review call is made against production, because it would change a draft and append audit data. Actual editor denial and admin success are tested on the disposable database using the identical SQL.

## Installation result

Applied through the migration tool as `drizzle/migrations/0076_ai_suggest_admin_only.sql` following explicit 07:30 UTC owner approval. Live read-back confirms `public.is_active_admin(auth.uid()) IS NOT TRUE` refuses the caller, with unchanged function owner/security/search_path and intended execution grants. All four before/after digests and row counts above match exactly. The original rehearsal comments in the byte-preserved migration refer to its preparation stage; this migration is now installed on production. No rollback executed, no publication, no successful production review calls. Existing migration set validates with 77 entries.
