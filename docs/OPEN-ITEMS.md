# Open items (owner action needed)

One line per gate that is still open. Details stay in the linked document. Closed gates are listed in the [archive index](archive/README.md).

## Release

- **Older DB suite (`test:db`) needs PostgreSQL 17** (its snapshot uses PG17-only settings), which only CI has; with CI blocked it was not run since 21 Nov. On today's schema 48 of its files fail (most rely on its own replays). When CI runs again: update each failing file or retire it, keeping `test:db:current` as the suite that guards today's rules.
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

- **Weekly AI trends** — weekly admission and `ai_trends` are off; needs price/budget check, publish, enable and schedule approval. [Activation checklist](AI-TRENDS-ACTIVATION.md)

## Content

- **Public holidays** — reminder "working day" ignores Saudi public holidays until an agreed calendar exists. [Batch C](archive/IMPROVEMENT-BATCH-C.md)

- **DB test snapshot (V2.1):** `supabase/tests/schema.sql` predates migration `0122_ai_simplify`; `bun run test:db` still exercises the removed AI pricing objects (`rls`, `ai-usage-permissions`, `stale-table-grants`, `ai-trends` DB tests). Refresh the snapshot with `bun run test:db:snapshot` against the V2 database and update those tests. Tests for today's schema now run in the separate `test:db:current` suite (own snapshot with every migration); the remaining old tests still need updating or retiring. The committee DB tests in `rls` and `batch-f-requests-teams` still target the V1 `committee_*` objects; the V2 rehearsal is `supabase/tests/gov-v2-flow.sql`.

- **Email delivery** — add RESEND_API_KEY and COMMITTEE_FROM_EMAIL in Vercel, switch topics on in Settings → Email, then schedule `/api/public/jobs/notification-email` (cron secret). Keep the older request-update email job unscheduled to avoid duplicate request emails.

- Add at least one person to the "Cybersecurity approvers" group (Settings → Permissions → Groups); until then nothing can enter Adopt (rule from migration 0131).
- Monthly report email and scheduled weekly backup are built but switched off and unscheduled; turning them on needs the owner (email provider + schedule).
- Supabase → Authentication → Password security: turn on leaked-password protection (advisor warning; dashboard setting).
- Apply migration 0138 (`radar_config_public` allows `techPageLayout`, `govcomLayout` and the brief/dossier/board details styles) to V2, then add its `drizzle.__drizzle_migrations` row (sha256 31d41fcc…bdbde, created_at 1795423027842). Owner approval required; the live function body was verified identical to the migration's base on 2026-11-23.
