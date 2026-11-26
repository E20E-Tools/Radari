# Open items (owner action needed)

One line per gate that is still open. Details stay in the linked document. Closed gates are listed in the [archive index](archive/README.md).

## Release

- **GitHub Actions is not running** — since at least 21 Nov 2026 every CI job is refused: "recent account payments have failed or your spending limit needs to be increased" (GitHub → Settings → Billing & plans, owner of e20etools). Until fixed, no CI check (including the new bundle budget and flow tests) runs on push; checks are run locally before each push.
- **Publish the English-only release (B1–B4)** — owner decision. Publishing changes server-function IDs, so publish at a quiet time; open tabs now show a "new version" notice with Reload.

## Security and identity

- **R01 global default EXECUTE** — owner approved 2026-11-24. Rechecked: still not applied (2 public-schema grants plus the implicit global grant), and the project's database role cannot act for `supabase_admin`, so only Supabase can run the two statements. Next: the owner opens a Supabase support request with the statements in the procedure. [Procedure](r01-authorized-default-privileges.md)
- **R03 admin approval for account actions** — installed 2026-11-24 (migration 0146) with external account execution OFF. Now: demoting an admin needs a third admin's approval, and credential decisions are audited. Earlier note corrected: the approval screen exists; its browser test only needed its own local server (71/7/12 tests pass). V2 has one admin, so admin demotions cannot be approved until there are three. Turning execution ON stays separate: it needs hosted checks of suspension and email change with Auth, which need the email keys. [Status](r03-identity-rollout.md)
- **R04 signup confirmation receipts** — owner approved 2026-11-24; not installed yet. Its prerequisite R05 is in place, and all 49 R04 tests pass on today's schema. V2 has no domain list and no signup mode, so after R04 only invited people would get a role automatically (today any new account gets Viewer); SSO first sign-ins would wait for an admin. Waiting for the owner to choose the signup rule. [Checklist](r04-installation-readiness.md)
- **Revoke MAINTAIN from browser roles** — staged in `supabase/pending/revoke_maintain_grants.sql` (all public tables, `anon` and `authenticated`); needs a disposable-DB rehearsal on PostgreSQL 17 (16 has no MAINTAIN privilege, and the current snapshot was dumped by 16 so it holds no MAINTAIN grants) and owner approval before it moves into Drizzle history.
- **Committee service grants in the database** — staged in `supabase/pending/perm_committee_services.sql`: "No access" on `committee.view` blocks committee reads (RLS) and RPCs; on `committee.manage` it drops managers, chairs and secretaries to member rights. Server functions already enforce it; direct RPC calls do not until applied. Rehearsed 2026-11-25 on a disposable PostgreSQL 16 database (`bun scripts/db-test-current.ts src/lib/perm-committee-services.db.test.ts`: pass); needs owner approval to move into Drizzle history.
- **View-only services hide pages only** — "No access" on `technologies.view`, `history.view`, `compare.view`, `inspector.view`, `timeline.view`, `dependencies.view`, `reviews.view`, `notifications.view`, `dashboard.view` and `radar.view` hides navigation; the data stays readable under RLS (and on the public radar). Owner decision if these should also block reads.

## Notifications and delivery (live-notification hold still applies)

- **Quarterly report email schedule** — staged in `supabase/pending/quarterly_report_schedule.sql` (settings row, switch OFF by default, admin-only RPCs, service-only recipient list). Rehearsed 2026-11-26 on a disposable database (`bun run test:db:current src/lib/quarterly-report-schedule.db.test.ts`: pass). Needs owner approval to move into Drizzle history; sending also needs email keys and an external schedule for `/api/public/jobs/quarterly-report` (for example early in January, April, July and October). The on-demand PDF works without it.
- **Request status email** — supply a real test account email, then approve `email_delivery_released`, `request_update_email` and its schedule. [Batch F](archive/IMPROVEMENT-BATCH-F.md)
- **Microsoft Teams** — add the `TEAMS_WEBHOOK_URL` secret, enable the features, test the channel and approve the team-webhooks schedule. [Batch F](archive/IMPROVEMENT-BATCH-F.md)
- **Committee notices** — governance V2 sends nothing yet; `gov_settings.notices_released` stays false and the `committee-reminders` job only reports counts. Decide after a real test account email. [Spec](../spec/SPEC-committee-v2.md)
- **Ticketing connector (Jira / Azure DevOps)** — staged in `supabase/pending/ticketing_chat_integrations.sql` (rehearsed); approve and apply, add `TICKETING_*` secrets, switch on `ticketing`, test, then release with `ticket_connector.delivery_released` and schedule `/api/public/jobs/ticketing`. [Setup](TICKETING.md)
- **Slack / Teams radar lookup** — needs the same staged SQL, `SLACK_SIGNING_SECRET` and/or `TEAMS_OUTGOING_WEBHOOK_SECRET`, and the `chat_bot` service switched on. [Setup](CHAT-BOT.md)
- **Governance health batch** — staged in `supabase/pending/exit_plan_tracking.sql` (health score, tracked exit plans, radar comparison switches, all off; exit plan tables and functions). Rehearsed on a disposable database (`bun run test:db:current src/lib/exit-plan-tracking.db.test.ts`: pass). Needs owner approval to apply; then switch features on, approve a weekly schedule for `/api/public/jobs/exit-plan-reminders` (reminders stay held by `delivery_released`), and set `RADAR_COMPARE_HOSTS` if URL import is wanted.
- **Lifecycle data** — staged in `supabase/pending/lifecycle_data.sql`; rehearsed on a disposable database (`bun run test:db:current src/lib/lifecycle-data.db.test.ts`). Needs owner approval to apply. After that: turn on `lifecycle_data` (and `ai_release_notes` if wanted), approve a schedule for `/api/public/jobs/lifecycle-refresh` (10 technologies per call, each rechecked after 20 hours), then decide on releasing `lifecycle_state.delivery_released` for owner end-of-support notices.
- **Evaluation reminder email** — in-app reminder is live (hold lifted for it on 2026-11-17); email needs a configured sender and recipient opt-in. [Batch C](archive/IMPROVEMENT-BATCH-C.md)

## AI

- **AI architecture assistants** — six switches staged in `supabase/pending/ai_architecture_assistants.sql` (installed off; rehearsed on PostgreSQL 17). Needs owner approval to move into Drizzle history and apply, then an admin turns each on in Settings › Features. Each use counts toward the daily AI limit.
- **Weekly AI trends schedule** — approved and switched on (service and weekly admission) on 2026-11-23. Add `CRON_SECRET` in Vercel (Production) and redeploy; the Monday 05:17 UTC Vercel Cron is added only when that secret exists. Then check the first report on /trends. [Activation](AI-TRENDS-ACTIVATION.md)

## Testing

- **Older DB suite (`test:db`)** — runs on PostgreSQL 16 since 2026-11-23. The font phase of `home-layout-visual-font` now loads the site's own fonts (no internet needed since 2026-11-26). Named-only rehearsals (`SEPARATE_REHEARSALS` in `scripts/db-test.ts`), reviewed 2026-11-23: keep the staged-change rehearsals that test objects not yet in V2 (`admin-action-approval`, `identity-*`, `signup-*` for R01/R03/R04; `request-workspace` for the isolated request workspace; `r18-member-stats`); `adopt-flow-browser` already passes on today's schema (run it with `bun scripts/db-test-current.ts src/lib/adopt-flow-browser.db.test.ts`; kept out of the pre-push suite for time); the unpriced-spend case of `ai-trends` was retired with AI pricing (0122); its History/Trends and move/monitoring browser acceptance was updated 2026-11-24 and passes (20/20). Move or retire the rest when their feature is next touched.

## Other

- **Technology usage discovery** — built and switched off; schema staged in `supabase/pending/usage_discovery.sql` (rehearsed: `bun run test:db:current src/lib/usage-discovery.db.test.ts`). To turn on: approve and apply the SQL, add a read-only `USAGE_GITHUB_TOKEN` (fine-grained, Contents + Metadata read) in Vercel, switch on `usage_discovery`, connect an organization on /usage, and schedule `/api/public/jobs/usage-discovery` (cron secret; daily is enough).

- **Email delivery** — add RESEND_API_KEY and COMMITTEE_FROM_EMAIL in Vercel, switch topics on in Settings → Email, then schedule `/api/public/jobs/notification-email` (cron secret). Keep the older request-update email job unscheduled to avoid duplicate request emails.

- Add at least one person to the "Cybersecurity approvers" group (Settings → Permissions → Groups); until then nothing can enter Adopt (rule from migration 0131).
- Monthly report email and scheduled weekly backup are built but switched off and unscheduled; turning them on needs the owner (email provider + schedule).
- Supabase → Authentication → Password security: turn on leaked-password protection (advisor warning; dashboard setting).
