# Open items (owner action needed)

One line per gate that is still open. Details stay in the linked document. Closed gates are listed in the [archive index](archive/README.md).

## Release

- **GitHub Actions is not running** — refused from at least 21 Nov 2026, ran again 27–28 Nov after the owner fixed billing, and refused again from 28 Nov 06:35 UTC; every CI job is refused: "recent account payments have failed or your spending limit needs to be increased" (GitHub → Settings → Billing & plans, owner of e20etools). Until fixed, no CI check (including the new bundle budget and flow tests) runs on push; checks are run locally before each push.
- **Publish the English-only release (B1–B4)** — owner decision. Publishing changes server-function IDs, so publish at a quiet time; open tabs now show a "new version" notice with Reload.

## Security and identity

- **R01 global default EXECUTE** — owner approved 2026-11-24. Rechecked: still not applied (2 public-schema grants plus the implicit global grant), and the project's database role cannot act for `supabase_admin`, so only Supabase can run the two statements. Next: the owner opens a Supabase support request with the statements in the procedure. [Procedure](r01-authorized-default-privileges.md)
- **R03 admin approval for account actions** — installed 2026-11-24 (migration 0146) with external account execution OFF. Now: demoting an admin needs a third admin's approval, and credential decisions are audited. Earlier note corrected: the approval screen exists; its browser test only needed its own local server (71/7/12 tests pass). V2 has one admin, so admin demotions cannot be approved until there are three. Turning execution ON stays separate: it needs hosted checks of suspension and email change with Auth, which need the email keys. [Status](r03-identity-rollout.md)
- **R04 signup confirmation receipts** — owner approved 2026-11-24; not installed yet. Its prerequisite R05 is in place, and all 49 R04 tests pass on today's schema. V2 has no domain list and no signup mode, so after R04 only invited people would get a role automatically (today any new account gets Viewer); SSO first sign-ins would wait for an admin. Waiting for the owner to choose the signup rule. [Checklist](r04-installation-readiness.md)
- **View-only services hide pages only** — "No access" on `technologies.view`, `history.view`, `compare.view`, `inspector.view`, `timeline.view`, `dependencies.view`, `reviews.view`, `notifications.view`, `dashboard.view` and `radar.view` hides navigation; the data stays readable under RLS (and on the public radar). Owner decision if these should also block reads.

## Notifications and delivery (live-notification hold still applies)

- **Quarterly report email schedule** — applied as `0153_quarterly_report_schedule` (2026-11-26); the schedule stays OFF until an admin adds recipients and switches it on; its quarterly cron is wired (2026-11-26) and starts once `CRON_SECRET` exists.
- **Request status email** — supply a real test account email, then approve `email_delivery_released`, `request_update_email` and its schedule. [Batch F](archive/IMPROVEMENT-BATCH-F.md)
- **Microsoft Teams** — add the `TEAMS_WEBHOOK_URL` secret, enable the features, test the channel and approve the team-webhooks schedule. [Batch F](archive/IMPROVEMENT-BATCH-F.md)
- **Committee notices** — governance V2 sends nothing yet; `gov_settings.notices_released` stays false and the `committee-reminders` job only reports counts. Decide after a real test account email. [Spec](../spec/SPEC-committee-v2.md)
- **Ticketing connector (Jira / Azure DevOps)** — applied (`0149`) and `ticketing` switched on (`0155`, 2026-11-26). Still needed: `TICKETING_*` secrets, an admin connection test, `ticket_connector.delivery_released`, and `CRON_SECRET` (the daily schedule is wired since 2026-11-26). [Setup](TICKETING.md)
- **Slack / Teams radar lookup** — applied and `chat_bot` switched on (2026-11-26). Still needed: `SLACK_SIGNING_SECRET` and/or `TEAMS_OUTGOING_WEBHOOK_SECRET`; requests are refused until set. [Setup](CHAT-BOT.md)
- **Governance health batch** — applied (`0150`) and all three switches on (2026-11-26). Still needed: `CRON_SECRET` for the weekly exit-plan reminder schedule (wired 2026-11-26) (in-app reminders follow `evaluation_reminder_settings.delivery_released`), and `RADAR_COMPARE_HOSTS` if URL import is wanted.
- **Lifecycle data** — applied (`0152`); `lifecycle_data` and `ai_release_notes` on (2026-11-26). Still needed: `CRON_SECRET` for the daily lifecycle schedule (wired 2026-11-26); owner end-of-support notices stay held until `lifecycle_state.delivery_released` is set.
- **Evaluation reminder email** — in-app reminder is live (hold lifted for it on 2026-11-17); email needs a configured sender and recipient opt-in. [Batch C](archive/IMPROVEMENT-BATCH-C.md)

## Architecture & diagrams (2026-12-03)

- **Live snapshots** — `0167` applied (2026-12-03); the first snapshot is taken when an admin opens the tab. Still needed: `CRON_SECRET` for the monthly job (wired in `vite.config.ts`).
- **Drift notice** — apply `supabase/pending/0168_architecture_drift_notice.sql` (owner approval); until then the monthly job reports `not_installed` for the notice and the tab still shows the differences.
- **Test snapshot refresh** — `supabase/tests/schema-current.sql` stops at migration 0155. Refresh it on PostgreSQL 17 (`bun run test:db:current:snapshot`), and convert the rehearsal tests that re-apply 0156-0167 to check the installed state; the diagram already reads the later migrations.
- **Automatic diagram rebuild** — needs GitHub Actions running again (billing), and _Settings → Actions → General → Allow GitHub Actions to create and approve pull requests_. Optional: `GITHUB_DIAGRAMS_TOKEN` in Vercel (fine-grained, Actions: write on this repository only) to enable the Rebuild button. [Details](archive/architecture-diagrams.md)

## AI

- **AI report and dashboard builder** — applied on hosted (0156), switched on (0157) and deployed (PRs #18–#20 merged), owner approved 2026-11-27. Its Linux browser acceptance passes on CI since #29 (2026-11-28); nothing remains. [Details](archive/ai-view-builder.md)
- **AI architecture assistants** — applied (`0154`) and all six on (2026-11-26); they use the existing AI budget and daily limit.
- **Weekly AI trends schedule** — approved and switched on (service and weekly admission) on 2026-11-23. Add `CRON_SECRET` in Vercel (Production) and redeploy; the Monday 05:17 UTC Vercel Cron (and the five other job crons wired 2026-11-26) is added only when that secret exists. Then check the first report on /trends. [Activation](AI-TRENDS-ACTIVATION.md)

## Testing

- **Older DB suite (`test:db`)** — runs on PostgreSQL 16 since 2026-11-23. The font phase of `home-layout-visual-font` now loads the site's own fonts (no internet needed since 2026-11-26). Named-only rehearsals (`SEPARATE_REHEARSALS` in `scripts/db-test.ts`), reviewed 2026-11-23: keep the staged-change rehearsals that test objects not yet in V2 (`admin-action-approval`, `identity-*`, `signup-*` for R01/R03/R04; `request-workspace` for the isolated request workspace; `r18-member-stats`); `adopt-flow-browser` already passes on today's schema (run it with `bun scripts/db-test-current.ts src/lib/adopt-flow-browser.db.test.ts`; kept out of the pre-push suite for time); the unpriced-spend case of `ai-trends` was retired with AI pricing (0122); its History/Trends and move/monitoring browser acceptance was updated 2026-11-24 and passes (20/20). Move or retire the rest when their feature is next touched.

## Other

- **Unused indexes recheck (March 2027)** — 37 never-scanned indexes (424 KB) are kept; recheck with three months of statistics, and drop only one with zero scans, no foreign key and a table large enough to use it (owner approval). [Review](archive/2026-12-01-unused-indexes.md)
- **Technology usage discovery** — applied (`0151`) and `usage_discovery` on (2026-11-26). Still needed: a read-only `USAGE_GITHUB_TOKEN` secret, an organization added by an admin, and `CRON_SECRET` for the weekly scan schedule (wired 2026-11-26).

- **Email delivery** — add RESEND_API_KEY and COMMITTEE_FROM_EMAIL in Vercel, switch topics on in Settings → Email, then schedule `/api/public/jobs/notification-email` (cron secret). Keep the older request-update email job unscheduled to avoid duplicate request emails.

- Add at least one person to the "Cybersecurity approvers" group (Settings → Permissions → Groups); until then nothing can enter Adopt (rule from migration 0131).
- Monthly report email and scheduled weekly backup are built but switched off and unscheduled; turning them on needs the owner (email provider + schedule).
- Supabase → Authentication → Password security: turn on leaked-password protection (advisor warning; dashboard setting).
