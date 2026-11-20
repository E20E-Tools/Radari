# R05 – Protected security settings (isolated rehearsal)

Status: **applied live 2026-11-10 as migration 0094_security_settings_protection** (owner-approved; byte-identical to `supabase/tests/r05-security-settings.sql`, sha256 42f5f5dd…79e0). No settings changed on install; not published.

## What the rehearsal adds (`supabase/tests/r05-security-settings.sql`)

- A trigger on the `settings` row: security keys (`ssoEnabled`, `ssoDomain`, `allowedDomains`, `ssoEnforced`, `requireAdminMfa`, `signupMode`) cannot change through ordinary saves; appearance/other keys save exactly as before.
- The row version (`updated_at`) is always issued by the database; the existing optimistic save already reads it back.
- `security_settings_update(changes, reason, expected_version, review)`: active admin, reason ≥ 5 characters, MFA (aal2) when admin MFA is on, strict key/value validation, version check, audit row in `admin_activity`.
- SSO enforcement refused unless SSO is enabled with a domain **and** an active admin with a password exists (break-glass).
- Turning admin MFA off, opening signup further, or adding signup domains needs a request approved by a **different** active admin (`security_settings_request` / `security_settings_review`), bound to the exact changes and version, expiring after 24 h and usable once.
- Review table and internal helpers are not reachable by visitors or signed-in clients.

## Isolated results (2026-10-31)

- 17 R05 tests passed, 0 failed (`bun scripts/db-test.ts src/lib/security-settings.db.test.ts`).
- Full isolated permission suite: 280 passed, 0 failed (R05 not loaded there, so current behaviour is unchanged).

## Remaining blockers

1. The current Settings screen (`SsoSettings.tsx`) saves security keys through the ordinary save; once installed those saves would be refused. The screen must switch to the new functions (reason field, review request/approve) in the same compatible release.
2. Installing requires a new additive migration through the managed tool after review; not done.
3. Hosted verification of real MFA (aal2) sessions and SSO provider behaviour is not available here.
4. R04 signup controls connect only after steps 1–2.

## Settings screen update (2026-10-31)

- `SsoSettings.tsx` now saves security keys through `security_settings_update` with a required reason (5+ chars) and the database version; changes that weaken security become a `security_settings_request` for another admin.
- New staged read model `security_settings_pending()` (active admins only, no emails) lists requests: other admins approve/reject with a reason; the requester applies their approved change.
- Compatibility: while the protected functions are not installed (hosted backend today), the screen detects the missing function and keeps the existing save path with a notice. Installation still needs the reviewed additive migration.
- Verified: 19 isolated R05 DB tests (2 new) and 8 screen-rule unit tests; 280 regression DB tests passed. No activation, publication or data deletion.

## Restore and import (2026-10-31)

- New staged trigger `radar_config_restore_preserve` (runs before the guard): when `radar_replace_all` or `radar_restore_snapshot` writes settings for an import/restore, the six security keys keep their current values; other settings apply normally. Client roles never qualify, so a forged restore marker is inert, and it stands aside while the protected update path is active (fixes a same-transaction gap found in testing).
- Isolated results: 23 R05 DB tests passed (4 new: import keeps security values; backup/defaults/replace/snapshot restores cannot open signup; forged marker refused; protected path still works after a restore).
- Not installed: still needs the reviewed additive migration together with the updated screen.

## Browser acceptance (2026-10-31)

- `scripts/r05-browser.py` (run via `bun scripts/db-test.ts src/lib/security-settings-browser.db.test.ts`) loads the real Settings screen against the disposable database with two test admins.
- Passed: reason required; admin A's weakening request (MFA off) is not applied and A cannot approve it; admin B approves; A applies once (MFA off, audit row, review `applied`); strengthening saves directly; a second request rejected by B changes nothing and leaves A nothing to apply. No page errors.
- Not covered: real sign-in sessions, real two-step verification and the hosted backend.
