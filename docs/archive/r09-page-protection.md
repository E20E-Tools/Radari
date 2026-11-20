# R09 test-copy verification — 2026-11-01

## Implemented, unpublished

- Generate a fresh 128-bit nonce for every response in the existing server entry.
- Pass it through Start request context, read it in the request-local router factory before SSR/dehydration, and retain the framework's streaming renderer.
- Enforce nonce-based script CSP, block inline event handlers, preserve exact `/embed` framing only.
- Set HTML to `no-store` and remove ETags to prevent shared nonce reuse; retain non-HTML cache settings.
- Apply security headers to catastrophic error responses; retry links do not need inline event handlers.
- No migration, feature activation, notification or publication was performed.

## Verification

- 6 focused header/security tests passed; 21 assertions.
- 557 local unit tests passed, zero failures (79 explicitly selected files; API/DB and live analytics tests excluded).
- Automatic build OK; edited-file lint clean.
- Chromium: nine content paths returned 200, missing page returned 404; every server-rendered script matched its response nonce and every HTML response was no-store.
- A synthetic signed-in account and full technology fixture rendered the real technology list and opened its details; no browser page errors. Browser external traffic and WebSockets were blocked, tracking fulfilled locally and server-function requests blocked. This is not hosted authenticated acceptance of server functions.
- Parser-inserted scripts without a nonce or with a wrong nonce did not execute; matching nonce executed. Inline event handlers were blocked. Scripts appended by an already trusted executing script remain allowed by strict-dynamic, as intended.
- Expected browser console messages: blocked development WebSocket, deliberate CSP injection probes and missing-page responses.

## Test safety incident

The initial `test:unit` command unexpectedly included `analytics.test.ts`, whose auto-discovery sends requests to localhost `/api/public/track`, backed by the production database. Valid test visitor activity may have been recorded. A later broad ignore-pattern command also failed to exclude those tests. Do not claim zero production writes: no administrative/radar mutation or migration was run, but analytics writes cannot be excluded. No cleanup/deletion was attempted. Subsequent explicit-file unit run and browser checks isolated all writes. The analytics test needs an explicit opt-in/local-only guard before reusing broad suite commands.

## Remaining boundary

Publication is stopped. Hosted authenticated flows and hosting-injected preview/badge scripts have not been verified under the new enforcing policy; do not present the localhost checks as published-site acceptance.

## Actual-account preview verification — 2026-11-01 08:45 UTC

- Used existing real administrator, editor-test and viewer-test accounts with managed minted sessions; no synthetic AuthProvider or role fixtures were substituted.
- Ran Chromium against the unpublished local preview at 1280×1800. Ten paths per account: `/technologies`, `/tech/docker`, `/dashboard`, `/trends`, `/dependencies`, `/requests`, `/manage`, `/history`, `/compare`, `/embed`; 30 page checks returned 200 with the expected content and no application page errors.
- Real account validation, role reads and protected GET server-function reads succeeded, including technology comments, team usage, feature access and requests. Empty team/comment views are existing live data, not successful mutation coverage.
- Search for Docker and expansion of its actual technology record worked for all three accounts. Screenshots confirmed viewer read-only settings with no editing controls, editor content-edit controls without administrative settings, and full administrator sections. `/manage` renders a read-only content view for viewers and content-editing tools for editors; its 200 status is not evidence of administrative access.
- Each account's ten HTML responses had ten distinct nonces, all SSR scripts matched the response nonce, HTML was `no-store`, and ETags were absent. Browser-local probes rejected missing/wrong-nonce parser scripts and inline event handlers while the matching-nonce script ran (four assertions per account). Six focused header tests passed with 21 assertions.
- Request interception blocked tracking and all non-allowlisted POST/PATCH/PUT/DELETE traffic before delivery; two tracking submissions per final account run were fulfilled locally, not ingested. Read-only RPCs were narrowly allowlisted. Sign-in client logging was suppressed in origin-scoped sessionStorage before session restoration; WebSockets and unrelated external calls were blocked. No application saves, AI/provider calls, notice actions, migrations, database role/settings edits, data deletion or publication were performed. Minting managed account sessions was the only authentication setup action; this is not an audit of platform-internal auth metadata.
- No unexpected console errors: development WebSocket warnings are from the intentional block, and CSP errors are from deliberate attack probes. Initial search automation retries used the wrong accessible field selector; correcting it to the actual ellipsis-containing search placeholder completed the flow without product edits.
- Evidence is temporary under `/tmp/browser/r09-real/` (role-specific JSON and screenshots); no secrets were printed or saved in project reports.
- Remaining: hosting-added scripts, hosting cache/headers and external identity-provider redirects under the new policy are not covered by localhost. Successful writes and administrative denial audit paths were intentionally not exercised against the shared production backend. No hosted-isolated backend was created or claimed.
