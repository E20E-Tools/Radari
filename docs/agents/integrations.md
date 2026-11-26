# Integrations — agent rules

## root-30

- Notifications: deduped outbox → public-field notifications. Function EXECUTE is private by default; grant client RPCs explicitly; internal helpers are service_role only. CI requires postgres-owned app functions; platform-owner defaults remain unmodifiable.

## root-31

- Analytics: only `/api/public/track` → service-role `ingest_radar_event` (search events may carry a result count; zero-result text is stored normalised in `radar_search_misses`); read via admin `radar_metrics` / `unmet_searches_report`.
- Page feedback: only `/api/public/feedback` → service-role `tech_feedback_submit` (same-origin, body cap, fail-closed rate limit, hashed voter); admins read via `tech_feedback_report`. Why: anonymous writes never touch tables directly.

## root-32

- Integrations/ADR: secrets server env only; ok only after a passing test; external refs admin-approved; `fetchAdr` allowlisted, no redirects/raw HTML.

## root-33

- Webhooks: locked `webhook_channels`; service-only `webhook_claim_batch` lease; deliveries `dead` after 5 tries (admin `webhook_retry_dead`). Re-enabling needs channel URLs moved to env secrets first.

## root-34

- APIs read public data; `rk_` keys are hashed. Code reaches GitHub only via Git sync and the read-only usage discovery worker (below).

## root-38

- Dep audit: docs/DEPENDENCY-AUDIT.md. Dependency monitoring (docs/DEPENDENCY-MONITORING.md): read-only `scripts/dependency-scan.ts` (incomplete scans never clean; ci.yml gate blocks at moderate); HMAC+replay-protected `/api/public/dependency-scan` → service-only `dependency_scan_ingest`; admin-only recipients; notices off via `dependency_monitor_settings`.

## root-46

- Weekly summary: cron-auth in-app opt-in `weekly_digest`; opt-in email via `email-sender.server.ts`, 1/user/week (`digest_email_sends`).

## root-49

- ADR: `ADR_ALLOWED_REPOS` gates code hosts; token only to matching repos.

## Adoption reminders

- Evaluation reminders resolve account owners then `perm_can_quadrant` editors then active admins; public item fields only enter digests. Admin previews are read-only even when disabled; execution and opt-in email claims are service-only, feature-gated and delivery-held (`delivery_released`; owner released it for in-app reminders on 2026-11-17). History dates are read only through `history_date` (YYYY-MM = first of the month, unparseable ignored), matching `item-status.ts`. Why: dry runs and feature enabling must not bypass the hold, and one bad date must not stop the monthly run.
- The home-only Radix tour uses browser completion and feature/service-aware steps; Help replay never changes account/site preferences. Why: there is no appropriate existing per-account general preference store, and the entry/sign-in screen must never be blocked.

## Tickets and chat bot

- Tickets (Jira Cloud / Azure DevOps) are queued only by triggers on `gov_decisions`/`radar_change_events` into `ticket_queue` with public-safe facts (decision text only when public; no votes or people); `ticket_claim_batch` returns nothing until `ticket_connector.delivery_released` (owner-only, never from code), a passing test and the `ticketing` service; results only via audited `ticket_record_result` (dead after 5). Credentials are `TICKETING_*` env secrets; hosts are fixed patterns checked in SQL, server and UI. Why: the live-notification hold and outbound rules apply to every external write.
- The chat bot answers only signed Slack/Teams requests (signature before any database work), reads `radar_items_public` with the public key and is rate limited fail-closed. Why: an inbound integration must never widen what anonymous users can read. See docs/TICKETING.md and docs/CHAT-BOT.md.

## Usage discovery

- GitHub organizations store only an env-secret name (`USAGE_GITHUB_TOKEN[_SUFFIX]`); the read-only token is read server-side by `usage-discovery.server.ts`, sent only to `api.github.com` (redirects refused, capped reads, deadlines). The job claims one organization at a time with `usage_scan_claim`; every write passes the lease token (`usage_lease_check`), and only a complete listing deletes vanished repositories. Matching to technologies (exact normalized name or editor alias) happens at read time in `usage_report`; nothing writes `radar_items`; missing technologies link to the normal request form. Why: tokens are credentials, overlapping runs must not clobber each other, and the radar changes only through governance.

## Lifecycle data

- End of support, advisories and licence come only from the scheduled `lifecycle-refresh` job (`lifecycle_claim` lease → `lifecycle_record` → `lifecycle_finish`, service role, fixed host allowlist in `lifecycle-fetch.ts`); editors set only the lookup sources through the audited `lifecycle_set_sources`. A changed source clears the earlier facts. Owner end-of-support notices are held by `lifecycle_state.delivery_released` and committee licence notices by `gov_settings.notices_released`; neither is set from code. Advisory text never says a technology is safe. Why: public-source facts must not be hand-edited, a new package must never look like a licence change, and enabling the switch must not bypass the holds.

## Microsoft Teams

- Teams channels store only an env-secret name (`TEAMS_WEBHOOK_URL[_SUFFIX]`, `url=''`); the URL is read server-side, host-allowlisted, and a channel counts as ready only when enabled, tested `ok` and `teams_notifications` is on. Delivery always goes through `team_webhook_queue` (lease, retries, dead after 5) with public-safe `summary` facts only. Why: webhook URLs are credentials and request handlers must never post directly.

## Quarterly report and embed views

- The quarterly management report is generated on demand by admins/editors with their own session under `reports_activity`; the PDF code (`quarterly-report-pdf.ts`, `pdf-writer.ts`) is imported only on demand. Its optional email goes only through `email-sender.server.ts`, to admin-chosen recipients from the staged `quarterly_report_schedule` (off by default), never with an AI section. Why: the bundle budget, the central recipient policy and AI budgets must not be bypassed by a scheduled job.
- Embed views (`view=quadrant|ring|tech`) are search parameters on `/embed` only, reading public data; never add framable sub-paths. Why: `isEmbedPath` and `readsFullData` stay exact, so no other path can be framed or read role-holder data.
