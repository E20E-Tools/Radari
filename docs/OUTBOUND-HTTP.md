# Outbound HTTP hardening

All server-side outbound requests go through `src/lib/http-guard.ts` helpers.

| Call                                                   | Deadline                                                                                 | Body limit                                                                      | Redirects                            |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------ |
| AI providers (`fetchWithBudget` + `safeProviderFetch`) | admin `timeout_ms`, end to end: DoH lookup, connect, headers, retry wait, stream reading | SSE: 4 MB raw, 256 KB per event, 512 KB pending buffer; output caps per feature | refused                              |
| DNS-over-HTTPS (`makeDohResolver`)                     | caller deadline + 3 s per query                                                          | 64 KB, shape validated                                                          | refused                              |
| Archy official-docs search (`fetchDocsPage`)           | 10 s end to end incl. DNS and body                                                       | 600 KB; HTML or plain text only                                                 | same site only (≤3, each re-checked) |
| ADR viewer (`fetchAdrRaw`)                             | 10 s end to end incl. DNS and body                                                       | 400 KB                                                                          | refused                              |
| Email (Resend)                                         | 15 s                                                                                     | body discarded                                                                  | refused                              |
| Team webhooks                                          | 10 s                                                                                     | body discarded                                                                  | refused                              |
| Tickets (Jira Cloud / Azure DevOps, `ticketCall`)      | 10 s end to end incl. body                                                               | 64 KB JSON, never stored or logged                                              | refused                              |
| GitHub usage discovery (`usage-discovery.server.ts`)   | 8 s per request inside a 50 s run (25 s for Scan now)                                    | list 2 MB, tree 4 MB, manifest 512 KB; ≤600 calls per org                       | refused                              |
| GitHub connection test                                 | 8 s                                                                                      | body discarded                                                                  | refused                              |
| Help booklet download                                  | 15 s to headers                                                                          | streamed through                                                                | refused                              |
| Lifecycle lookups (`fetchLifecycleJson`)               | 10 s end to end incl. DNS and body                                                       | 3 MB; JSON only; hosts `endoflife.date`, `api.osv.dev`, `api.deps.dev` only     | refused                              |
| AI release-notes page (`fetchDocsPage`)                | 10 s end to end incl. DNS and body                                                       | 600 KB; HTML or plain text only                                                 | same site only (≤3, each re-checked) |

- `fetchWithBudget().cancel()` clears the timer, aborts the request and cancels the response body. It runs automatically when the initial request throws; the first body is cancelled before any retry.
- `sseData` cancels its reader whenever iteration stops early (limit hit, consumer `break`, abort).
- AI JSON replies are validated at runtime against the same strict schema sent to the provider (`validateJson`); mismatches are logged as `schema_mismatch` and no result is returned.

## Diagram rebuild (GitHub workflow_dispatch)

`src/lib/architecture-rebuild.server.ts` sends one `POST` to the fixed host `api.github.com` (`/repos/<owner>/<repo>/actions/workflows/architecture-diagrams.yml/dispatches`) when an admin presses Rebuild code diagrams: repository and branch are checked against strict patterns, redirects are refused, the call has an 8 s deadline (`fetchWithTimeout`), only the status is read, and the token is never logged or returned. Admin-only, 3 an hour per admin, audited as `architecture.rebuild`.

## Residual risk: DNS rebinding

The runtime `fetch` (Vercel Node.js functions in production, Cloudflare Workers on that build) resolves hostnames itself and is not pinned to an address we checked. The DoH private-address check is therefore defence in depth only: a hostile authoritative DNS server could answer differently between the check and the connection. The controls that actually prevent SSRF are:

1. Exact HTTPS host allowlists (`AI_PROVIDERS` / `checkProviderUrl`, ADR host + repository allowlists, webhook URL validation).
2. Redirects are never followed.
3. Provider and integration URLs are admin-only settings.

Do not weaken these allowlists on the assumption that the DNS check covers rebinding.

On Vercel's Node.js runtime (unlike Workers) a fetch could be pinned to the checked address with an undici dispatcher `connect.lookup`; that is possible future hardening for the editor-supplied documentation links (`docs-fetch.ts`), not a reason to relax the controls above. Those fetches are https-only, so a rebinding target would also need a valid certificate for the hostname (review 2026-11-27 L9).

## Inbound request checks (Nov 2026 review)

- **Client IP** (`trustedClientIp` / `clientIpSource` in `analytics.ts`; review 2026-11-27 H1): only
  the header the hosting edge overwrites is read. On Vercel (production, `VERCEL` set at runtime) that
  is `x-vercel-forwarded-for`, then `x-real-ip`; on the Cloudflare Workers build it is
  `cf-connecting-ip`. Any other host trusts no header unless `CLIENT_IP_SOURCE` (`vercel` /
  `cloudflare`) names the edge in front of it; it cannot override a detected Vercel runtime.
  `x-forwarded-for`, `true-client-ip` and the other platform's header are never read, so a client
  cannot pick its own rate-limit key. Values are strictly parsed (`ip-address.ts`; lists are
  refused); IPv6 is canonicalised (RFC 5952) and grouped to its /64, IPv4-mapped IPv6 collapses to the
  IPv4 address. A missing/invalid header shares one `untrusted` bucket.
- **Origin** (`/api/public/track`): exact origin match (scheme, host, port); `null` and malformed
  origins rejected; missing Origin allowed (non-browser) but still rate limited.
- **Rate limits**: `api_rate_hit` fails open for public reads (radar, v1, csp-report) to keep the
  public radar available during a database fault. The only public write, `/api/public/track`, has an
  independent limit inside `ingest_radar_event` (dedupe + per-client throttle) that cannot fail open,
  because a database fault also fails the write. Git auth and cron jobs fail closed (cron secret).
- **Public endpoint matrix**: radar/v1 are GET (+OPTIONS for v1) with bounded queries and row
  limits, wildcard CORS, no credentials; track and csp-report are POST with 1 KB / 8 KB body caps and
  schema validation, no CORS; jobs are POST with cron authentication. Unlisted methods return 405.
- **SSRF**: provider and ADR addresses must be global unicast per `isGlobalAddress` (rejects
  loopback, private, link-local, CGNAT, multicast, documentation, reserved, 6to4/Teredo, local-use
  NAT64 and mapped/NAT64 forms of blocked IPv4). ADR sources may not be IP literals. Every outbound
  call uses `redirect: "manual"` and refuses 3xx; credentials go only to exact allow-listed hosts.

- **Chat bot** (`/api/public/chat/slack`, `/api/public/chat/teams`): POST only, 8 KB / 32 KB caps,
  platform signature (Slack v0 or Teams HMAC, 5-minute window) verified before any database work,
  fail-closed per-workspace and per-user limits, reads only `radar_items_public` with the public
  key, no CORS. See docs/CHAT-BOT.md.
- **Ticket hosts**: only `<site>.atlassian.net` and `dev.azure.com/<org>` built from settings that
  SQL CHECKs, the server and the browser all validate; credentials go to those hosts only.

## Monitoring (error reports in, health checks out)

- **`/api/public/client-error`** (POST, no CORS): exact-origin check, 8 KB body cap, strict schema (unknown
  fields rejected), `api_rate_hit` per client, always marked untrusted and capped at low/medium severity.
  Messages and stacks are redacted (`error-monitoring.ts`) before storage and again in the database.
- **Health checks** (`health-checks.server.ts`): only the project's own database and auth health endpoint are
  probed, with `http-guard` deadlines, `redirect: "error"` and no response bodies kept. AI, email and webhook
  health comes from recent real ledger outcomes (never a live send, customer webhook or paid generation);
  no recent activity reports Unknown. No keys, internal URLs or provider text are stored or displayed.
- **No external sink**: error records stay in-app only; nothing is forwarded to outside trackers.
