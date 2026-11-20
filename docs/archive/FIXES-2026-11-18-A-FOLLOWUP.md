# Batch A follow-up — 2026-11-18

## Part 1 — approved review-date sync

- Applied `0120_review_date_sync.sql` with the staged statements unchanged (tool adds a final newline). No access policies or feature flags changed.
- Read-only live verification: 24 stewardship rows, zero missing/mismatched dates; all four sync triggers enabled (three helper functions, plus the stewardship BEFORE-insert trigger); `technology_review_limit` enabled. All three helpers deny EXECUTE to anon/authenticated.
- Disposable rehearsal: 6/6, including authenticated non-admin viewer owner calling `review_complete`; both dates advance by 180 days and last-reviewed advances with both guards active. Initial fixture duplicate viewer role fixed with ON CONFLICT, not by changing permissions.
- Removed the approval gate from OPEN-ITEMS. Pending SQL retained as historical approved source; test now loads numbered migration.
- Required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; preview build OK.

## Part 2 — central test-account email protection

- Central `emailRecipientAllowed` resolves Auth users through admin getUserById or paginated listUsers; only app_metadata.test_account === true suppresses delivery. Logs use masked addresses and reason test_account. Live read-only count confirms 12 marked accounts; no real delivery was attempted.
- All app sender paths reuse it; credential resets and self-service reset now use the same sender boundary while retaining Auth recovery transport/template. Public reset validates email, applies fail-closed anonymous rate limiting, and always returns the same non-enumerating result. In-app notifications unchanged.
- Lookup failure intentionally preserves existing delivery behavior as requested; this is not a fail-closed guarantee during an Auth lookup outage. Reserved invalid addresses still skipped.
- Email sender tests 7/7 using mocked lookup and delivery only: test skip, normal delivery, ignored user-editable metadata, lookup failure and shared Auth-reset boundary. Required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0. An exploratory Vitest run cannot execute bun:test; the project's Bun runner passed.
- Files: email-sender.server/test, credentials.server, password-reset.functions, auth route, AGENTS and notification memory. No sender configuration, flags, queues, or hosted settings changed.

## Part 3 — typed RPC groups

- Group 1: assessments + request SLA + request advice (four modules): seven RPC call sites now use generated Args/Returns; one documented nullable assessment schedule exception. No runtime argument, middleware, authorization or return mapping changes. Typed helper test now also rejects incomplete assessment arguments at compile time.
- Group 1 required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; preview build OK.
- Group 2: insights + metrics now use typed names/arguments (six calls); members keeps two explicitly commented loose calls because R18/R03 functions are staged and absent from generated types. Existing JSON result casts remain result-shape boundaries, not untyped RPC arguments.
- Group 2 required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; preview build OK.
- Group 3: security audit, event recording and protected settings now use typed names/arguments. Nullable event context, search filters and optional independent review are documented per function. Security settings JSON payload casts preserve the existing boundary; generated protected RPC contracts replace the stale staged-only comment.
- Group 3 required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; disposable security audit/settings 33/33 (exit 0); preview build OK.
- Group 4: health/error monitoring RPC boundaries use generated arguments and returns; nullable latency/code and stack/request identifiers documented. Removed the existing non-null result assertion with an unreachable missing-result guard. Timeouts, incidents and logging unchanged.
- Group 4 required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; ops DB 13/13 and reminder DB 11/11, both exit 0; preview build OK. Combined DB invocation refused by isolation guard; reran separately, no weakening.
- Group 5: credentials + request update/evaluation/committee-pack email RPCs typed (six calls), with a documented nullable technology link for account notices. Existing claims, sending holds and result persistence unchanged.
- Group 5 required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; preview build OK.
- Group 6 (AI cost and suggestion subgroup): ai-cost.functions, ai-suggest.functions and ai-suggest-accept converted (11 calls), including atomic acceptance and its unchanged fallback. Budget/settlement modules are deliberately a separate remaining subgroup, not counted as done.
- Group 6 required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; preview build OK; no paid AI calls.
- Group 7: evaluation reminder settings, governance, rate limiting, comments, public relations and service-level hooks converted. Existing permission decisions, fallback reads, limits and feature holds preserved.
- Group 7 required checks: typecheck 0, lint 0, test:unit 0, check:migrations 0; preview build OK.

## Clean checkpoint and remaining work

- Part 1 commit: `6389ac27`; part 2: `4a45d706`. RPC commits: group 1 `c5bd78b3`, group 2 `8f18d60d`, group 3 `f0d949da`, group 4 `095ccea7`, group 5 `3e79875d`, group 6 `a0a5c5f2`, group 7 `47b367b4`.
- Remaining unsafe/broad RPC invocation inventory: 32 detected sites (TypeScript AST: broad string/unknown signature, loose rpc/call wrapper, or invocation containing as never/as unknown), plus the separate staged R03 member call through an unparameterized client = **33 known remaining untyped/unsafe call sites**. This excludes typedRpc's internal cast and ordinary generated typed calls; it is not a claim that every other raw call is schema-typed. Broader inventory has 132 direct/loose invocation sites not yet routed through typedRpc, including many already generated/narrowly typed calls.
- Remaining groups: AI budget/JSON/protection/trends and monthly review; recovery/identity/staff and staged compatibility; requests/technology requests, teams/webhooks/integrations; remaining permissions and other UI/API wrappers. Two member calls intentionally stay loose because their R18/R03 functions are not in generated schema. No unfinished code remains at this checkpoint; part 3 is not complete.
- Final browser read-only check: sign-in form renders, no page errors, GET /api/public/health returns 200 with exactly status ok and no-store. Password reset was not submitted, to avoid sending real mail. Central reset suppression was verified through mocked transport only.
- No publishing, feature-flag changes or sending activation; applied 0120 is the only hosted change. All completed groups have four required exit codes 0; lint retains pre-existing warnings.
