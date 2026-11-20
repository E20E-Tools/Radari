# R03 isolated concurrency and account-flow verification

## Scope and environment

Rehearsal only. No installed migration, shared database access, production Auth
operation, activation, publication or deletion of existing data. Test cases set
the execution flag **only inside disposable PostgreSQL**, not the app backend.
The runner starts real PostgreSQL 17.9 on a Unix socket with TCP listening disabled,
uses the committed schema and Auth stand-in, and rejects absent/mismatched
disposable markers. Each new concurrency/account case clones that local database;
no row cleanup/deletion is used by these new cases. The runner discards its
temporary local cluster after testing.

## Reproduced defects and fixes

Before fixes, the five new overlapping tests produced **1 pass / 4 failures**:

1. Two workers could both authorize the same token. Authorization now atomically
   records `dispatched_at`; the second authorization is rejected.
2. A dispatched attempt labelled `apply_failed` could rotate its token and permit
   another external attempt. Every failure after dispatch becomes `uncertain`;
   dispatched attempts and reconciliation holds cannot retry.
3. `hold` appended evidence but did not stop queued authorization/late finish.
   It now durably sets `reconciliation_hold`, preserving the reservation and
   rejecting both operations. Completed reconciliation fences queued dispatch too.
4. Rollout flag changes did not wait for the dispatch advisory lock. Updates and
   deletion now share that lock, reject outstanding applying/failed executions
   and refuse removing the configuration. Claim reads rollout **after** locking.

Null retry intent is explicitly rejected. No timeout steals a claim. A definite
failure can rotate a token only **before dispatch**, and a queued old token fails.
Completion uses the same lock and a late failure cannot overwrite completed work.

## Actual test boundaries

`identity-concurrency.db.test.ts` launches two independent `psql` connections.
The first reaches an explicit output barrier while holding its transaction; the
test then observes the second connection's `pg_stat_activity.wait_event_type =
'Lock'` before releasing the first. Thus these are verified overlapping sessions,
not two statements executed sequentially or timing-only sleeps. Statement/barrier
deadlines bound failed tests. Token output is never logged by these tests.

Seven races cover duplicate dispatch, dispatched failure/retry, hold/authorize,
completed reconciliation/authorize, rollout/dispatch, rotation/stale authorize,
and role changes/dispatch. Final state is read from the isolated database.

`identity-account-flow.db.test.ts` runs the **actual shared** `executeIdentity`,
`runIdentityMutation` and `authorizeIdentityMutation` with real local claim,
authorize, finish, reconciliation, audit and session RPCs.
The actual shared claim/authorize/finish calls execute as the local `service_role`,
not just as the fixture-owning database user; denial ACLs remain tested separately.
Its Auth transport is
an explicit local stand-in: email/suspension update disposable `auth.users`, and
reset-mail sending is simulated without delivery. It checks:

- Email/suspension/password flows complete and duplicate execution performs zero
  Auth transport calls; the target still exists.
- Email succeeded but sessions/completion failed: result is not success; final
  account state reads back and independent reconciliation completes without replay.
- Uncertain reset-mail delivery stays held and is never resent.
- Unreserved create/email/password/suspend/reactivate/delete all make zero Auth
  transport calls with execution enabled in the isolated database.

This does **not** run the hosted TanStack handlers, real Auth HTTP API, identity
provider, MFA, mail delivery or published Worker. It must not be presented as
hosted end-to-end certification of those boundaries.

## Recorded results, 2026-10-31

- Overlapping-session concurrency: **7 passed**, 0 failed/skipped, 61 assertions.
- Actual shared executor/gate + isolated account/session read-back: **12 passed**,
  0 failed/skipped, 52 assertions.
- Third-admin/R03 acceptance including component/RPC: **71 passed**, 0
  failed/skipped, 157 assertions.
- Existing-model disposable regression including U12: **280 passed**, 0
  failed/skipped, 570 assertions.
- Unit suite: **503 passed**, 0 failed; 3 optional live-ingestion tests deliberately
  not run. Edited-file lint passed; automatic preview build reports OK.
- Total isolated DB acceptance/regression: **370 passing tests**, no skips.

## Repeatable commands

Run separately, so each suite gets a pristine rehearsal cluster:

```sh
bun run test:db src/lib/identity-concurrency.db.test.ts
bun run test:db src/lib/identity-account-flow.db.test.ts
bun run test:db src/lib/admin-action-approval.db.test.ts
bun run test:db
bun run test:unit
```

Rehearsal suites remain explicitly selected, excluded from ordinary existing-model
regressions. Do not install rehearsal SQL or edit prior migration history.

## Remaining blockers before any activation

1. **Already-dispatched Auth requests cannot be cancelled/fenced by PostgreSQL.**
   One-shot authorization prevents new replay but cannot stop a paused worker
   that already received permission. Quiescence is still an operator assertion;
   do not complete/unlock until independent evidence proves every worker stopped.
   There is no downstream idempotency proof or automatic timeout unlock.
2. **Legacy/create/nonadmin paths are contained, not durably serialized.** Enabled
   rollout denies them; disabled/pre-migration compatibility can still race role
   or flag changes. An old published caller bypasses the new gate entirely. A
   compatible drain/cutover and reviewed durable direct-operation protocol remain
   required. The rollout trigger is not proof legacy Auth work has drained.
3. **Operational independent approval is not cryptographic two-party approval.**
   Service-only reconciliation receives reviewer identities and an incident ref;
   signed approval evidence and service-operator controls need separate review.
4. **Hosted isolated acceptance remains unavailable here without approved setup.**
   Actual handler authorization, MFA/recovery, external Auth/session termination,
   reset-origin safety and mail delivery need an explicitly approved isolated
   deployment and disposable accounts. No production probes are authorized.
5. New generated RPC contracts, allowlist and compatible additive migration are
   still staged. Execution stays disabled; publishing and deletion stay stopped.
