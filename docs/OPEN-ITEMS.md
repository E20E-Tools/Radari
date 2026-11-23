# Open items (owner action needed)

One line per gate that is still open. Details stay in the linked document. Closed gates are listed in the [archive index](archive/README.md).

## Release

- **GitHub Actions is not running** — since at least 21 Nov 2026 every CI job is refused: "recent account payments have failed or your spending limit needs to be increased" (GitHub → Settings → Billing & plans, owner of e20etools). Until fixed, no CI check (including the new bundle budget and flow tests) runs on push; checks are run locally before each push.
- **Publish the English-only release (B1–B4)** — owner decision. Publishing changes server-function IDs, so publish at a quiet time; open tabs now show a "new version" notice with Reload.

## Security and identity

- **R01 global default EXECUTE** — creator's global PUBLIC EXECUTE default not yet removed; needs the authorized platform operator. [Procedure](r01-authorized-default-privileges.md)
- **R03 admin approval for account actions** — staged and rehearsed, not applied; needs owner review and approval of a forward migration. [Status](r03-identity-rollout.md)
- **R04 signup confirmation receipts** — staged, not installed; needs hosted isolated verification and approval. [Checklist](r04-installation-readiness.md)

## Notifications and delivery (live-notification hold still applies)

- **Request status email** — supply a real test account email, then approve `email_delivery_released`, `request_update_email` and its schedule. [Batch F](archive/IMPROVEMENT-BATCH-F.md)
- **Microsoft Teams** — add the `TEAMS_WEBHOOK_URL` secret, enable the features, test the channel and approve the team-webhooks schedule. [Batch F](archive/IMPROVEMENT-BATCH-F.md)
- **Committee notices** — governance V2 sends nothing yet; `gov_settings.notices_released` stays false and the `committee-reminders` job only reports counts. Decide after a real test account email. [Spec](../spec/SPEC-committee-v2.md)
- **Evaluation reminder email** — in-app reminder is live (hold lifted for it on 2026-11-17); email needs a configured sender and recipient opt-in. [Batch C](archive/IMPROVEMENT-BATCH-C.md)

## AI

- **Weekly AI trends schedule** — approved and switched on (service and weekly admission) on 2026-11-23. Add `CRON_SECRET` in Vercel (Production) and redeploy; the Monday 05:17 UTC Vercel Cron is added only when that secret exists. Then check the first report on /trends. [Activation](AI-TRENDS-ACTIVATION.md)

## Testing

- **Older DB suite (`test:db`)** — runs on PostgreSQL 16 since 2026-11-23 (no PostgreSQL 17 needed). Its snapshot still predates migration 0122, so the named-only rehearsals (`SEPARATE_REHEARSALS` in `scripts/db-test.ts`, e.g. R03/R04 staged security changes, V1 committee flows) keep testing older objects; move each into `test:db:current` or retire it when its feature is next touched. The default `test:db` run passes locally except the font phase of `home-layout-visual-font`, which needs internet access to Google Fonts (blocked in the local sandbox; run it where CI can reach fonts.googleapis.com). The V2 committee rehearsal is `supabase/tests/gov-v2-flow.sql`.

## Other

- **Email delivery** — add RESEND_API_KEY and COMMITTEE_FROM_EMAIL in Vercel, switch topics on in Settings → Email, then schedule `/api/public/jobs/notification-email` (cron secret). Keep the older request-update email job unscheduled to avoid duplicate request emails.

- Add at least one person to the "Cybersecurity approvers" group (Settings → Permissions → Groups); until then nothing can enter Adopt (rule from migration 0131).
- Monthly report email and scheduled weekly backup are built but switched off and unscheduled; turning them on needs the owner (email provider + schedule).
- Supabase → Authentication → Password security: turn on leaked-password protection (advisor warning; dashboard setting).
