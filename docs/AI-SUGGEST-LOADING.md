# AI Suggest and Radar loading verification — 2026-11-06

## Changes

- `src/routes/_authenticated/ai-suggest.tsx`: authenticated loader starts the existing server read into Query before page mount; Suspense shows fixed-size loading sections. Existing MFA wrapper remains outside the result view. Retry invalidates the route; mutation read-back invalidates the same account's query.
- `src/lib/ai-suggest-query.ts`: account-scoped query, no inactive retention, no mount refetch duplicating loader work. The server still validates authentication, feature and editing permission on every read.
- `src/components/AiSuggestLoading.tsx`: accessible fixed pending view for both report sections.
- `src/lib/scoped-read.ts`, `src/lib/radar-store-provider.tsx`: concurrent-only provider-local read sharing; items and config start together. Identity/audience generations discard old results and clear prior-account state. Existing pending config save guards, public projection, realtime and CAS mutation paths remain intact.
- `src/lib/scoped-read.test.ts`, `src/lib/loading-performance.db.test.ts`, `scripts/loading-performance-browser.py`, `scripts/db-test.ts`: durable regression coverage; browser acceptance runs alone against socket-only disposable database and local backend, never hosted fixtures.

## Verification

- 4 scoped-read and 4 existing AI Suggest report helper tests pass.
- 9 realtime application tests pass.
- 8 installed admin-only decision permission tests pass against an isolated database; editor/viewer/suspended/missing callers remain refused.
- `bun run test:db -- src/lib/loading-performance.db.test.ts` passes. Desktop admin (1280×1800) and mobile editor (390×844) see fixed loading space under delayed reads, then actual synthetic reports and working formula-safe Excel downloads. Viewer and guest cannot view suggestions; mandatory recovery MFA displays two-step verification instead of suggestions. No approval/rejection or AI run occurs.
- Radar startup in the isolated browser makes one item request and one config request, starting 2–3 ms apart. Earlier published traces made two of each and started config after rows completed.
- Screenshots stored under `/tmp/browser/loading-fix/`; automatic preview build and edited-file lint pass.

## Boundaries

No hosted migrations, config/data edits, mail, AI generation or publication. Timing figures above describe request ordering in controlled QA, not a promised improvement for every production visitor. Policy-based MFA remains unchanged; browser verification exercised the mandatory recovery-MFA branch without enrolment or codes. The production speed remains unchanged until explicitly approved publication.
