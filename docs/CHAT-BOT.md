# Slack and Teams radar lookup ("/radar kubernetes")

People type `/radar kubernetes` in Slack, or `@Radar kubernetes` in a Microsoft Teams channel, and
get the ring, quadrant, guidance (when to use / when not to use, else the rationale), the
recommended alternative and a link to the technology page.

**Status:** built and tested; off by default (`chat_bot` service). The only database change is the
service row in `supabase/pending/ticketing_chat_integrations.sql`. See [open items](OPEN-ITEMS.md).

## Rules

- **Public data only.** Lookups use the public (publishable) key against `radar_items_public`, so
  RLS returns exactly what the public radar shows (with `approved_only` on, the current edition).
  Internal fields (champion, teams, security status, review dates, ADRs) are never selected.
- **Signed requests only.** Nothing touches the database before the signature check.
  - Slack: `X-Slack-Signature` = `v0=` HMAC-SHA256(signing secret, `v0:<timestamp>:<raw body>`),
    timestamp within 5 minutes.
  - Teams outgoing webhook: `Authorization: HMAC <base64>` = HMAC-SHA256(base64-decoded security
    token, raw body); the activity `timestamp` must be within 5 minutes.
- **Rate limited, fail closed.** `api_rate_hit_window`: 120 lookups per minute per Slack workspace
  or Teams tenant, then 10 per minute per user (hashed keys with a daily salt). When the limiter
  cannot be checked the bot answers "try again".
- **Bounded input.** Slack bodies ≤ 8 KB, Teams ≤ 32 KB; the query keeps letters, digits, spaces
  and `. + # / -` (max 60 characters), so it cannot inject PostgREST filter syntax.
- Slack answers are ephemeral (only the person who asked sees them). Mentions and Markdown in radar
  text are neutralised in both platforms. Responses are `no-store`.
- Answers are replies to the platform's own request; the bot never posts on its own.

| Endpoint                 | Method | Body cap | Auth                        | Off / not configured |
| ------------------------ | ------ | -------- | --------------------------- | -------------------- |
| `/api/public/chat/slack` | POST   | 8 KB     | Slack v0 signature          | 404 / 503            |
| `/api/public/chat/teams` | POST   | 32 KB    | Teams outgoing-webhook HMAC | 404 / 503            |

## Setup (owner)

1. Approve and apply the staged SQL (it registers the `chat_bot` service, off).
2. **Slack**: create a Slack app → Slash Commands → `/radar`, Request URL
   `https://radar.e20e.tools/api/public/chat/slack`. No OAuth scopes beyond `commands` are needed.
   Copy the app's **Signing Secret** into the server env secret `SLACK_SIGNING_SECRET`.
3. **Teams**: in the team → Manage team → Apps → Create an outgoing webhook named `Radar`, callback
   URL `https://radar.e20e.tools/api/public/chat/teams`. Copy the security token shown once into
   `TEAMS_OUTGOING_WEBHOOK_SECRET`. Teams issues one token per team and the bot accepts one
   token, so it answers in one team.
4. Switch on Settings → System → Features → "Slack and Teams radar lookup".
5. Try `/radar help` and `/radar kubernetes`.

To stop it, switch the service off (requests get 404) or remove the secret (503).
