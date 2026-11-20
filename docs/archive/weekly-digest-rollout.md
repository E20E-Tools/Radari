# Weekly in-app summary rollout (pending managed migration)

No schema writes were performed: the managed migration and HTTP schedule tools are unavailable. Apply the following through the migration tool, not the SQL read-only CLI:

```sql
alter table public.notification_preferences add column weekly_digest boolean;
update public.notification_preferences p set weekly_digest = exists (
  select 1 from public.user_roles r where r.user_id = p.user_id and r.role in ('admin','editor')
);
insert into public.notification_preferences(user_id, weekly_digest)
select user_id, role in ('admin','editor') from public.user_roles
on conflict (user_id) do nothing;
alter table public.notification_preferences alter column weekly_digest set default false;
alter table public.notification_preferences alter column weekly_digest set not null;
create function public.weekly_digest_default() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  if not exists (select 1 from public.notification_preferences where user_id = new.user_id) then
    insert into public.notification_preferences(user_id, weekly_digest)
    values (new.user_id, new.role in ('admin','editor'));
  elsif TG_OP = 'UPDATE' and old.role = 'viewer' and new.role in ('admin','editor') then
    -- Preserve an explicit opt-out. Admins/editors promoted after rollout should opt in manually.
    null;
  end if;
  return new;
end $$;
create trigger weekly_digest_account_default after insert on public.user_roles
for each row execute function public.weekly_digest_default();
revoke all on function public.weekly_digest_default() from public, anon, authenticated;
```

Existing preference RLS continues to restrict writes to the owning account. The UI disables the toggle until this column exists. No generated database types were edited ahead of migration.

Schedule pending: managed HTTP schedule, POST `/api/public/jobs/weekly-digest`, Monday 08:00 UTC (`0 8 * * 1`), using the same cron authentication secret as team-webhooks; never put credentials in this document.

The existing `notify_users` supports only `request_stage` and caps titles at 300 characters, so weekly summaries use that supported kind with distinct `weekly:` dedupe keys and concise bilingual counts. Full details are available in the admin preview. No email is sent. Dedicated digest kind / full-detail in-app notification rendering remain future work. There is no radar-wide default language setting in the current schema; both localized titles are queued, matching the notification pipeline.

Read-only database inspection confirmed `ingest_radar_event` already has an advisory-locked, hashed-client minute window (30 hits) plus a 30-minute event/query deduplication window; no limiter migration is needed.
