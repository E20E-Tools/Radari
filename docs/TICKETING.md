# Tickets for committee decisions (Jira Cloud / Azure DevOps)

When the committee records a decision (approved, approved with conditions, rejected, changes
requested) or a technology moves to Hold, the radar can create a ticket in Jira Cloud or Azure
DevOps with the decision, the technology and a link back, and store the ticket key and status.

**Status:** built and tested; the database part is staged in
`supabase/pending/ticketing_chat_integrations.sql` and not applied. Off by default, and delivery is
held until the owner releases it. See [open items](OPEN-ITEMS.md).

## How it works

1. Database triggers on `gov_decisions` (insert) and `radar_change_events` (a move into Hold) add
   one row per event to `ticket_queue` — only while the `ticketing` service is on, the connector is
   enabled and its event list includes the event. A failed enqueue never blocks the committee or
   radar write.
2. The queued summary holds public-safe facts only: technology name, outcome, committee item
   number, proposed ring, the decision text and conditions **only when the decision is public**,
   and for Hold moves the previous ring and the move reason. Never votes, voters or people.
3. The `/api/public/jobs/ticketing` job (cron secret) claims due rows with `ticket_claim_batch`
   (lease, `FOR UPDATE SKIP LOCKED`). The claim returns nothing unless the connector is enabled,
   its connection test passed, the service is on **and** `delivery_released` is true.
4. Each call has a 10 s end-to-end deadline, refuses redirects, reads at most 64 KB of JSON and
   never stores or logs the remote body. The ticket link is rebuilt from the saved settings, not
   taken from the response.
5. `ticket_record_result` stores the key, link and status, or backs off (Retry-After or
   1, 2, 4, 8 minutes) and marks the row `dead` after 5 attempts. Every attempt is written to
   `admin_activity`. Admins can Retry or Discard rows in the settings card.
6. The same job refreshes the status of sent tickets (at most hourly, for 90 days) with read-only
   calls.

## Setup (owner)

1. **Approve and apply** `supabase/pending/ticketing_chat_integrations.sql` (move it into Drizzle
   history byte-for-byte, rule root-57). Rehearsal:
   `bun run test:db:current src/lib/ticketing-chat.db.test.ts`.
2. **Create a least-privilege account** and add the server env secrets (never in the database):
   - Jira Cloud: a dedicated service account with "Create issues" and "Browse projects" on one
     project only. Secrets `TICKETING_JIRA_EMAIL` and `TICKETING_JIRA_API_TOKEN`.
   - Azure DevOps: a PAT with **Work Items (Read & write)** only, scoped to one organisation, short
     expiry. Secret `TICKETING_AZDO_PAT`.
3. **Switch the service on**: Settings → System → Features → "Tickets for committee decisions".
4. **Configure** in Settings → Integration Center → Code & work tracking → "Tickets for committee
   decisions": tracker, site (`company.atlassian.net`) or organisation/project, issue or work item
   type, and which events create tickets. Only `*.atlassian.net` sites and `dev.azure.com`
   organisations are accepted (checked in the browser, the server and SQL).
5. **Test connection** (one read-only project lookup; creates nothing), then **Turn on**. Changing
   the target resets the test; a failing test turns the connector off.
6. **Release delivery** (owner decision, live-notification hold):
   `UPDATE public.ticket_connector SET delivery_released = true WHERE id = 1;`
   Until then events queue but nothing is sent. Review or discard the queued backlog first.
7. **Schedule** `POST /api/public/jobs/ticketing` with `Authorization: Bearer <CRON_SECRET>`, e.g.
   every 5 minutes.

## Turning it off

Switch the connector off in the card (or the service off in Features): nothing new is queued and
nothing is claimed. Queued rows remain for review; discard them if they should never be sent.

## Known limits

- If the provider created a ticket but its answer was lost (timeout after creation), the retry can
  create a duplicate. Rows store the key once known; check the tracker's `tech-radar` label.
- One target (project) for all events.
- A committee decision that moves a technology into Hold creates two tickets (the decision and the
  Hold move). Untick "Technology moved to Hold" if only decisions should create tickets.
