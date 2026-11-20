# R21 — Questions & discussion on each technology

Status: implemented as an isolated rehearsal. NOT installed on the shared
backend; no activation, publication, or data deletion.

## What was built

- `supabase/tests/r21-item-discussion.sql` (rehearsal, staged for review):
  - `item_comments` table (id, item_id → radar_items, user_id, body 1–2000,
    parent_id one level, created_at/edited_at, hidden_by/hidden_reason).
  - RLS: signed-in users read visible comments; authors read their own hidden
    ones; active admins read all. No direct write grants — all writes go
    through SECURITY DEFINER functions.
  - `item_comment_add` — body validation, item existence, one-level reply
    check, rate limit 10/hour per account via `api_rate_hit_window`
    (sha256 of user id), audit row, follower notification on top-level
    questions (`user_follows`, kind `discussion`), tech-champion mention
    (`@name` resolved by email local part) notification.
  - `item_comment_edit` — author only, 15-minute window, visible comments only.
  - `item_comment_hide` / `item_comment_unhide` — active admins, reason 3–200
    chars, audited via `audit_record`.
  - `comment_authors` — display names (email local part), never full emails.
  - `notify_users` extended with the `discussion` kind.
  - Feature switch `discussion` registered (default on, audience signed_in).
- `src/lib/comments.ts` — body/reason validation, safe linkify (http(s) via
  safeUrl only), 15-minute edit-window helper. Unit tests in
  `comments.test.ts`.
- `src/lib/comments.functions.ts` — server functions with
  `requireSupabaseAuth` + `featureGuard("discussion")`; RPC names cast
  `as never` until the migration is installed (same pattern as R18).
- `src/components/ItemDiscussion.tsx` — section on `/tech/$itemId` under
  `FeatureGate("discussion")`; signed-in only, plain text with safe links,
  reply/edit/hide/unhide with an audited-reason ConfirmDialog.
- `src/lib/features.ts` — `discussion` entry (explore group).

## Verification (isolated only)

- 11 DB permission tests pass (`r21-item-discussion.db.test.ts`): viewer
  (signed-in, no role row) posts and reads; anonymous denied; one-level
  replies; 15-minute edit; viewer cannot hide; admin hide/unhide audited;
  10/hour rate limit blocks the 11th; follower + champion-mention
  notifications; direct table writes denied; feature flag registered.
- Unit suite: 572 pass, 0 fail (3 optional skips). Full isolated regression
  280/280 including U12 (its stale "Admins only" expectation was updated to
  the R18 "No access yet" heading).

## Before installation (needs approval)

1. Apply the rehearsal SQL as one additive migration together with the UI
   release.
2. Regenerate database types and drop the `as never` casts.
3. Browser click-through as two signed-in accounts (post, reply, edit, hide).
4. Champion mention resolves only when the champion name equals an account
   email local part — document this limitation to admins.

## Install review (2026-10-31) — not installed

Browser acceptance (`scripts/r21-browser.py`, disposable DB, two accounts): post with safe link, follower notified, edit within 15 min, admin one-level reply (no duplicate follower notice), hide requires reason + audited, author still sees own hidden comment without Edit, unhide audited — passed. 11 DB tests pass.

Fix before install:

1. Champion mention uses `ILIKE '%@'||champion||'%'` unescaped — escape `%`/`_` in the champion name.
2. Notification legacy Arabic title column is filled with Arabic text — R16 says keep it blank (`''`).
3. `comment_authors` returns the email local part for any user id to any signed-in user — limit to authors of comments the caller can read.
4. `feature_registry_defaults` is recreated from a fixed list — rebuild from the live list at install so later keys are not lost.
5. `notify_users` is also redefined by R22 — install in one ordered release.
   Install steps (need approval): one additive migration + UI release together, regenerate types and remove `as never` casts, real signed-in click-through on preview.

## Install blockers fixed (2026-10-31, rehearsal only — not installed)

1. Champion mention now uses a literal substring match (`strpos`), so `%`/`_` in a name never act as wildcards. Test: `_hamp` champion is not matched by `@champ`, is matched by `@_hamp`.
2. Legacy Arabic notification title is written blank (`''`) in both the notification and its outbox payload. Test asserts both.
3. `comment_authors` returns names only for authors of comments the caller may read (same rule as the comment read policy). Test: unrelated admin id returns no name.
4. `feature_registry_defaults` is rebuilt from the live view definition and `discussion` is appended only when missing. Test: no duplicate keys, no registry key missing from defaults.
5. `notify_users` now lives once in `supabase/tests/r21-r22-notify.sql` (kinds incl. `discussion` and `team_hold`); R21 and R22 no longer redefine it. Install order: notify → R21 → R22 in one release.

Results: 15 R21 DB tests + 7 R22 DB tests + R21 and R22 browser acceptance = 24 pass, 0 fail on the throwaway database.
