# Improvement batch B — Radar assistant

## Delivered

- Authenticated same-origin `POST /api/assistant` returns SSE through the TanStack server-route boundary. It verifies signed-in claims, current `ai_assistant` availability and the permission-matrix service gate before admission. The existing complete-answer RPC retains `requireSupabaseAuth` and `featureGuard("ai_assistant")`.
- Both transports use one server-only runner: active-account check, per-account rate guard, unchanged scope protection and `buildForwardTurns`, model-priced `beginAi`, `safeProviderFetch`, bounded provider SSE, and `finishAi` settlement. Public technology context remains exclusively `radar_items_public`; config reads remain restricted to settings/categories. No model, output limit, CSP or authorization policy changed.
- Progressive safe deltas replace waiting for the complete answer. Split citation markers are buffered and real citations resolve against retrieved public items; terminal events contain reply, refs, evidence, log ID and remaining allowance. Malformed/invented markers are removed. Unsettled results are never marked successful.
- Stop aborts the provider signal; partial usage is recorded as estimated when necessary. The response cancellation callback awaits the runner, and Nitro's Worker Request `waitUntil` hook keeps cleanup alive after disconnect. All post-admission exceptions settle/release or use the existing audited unsettled-usage path. Remote provider cancellation/billing is not guaranteed by local abort.
- The UI shows typing only before text arrives, retains partial output on Stop/transport error, announces completed answers politely rather than each token, and scrolls only when already near the bottom. New-conversation is disabled during a running answer; sign-out/unmount aborts the stream.
- A stream transport failure before any text falls back once to the existing RPC with the same request/idempotency key. It never replays after text, explicit Stop, or a terminal budget/provider refusal. Existing admission safeguards still govern that fallback.
- Four client-computed starter questions use the loaded radar/category store. Daily allowance appears after a successful answer; staff's existing `-1` allowance displays no personal limit, while zero disables input and shows the UTC reset. `user_daily_quota` refusals use the server-provided retry interval. Starting a new conversation does not reset allowance.
- No extra allowance request was added: inspected `ai_usage_policy()` returns configured limits only, not the caller's consumption/remaining count. Showing a pre-question number from it would be inaccurate.
- Retrieval adds curated English/Arabic aliases, compact name variants, bounded Damerau-style adjacent-transposition matching, Arabic normalization, configured quadrant labels and ring/avoid filters. Query-local fuzzy memoization and identity-keyed public search fields keep repeated 2,000-item searches fast. No external retrieval or embeddings.

## Verification

- Focused retrieval/history/citation/fallback tests: 35 passed.
- Existing real AI entry-point suite plus progressive/cancellation coverage: 81 passed; fake transport and database only. Tests verify reported vs estimated usage, called-model pricing, budget refusal and exactly one settlement per hold, including Stop and pre-aborted requests.
- Authenticated SSE boundary tests: 5 passed, covering anonymous/invalid claims, disabled feature/denied service, cross-origin/oversized requests, private terminal metadata and cancellation awaiting settlement/runtime lifetime hook.
- Full unit suite: 1,465 passed (1,379 shared + 86 isolated-process), zero failures. Full `bun run lint`: exit 0 in 13.50 seconds, zero errors; seven pre-existing non-blocking warnings unchanged. Standalone Prettier check passed. Preview's final automatic typecheck/build reported `build OK`; no manual build/typecheck was run under the platform's automatic-check requirement. `git diff --check` passed.
- Retrieval fixture enforces median warm lookup below 5 ms for 2,000 items. A separate varied-name typo probe measured sub-5-ms warm lookups after initialization; cold normalization/JIT can take longer and is not claimed to be under 5 ms.
- Isolated browser: real `AssistantChat` and stream consumer with a synthetic signed-in viewer/public radar and delayed browser provider stub; external requests denied. Passed progressive text, pre-token typing, Stop, exactly-one fallback, four starters, remaining/zero/reset, allowance surviving new conversation, no raw `[ref:]` DOM exposure, final-only polite announcement, scroll preservation and 375px width. No paid AI, credentials or hosted reads/writes.
- Screenshots: `/tmp/browser/batch-b/progress.png`, `complete.png`, `phone-zero.png`; runner log in the same folder. Reproduce with `python3 scripts/archive/assistant-improvements-browser.py` against the existing local preview.

## Files and limitations

- Chat: `src/components/AssistantChat.tsx`; shared runner/boundary: `assistant-run.server.ts`, `assistant-api.server.ts`, `src/routes/api/assistant.ts`; pure wire/retrieval/starter helpers and their tests in `src/lib/assistant-*`.
- Existing provider-caller/usage regression tests point to the shared runner rather than the former inline RPC implementation. Transport mocking runs in a separate process to prevent contamination of other unit tests. Existing feature registry owns the new API under the original Archy switch.
- No database schema changes, migrations, hosted configuration/data changes or publication.
- A deployed Worker disconnect, real provider token/billing behavior and a real paid answer were intentionally not exercised; runtime lifetime attachment was verified against the installed Nitro adapter source and unit-tested through the Request hook. The browser test is isolated component/transport acceptance, not a claim of a production end-to-end provider test.
