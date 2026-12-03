# Security audit dashboard — event coverage

Page: `/security` (feature `security_audit`). Access: active admins (`is_active_admin`, plus the
admin two-step screen when required) and named security viewers granted by admins
(`security_viewers`, `security_viewer_set`, audited as `security.viewer_granted` / `_revoked`).
Viewers are read-only and see masked emails. All reads go through `security_events_search` /
`security_summary` (definer functions, `security_require`, limit 1–100, offset ≤ 10,000, range ≤ 366 days).

## Sources

| Category          | Source                                                                                                                                                                                                    | Trust                           | Notes                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------- |
| unauthorized      | `admin_activity` `admin.denied` (admin-guard)                                                                                                                                                             | server                          | Failed admin authorization checks                             |
| unauthorized      | `security_events` `invalid_api_key`                                                                                                                                                                       | server                          | Public API calls with an invalid key                          |
| permission_denied | `admin_activity` rows with outcome `denied`                                                                                                                                                               | server                          | Any other denied action                                       |
| rate_limit        | `api_rate_limits` windows with `limited_count > 0`                                                                                                                                                        | server                          | One row per client/endpoint/minute; client key already hashed |
| ai_security       | `ai_security_events`                                                                                                                                                                                      | server                          | Scope refusals, abuse blocks                                  |
| admin_change      | `admin_activity`: `role_*`, `demote`, `suspend`, `feature.toggle`, `governance.*`, `editor_quadrants_set`, `committee.manager_*`, `security.viewer_*`, `ai.block*`, `ai.release*`, `auth.recovery_signin` | server (client rows untrusted)  |                                                               |
| suspicious        | `admin_activity` `auth.recovery_alert`                                                                                                                                                                    | server                          |                                                               |
| origin_rejected   | `security_events` from `/api/public/track` cross-origin posts                                                                                                                                             | server                          |                                                               |
| csp_violation     | `security_events` from `/api/public/csp-report`                                                                                                                                                           | **client_reported (untrusted)** | Browser-submitted; never treat as proof                       |
| auth              | `auth.audit_log_entries` when readable, else `auth.users.last_sign_in_at`                                                                                                                                 | server / derived                | See below                                                     |

## Sign-in events: observable vs not

Observable when the sign-in service audit log is readable by the database owner:
`login`, `logout`, `user_signedup`, `user_deleted`, `token_revoked`, `user_recovery_requested`,
`user_repeated_signup`, `user_updated_password`, `user_modified` (successful actions only).

If the audit log is not readable, the dashboard falls back to each account's latest sign-in time
(`trust = derived`), which shows only the most recent sign-in per account, not a history.

**Not observable:** failed password sign-ins, failed one-time-code/MFA attempts, failed OAuth
callbacks, and brute-force attempts against the sign-in service. The service does not write these
to anything the app can read, so the dashboard shows "Not observable" and never estimates them.
Rate-limit rows cover only the app's own public endpoints, not the sign-in service.

## Privacy

No passwords, tokens, cookies, API keys or request bodies are stored. Details are scrubbed of
credential-like strings and capped at 500 characters (in code and again in the database). IPs are
stored only as a 16-hex hash of the network key from `ip-address.ts` (IPv4 address or IPv6 /64),
salted per UTC day, so sources correlate within one day only. Request IDs are kept only when they
match `[A-Za-z0-9._:-]{1,100}`.

## Retention

`security_events` keeps 180 days. `security_events_prune(_dry_run => true)` (service role only)
reports what is eligible; with `false` it copies rows to the locked `security_events_archive`
first, then deletes only archived rows. It is not scheduled; running it live needs explicit
approval. `admin_activity`, `radar_change_events` and the archive are never deleted by it.
Event and archive tables reject UPDATE, DELETE and TRUNCATE through triggers.

## Supabase security advisor: accepted findings (checked 2026-12-03)

Production showed 271 findings in five groups. Each group was reviewed (the view, the anon functions and the table list one by one; the 208 authenticated functions as a group) and none needs a database change.

| Finding                                      | Count | Why it is by design                                                                                                                                                                             |
| -------------------------------------------- | ----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RLS enabled, no policy                       |    53 | Service-only tables (queues, settings, salts, logs, integrations): no policy means no browser access at all; the server reads them with the service role.                                       |
| Security definer view `feature_flags_public` |     1 | Projected public read: it exposes only `key`, `enabled` and `audience` (never `updated_by` or `reason`) and has `security_barrier`. An invoker view would need wider grants on `feature_flags`. |
| Definer functions `anon` can run             |     8 | Public reads and feature gates (`feature_enabled`, `feature_allowed`, `feature_require*`, `ai_usage_policy`, `radar_config_public`, `radar_item_status_dates`, `radar_relations_public`).       |
| Definer functions `authenticated` can run    |   208 | The app's permission model: the browser calls definer RPCs that check the caller (`is_active_admin`, roles, feature switches) inside; EXECUTE is granted explicitly per client RPC.             |
| Leaked-password protection off               |     1 | Dashboard setting for the owner (Authentication → Password security); listed in [open items](OPEN-ITEMS.md).                                                                                    |

Recheck after each migration; a new finding outside these groups needs a reason here or a fix.
