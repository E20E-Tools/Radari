# Improvement batch C — adoption

## Delivered

- Home-only five-step guest/six-step account tour, Radix modal focus trap, Back/Next/Skip/Finish, Escape and live step counter. Starts after the home radar mounts and feature state resolves, never on entry/auth/reset/MFA or builder preview. Highlights filters, legend and radar; centred card is the safe viewport fallback. Text and controls use theme tokens; phone, RTL and reduced motion are supported.
- Optional steps follow existing feature audiences and explicit service-denial reads. Guest steps never advertise account-only actions. Help → Take the tour replays on home, including navigation from another page.
- Completion stays per browser with try/catch; an account-keyed local completion marker is also recorded. No general per-user onboarding preference store exists: `notification_preferences` is notification-specific, so it is deliberately not repurposed and no profile is created.
- Features registers **Show first-visit tour** (default on) and **Monthly evaluation reminder** (default off, depends on reviews + follows). Settings → Features includes days (180 default, integer 30–730), reason, shared shell Save/Discard, read-only recipient preview, Retry/loading states and last run/result.
- Planner includes overdue review dates (same precedence and strict-before-today as `buildRows`) or last recorded review/creation/change/history at least N days ago. Unknown dates are not invented. Owners are account IDs, never free-text champions; stewardship owner precedes access-state owner. Without an owner, `perm_can_quadrant(..., true)` scoped editors are chosen, otherwise active admins. Suspended accounts and notification opt-outs are excluded. Public item projection supplies digest names.
- Service-only transactional runner locks the month, checks feature + independent delivery hold + Saudi working day, calls existing `notify_users` outbox → notifications, and records one run. Monthly recipient keys prevent duplicate digests. Additive `evaluation_items` lets bell/Notifications render all technology links and a **Mark reviewed** link to the existing `/reviews` action using `review_complete`; no direct review writes.
- Email uses existing `email_requested` opt-in, configured sender and deadline-bound sender. Private month/account claim ledger prevents repeat mail; no claims while feature/delivery is held. Missing email setup is skipped. Sequential sends stay under Worker outbound concurrency limits. A crash after claim is intentionally at-most-once rather than risking duplicate email.

## Applied change and live evidence

Owner-approved staged SQL was rehearsed on disposable Postgres, then applied using the migration tool as `drizzle/migrations/0107_evaluation_reminder.sql`. It adds three private tables, seven private/admin-guarded functions, one defaulted notification column and two new registry/flag rows. No existing rows were deleted, no existing settings/feature flags/policies were rewritten. The tool preserved the staged SQL payload and added one final newline to its file; no SQL statement changed. Pending copy was retired after successful application.

| Read-only evidence                      | Before                             | After     |
| --------------------------------------- | ---------------------------------- | --------- |
| Radar items                             | 24                                 | 24        |
| Radar item digest                       | `58830d34ff27ca3f789deede16f05755` | same      |
| Config rows                             | 2                                  | 2         |
| Config digest                           | `7383166473fce48ada514dbff4f65215` | same      |
| Unprocessed outbox                      | 0                                  | 0         |
| Evaluation outbox / runs / email claims | absent                             | 0 / 0 / 0 |

All reminder functions: anon EXECUTE false. Authenticated EXECUTE only for config/preview/save, each checks active admin + saved MFA policy; internal require/plan/run/email claim are service-only. Search path ends in `pg_temp`. New tables have explicit grants/RLS, no client writes/TRUNCATE/TRIGGER/REFERENCES. Live defaults: tour on/everyone, reminder off, 180 days, `delivery_released=false`.

## Schedule and owner actions

Managed cron-auth schedule `evaluation-reminder` (ID 5) targets `/api/public/jobs/evaluation-reminder`, body `{"kind":"monthly"}`, `0 6 1-3 * *` (09:00 Riyadh). Only dates 1–3 are checked; exactly the first Saudi working day sends. Friday/Saturday are weekends; public holidays are not modelled. At most three callbacks a month, rather than daily polling. After activation delivery is around 09:00 with the platform's approximately 30-second staggering, not an exact second.

The schedule was created then immediately paused, verified `active=false`; existing three schedules were unchanged. Feature off and independent database delivery hold also prevent enqueueing even if someone resumes it. No new secret/external scheduler is needed: existing generated cron authentication was available.

Before activation the owner must:

1. Supply the **actual test account email** and explicitly release the standing live-notification hold for a controlled test.
2. Approve publishing this code (not performed here).
3. After the controlled test, approve releasing the new `delivery_released` field, enabling the feature through its existing audited controls, and resuming schedule 5. No current UI lets a normal feature toggle bypass the independent delivery hold.
4. If email is desired, the existing sender must be configured and the recipient must opt in. Hosted sender availability and real email delivery are unverified; no email was sent here.

## Verification

- Focused rules: tour role/feature selection; recipient precedence, suspended owner, 180-day boundary, strict overdue, 30–730 bounds, unknown baseline, monthly dedupe, Riyadh date and Friday/Saturday weekend.
- Disposable reminder suite: **11 passed, none skipped**, including anonymous/internal boundaries, viewer RPC denial, admin dry run without enqueue, recipient resolution, opt-in email claim idempotency, private table ACLs, delivery hold and second monthly run no-op. Test-only clock replacement is transaction-local on a disposable database; live functions have no caller-controlled date.
- Existing disposable RLS suite: **86 passed, none skipped**. This suite checks the committed baseline; the reminder-specific suite checks the newly applied additions.
- Isolated browser: **passed**, synthetic viewer/admin and guest, all external requests blocked, real SQL preview. 48 step captures: six steps × 1280/375px × LTR/RTL × light/dark; keyboard Tab stays trapped, Enter Next/Finish, Back, Escape, completion/reload, replay and actual mobile Help replay. Guest entry has no tour until Continue as guest. Settings preview displays scoped editor and real fixture link, desktop/375px no horizontal overflow; outbox count unchanged.
- Screenshots: `/tmp/browser/adoption-batch-c/` (temporary sandbox evidence). Includes `tour-375-rtl-light-3.png`, corresponding dark/desktop combinations and `settings-preview-desktop.png`/`settings-preview-phone.png`.
- Full `bun run test:unit`: **1,482 passed, 0 failed** (1,396 shared + 86 isolated real-module tests).
- Full `bun run lint`: **exit 0 in 14.65 seconds**, zero errors; seven pre-existing warnings. Standalone formatting passed for every matched file.
- Automatic harness typecheck and preview build: **passed**, latest observed `build OK` at 2026-11-14 10:29:39 UTC. Manual build/typecheck was not duplicated because the harness runs both automatically.
- `git diff --check`: passed.

## Limits

No publication, live delivery, paid AI, external messages or real-user browser mutations. Real scheduler dispatch on the published Worker is unverified because the schedule stays paused and code unpublished. Real sender delivery and cross-device completion are not verified/supported by this browser-local tour. Public holidays need an agreed calendar before they can affect “working day.”
