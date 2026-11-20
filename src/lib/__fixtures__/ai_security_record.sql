-- Snapshot of the live ai_security_record definition, used to keep src/lib/limits.ts in sync.
-- Key lines of public.ai_security_record (captured 2026-10-22):
occurred_at > now()-interval '10 minutes';
  _threshold := 5;
occurred_at > now()-interval '1 minute';
  _threshold := 10;
INSERT INTO ai_account_blocks(user_id,blocked_until,reason) VALUES (_user,now()+interval '15 minutes',_code)
RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',900);
