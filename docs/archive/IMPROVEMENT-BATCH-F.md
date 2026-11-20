# Improvement batch F — request status transparency and Microsoft Teams

Owner-approved, additive. Live migrations `drizzle/migrations/0109_batch_f_requests_teams.sql` and
`0110_batch_f_committee_notice.sql`, each byte-identical to the file rehearsed on a disposable database
(apart from the tool's missing final newline). App **not published**.

## What users see

- **Request page:** stage tracker Submitted → In review → (Committee, if handed off) → Decided
  (Approved / Rejected / Changes requested) → Applied to radar, with dates from the timeline, decision log
  and review marks. Current stage, entered-stage date, expected decision date and a chip
  (On track / Due soon / Overdue).
- **My requests:** the same chip and expected date per request, plus the "Request updates" email opt-in.
- **Review queue:** overdue requests sort first (existing order kept otherwise).
- **Settings → Requests review:** response-time targets in Saudi working days (Sun–Thu, Asia/Riyadh):
  first review 5, in review → decision 10, committee 10, "due soon" 2 days before. Shared Save/Discard.
- **Settings landing / admin attention overview:** "Overdue requests" line (no email).
- **Settings → Integrations → Notifications:** "Microsoft Teams" service with secret-name setup, status
  badges (Not tested / Test passed / Test failed, secret present / missing) and "Send test message".
- English and Arabic (RTL), desktop and phone.

## Notifications

- Every requester-visible stage change creates one in-app notice through `notify_users`, with Arabic
  `title_ar` and a link to the request (`notifications.request_id`): submitted, in review (first reviewer
  comment, recorded in `request_review_marks` so the request revision is untouched), sent to committee,
  changes requested, approved, rejected, applied to radar. Deduped per request + round + stage
  (+ changes-requested count). Withdrawals and the requester's own replies are not announced back.
- Committee outcomes keep their single committee notice, now bilingual and linked (0110).
- The old stage notifier (`notify_request_stage_change_f5`) keeps its trigger but sends nothing (marked
  deprecated), so there are no duplicate notices.
- **Email "Request updates"**: per-account opt-in (default off), one row per request + stage + recipient,
  global unsubscribe and suspended accounts excluded, sent by `/api/public/jobs/request-update-email`
  (cron-authenticated, feature-gated) through the existing email sender. **Held**: feature
  `request_update_email` off, `request_tracking_settings.email_delivery_released = false`, no schedule.

## Microsoft Teams

- The Teams Workflows / incoming-webhook URL is **only** a server secret; a channel stores the secret's
  name (`TEAMS_WEBHOOK_URL` or `TEAMS_WEBHOOK_URL_<SUFFIX>`), never the URL. Hosts allowed:
  `*.webhook.office.com/webhookb2/…`, `*.logic.azure.com/workflows/…`, `*.powerplatform.com/…`; HTTPS only,
  no credentials, ports or fragments.
- A channel is used only when enabled, its last test passed and the `teams_notifications` service is on.
  Delivery goes through the existing queue (lease, retries, dead after 5 attempts); request and committee
  code only queue rows.
- Events per channel: committee decision, technology moved / added / removed, request submitted, request
  decided, monthly evaluation summary.
- Message: Adaptive Card 1.4 — title, English summary then Arabic, facts (technology, quadrant, ring change,
  outcome, decided by _Admin_ / _Committee_), "Open in Tech Radar" button. Never emails, names of
  requesters, comments, votes or private notes (allowlisted facts, tested).

## Feature switches

| Key                    | Default | Depends on |
| ---------------------- | ------- | ---------- |
| `request_sla`          | on      | `requests` |
| `request_update_email` | **off** | `requests` |
| `teams_notifications`  | **off** | `webhooks` |

## Security

- New tables `request_tracking_settings`, `request_review_marks`, `request_update_email_sends`: RLS on,
  no anon/authenticated privileges. Reads through definer functions: `request_sla_get` (signed in),
  `request_review_started` (only requests the caller can read, max 500 ids). `request_sla_save` is
  admin-only, respects the admin-MFA rule and is audited. All other new functions are service-only.
- Teams test and save actions are admin-only; secret values are never returned or logged.

## Live verification (after applying)

Unchanged: technology requests (1, digest `5c984d6f…`), radar items digest `b64bf1f8…`, 10 notifications,
53 outbox, 57 audit rows, notification preferences digest, 0 channels, 0 queued messages, 0 decisions.
Feature flags 50 → 53 (the three above). Targets 5/10/10/2, email delivery held, 0 review marks,
0 email rows. Committee notice function replaced; still not executable by clients.

## Checks

- Unit: `request-sla` (working days incl. weekends, deadlines, chips, stages, tracker dates), `teams-cards`
  and `team-webhooks` (card shape, no PII, URL allowlist, secret names), `features`, i18n dictionary and
  hard-coded scan with the new components added.
- Disposable DB: `batch-f-requests-teams.db.test.ts` 11/11 and `request-committee-outcome.db.test.ts` 6/6.
- Isolated browser: `batch-f-browser.db.test.ts` — tracker, My requests, targets, overdue line, Teams setup
  in English and Arabic at 1280 px and 375 px, no horizontal overflow; one test message to a local stub only.
  Screenshots `/tmp/browser/batch-f/`.

## Owner actions (nothing below has been done)

1. **Teams:** in the Teams channel choose _Workflows → "Post to a channel when a webhook request is
   received"_, copy the URL and save it in Project Settings → Secrets as `TEAMS_WEBHOOK_URL`. Then, with
   approval: turn on _Team channel notifications_ (`webhooks`) and _Microsoft Teams_ in Settings → Features,
   add a Teams channel with that secret name, press "Send test message", and approve a schedule for
   `/api/public/jobs/team-webhooks` (no schedule exists yet, so queued messages are not sent automatically).
2. **Request email:** supply the real test account email (live-notification hold), then approve setting
   `email_delivery_released = true`, turning on `request_update_email`, and a schedule for
   `/api/public/jobs/request-update-email`.
3. Publish when ready (not published).
