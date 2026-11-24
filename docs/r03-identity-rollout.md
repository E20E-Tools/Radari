# R03 implementation and compatible-rollout status

> **2026-11-24:** installed in V2 as migration 0146 with the owner's approval, `admin_identity_rollout.execution_enabled = false`. The text below is the earlier rehearsal record; enabling external execution still follows "Compatible rollout" steps 5–6.

R03 is staged, not applied to the shared backend and not published. Its SQL is
`supabase/tests/r03-admin-approval.sql`, loaded only by the explicitly requested
R03 disposable test. It is not an installed migration. Do not treat this as a
completed production security fix.

## Implemented and tested

- Account-action queue with 24-hour expiry, third-admin decisions, no self approval,
  active requester/approver verification and last-admin protection.
- Role demotion only through a locked approved request; combined demotion/email
  editing returns pending before changing credentials.
- Service-only claim/finish protocol; tokens are not readable by authenticated
  accounts. Operational tables have no client grants or policies.
- One reserved external operation at a time. Concurrent claims cannot both win;
  reserved or failed external work prevents conflicting role writes.
- A successful retry gets a new token; unknown Auth outcomes cannot be retried
  blindly. Failed/abandoned reservations remain locked for operator reconciliation.
- Deletion execution is always refused, even for an approved deletion request.
- Credential target classification includes demotions within seven days and
  fails closed if its required protected reads fail.
- Settings approval controls and pending notices preserve confirmations.

## Verification, 2026-10-31

- R03 disposable acceptance (16:58 UTC continuation): **52 passed**, zero failures/skips, 117 assertions.
- Existing-model isolated regression including U12: **280 passed**, zero
  failures/skips, 570 assertions.
- Unit suite: **485 passed**, zero failures; three optional live-ingestion tests
  not run. Lint passed; automatic preview build reports OK.
- The browser mounted the real approval component and confirmation with the
  existing theme. Its transport redirected to real RPCs on the disposable DB;
  third-admin confirmation completed a demotion and reread `viewer` from SQL.
  Cancellation preserved the admin role; completed decisions exposed no approval
  buttons, and failed execution displayed operator review without a Retry control.
  No hosted session or external network/API write was permitted. This verifies
  the isolated component/RPC flow, **not** a hosted server-function/Auth rollout.
- External Auth writes are not exercised against production, and no live
  accounts, radar rows or migration history were changed in this continuation.

## Follow-up findings and corrections, 2026-10-31 16:46 UTC

Reproduction exposed three actual rehearsal defects: a demotion could overwrite
a newer role, PostgreSQL's nullable CHECK accepted a demotion with no role, and
a null approval decision could be recorded as approved. Regression tests first
failed on those paths; locked target revalidation and explicit null checks now
reject them. Null completion is rejected too. These SQL edits are **only in the
rehearsal**, not migration history or the shared database.

Credential compatibility now distinguishes an absent pre-migration table from
an existing table missing its configuration: the latter and other outages fail
closed. The rehearsal installs an explicit disabled flag. Five unit cases cover
absent/disabled/enabled/missing/error states. Failed account operations no longer
offer a blind Retry; the server already persists their failure as `uncertain`.
The service-level definite-failure retry remains tested with token rotation;
an old token cannot complete the new attempt.

New DB checks include suspended approver/requester boundaries, distinct credential
requester/target denials, duplicate decisions, private tokens/rollout grants,
recently-demoted target protection and malformed intent. Existing concurrent
claim and last-admin guards still pass. Auth side effects remain simulated:
partial success and completion failure tests establish no premature success,
not actual hosted email delivery or session revocation.

## Credential reservation follow-up, 2026-10-31 16:58 UTC

The next rehearsal batch closes the documented credential decision/claim lock
gap. The replacement `credential_request_decide` takes the same advisory lock
before the request row lock, refuses decisions for an existing execution, and
keeps the pre-rollout approval contract only with an explicit disabled row.
With execution enabled, a legacy approval is refused: it must enter the claim
protocol. Unclaimed requests can still be rejected, including while another
unrelated execution exists. The function remains service-only and records its
successful decisions through the existing audit function.

Important correction to the earlier risk description: ordinary claims already
set credentials to `approved`, so the old decision function rejected their later
rejection as `not_pending`. Tests did **not** reproduce an ordinary claimed row
becoming rejected. The new guard supplies an explicit reservation boundary and
stable denial, including a concurrency test and exact state-preservation tests
for applying/failed/completed executions.

Actual reproduced defects were: a null completion token bypassed the old SQL
comparison and completed reserved work; a null legacy decision was accepted;
inactive requesters could still authorize legacy approval; an enabled or missing
rollout configuration did not prevent direct legacy approval. Explicit validation
and locked rollout checks now refuse those cases in **rehearsal SQL only**.
The current published database was not modified.

Sixteen added tests bring R03 to 52 passing cases. The concurrent race permits
only `approved|applying` or `rejected|none`; denied decisions leave request and
execution JSON unchanged. Three unit cases cover safe denial mapping and reject
private/unrecognized error strings. Error mapping in the server is updated, but
the hosted handler itself remains untested; the pure helper and local DB are the
verified boundaries. Existing 280 database regressions including U12 and 485 unit
tests pass; three optional live-ingestion tests remain intentionally skipped.

No installed migration, snapshot edit, hosted access/write, publishing or
production deletion occurred. The follow-up below adds a restricted reconciliation
rehearsal; no automatic release, reset-email replay or account deletion is authorized.

## Direct-path containment and reconciliation follow-up

- Shared `identity-mutation.ts` gates create, direct email/password, suspension/
  reactivation and reset mail. Known pre-migration absence or explicit disabled
  configuration retains legacy compatibility; enabled/missing/unreadable config
  never permits a direct Auth fallback. Claimed email/suspension/reset sends must
  positively validate the token, actor, target and exact approved intent via
  service-only `admin_identity_authorize` immediately before mutation.
- Member deletion and destructive create compensation have no Auth deletion
  caller. A partially created account remains for operator review, never cleanup
  deletion. Required session revocation/audit failure does not report success;
  errors no longer claim that nothing changed.
- Rehearsal-only `admin_identity_reconcile` preserves the token and audit history,
  requires two distinct active admins independent of target, requester and
  executor, a nonsecret incident reference and explicit worker-quiescence
  certification. `hold` appends evidence but never unlocks. `completed` requires
  exact confirmed email or active suspension plus no remaining sessions. Password
  reset-mail delivery is unverifiable here and stays held. No Auth mutation,
  account deletion, email replay or automatic retry is performed by reconciliation.
- Evidence is append-only (including TRUNCATE). The RPC is service-only and has
  **no UI/server endpoint**; it cannot be invoked by an ordinary signed-in admin.
  Operator/reviewer ids and a quiescence boolean are operator assertions, not
  cryptographic dual approval or proof a late Worker cannot still run. Before
  enabling: define a signed operational evidence process and prove all workers
  have stopped; without that evidence reconciliation must remain `hold`.
- Verified locally: 70 R03 tests/155 assertions, including the real approval
  component with local RPC read-back; 503 unit tests pass, three optional live
  tests not run; 280 isolated regressions including U12 pass. Those helper/inventory checks are **not hosted-handler/Auth
  end-to-end acceptance**. No hosted session was used.

### Operator procedure (rehearsal, not authorized live execution)

1. Stop new executions; identify the exact request/token and all potentially
   in-flight workers. Do not steal a token, delete rows or replay reset mail.
2. Preserve nonsecret incident evidence outside the app: authorized operator and
   independent reviewer attest the final Auth state and worker quiescence.
3. Read the target Auth state and sessions through the authorized service channel;
   do not include passwords, tokens or email addresses in the evidence reference.
4. Keep `hold` if any result, mail delivery, session or worker state is uncertain.
   Only verified email/suspension may become `completed` in this rehearsal.
5. Read back request/execution/evidence and audit rows. A stale finish cannot
   overwrite completed state; no recovery step authorizes deletion or resend.

### Remaining gaps and safe remediation

See [isolated concurrency verification](archive/r03-concurrency-verification.md) for the
reproduced dispatch/retry/hold/rollout races, one-shot fixes, actual account-flow
boundaries and remaining late-worker/legacy-cutover limitations. These changes
are rehearsal-only and do not establish hosted activation readiness.

| Gap                                          | Required next step before enabling execution                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legacy direct paths and check-then-act races | Shared gate now contains updated callers; create/nonadmin mutations are denied when enabled and deletion is stopped. This is NOT serialization: disabled legacy calls still race role/flag changes; old published callers bypass it. Add durable reservations for supported direct actions and a quiescent old/new cutover before enabling. |
| Partial Auth success or uncertain completion | Restricted service-only reconciliation is tested in rehearsal. Operational dual evidence, late-worker fencing and real hosted Auth/session read-back remain unverified. Password-reset delivery stays held; no automatic unlock or mail replay.                                                                                             |
| Credential decision/execution conflict       | Addressed and tested in rehearsal only: common lock order, reservation denial and enabled-rollout legacy approval refusal. Carry through an approved additive migration/compatible caller rollout; it is not a production fix yet.                                                                                                          |
| Credential execution visibility              | Add protected status/read-back and reconciliation controls for approved/applying/failed credential requests; the legacy list currently displays pending rows only.                                                                                                                                                                          |
| Target state and seven-day window            | Add isolated time-boundary and concurrent target-change coverage across direct and reserved paths; preserve append-only audit rather than editing history to simulate time.                                                                                                                                                                 |
| Reset-link origin                            | Verify canonical origin/trusted host handling in `credentials.server.ts`; test malicious Origin/forwarded host without sending email.                                                                                                                                                                                                       |
| Generated contracts/allowlist                | Add the new exact RPC signatures and generated types only with an approved additive migration; test the combined deployed contract on isolation, not just separate rehearsal suites.                                                                                                                                                        |
| Hosted runtime/Auth acceptance               | Obtain approval for an isolated compatible deployment, then test real server-function auth, MFA/recovery, session invalidation and mail with disposable accounts. No production account probes.                                                                                                                                             |

The browser transport intentionally replaces server-function calls with local
RPCs. Its screenshots and SQL read-back establish the component/DB interaction
only. They do not certify the published Worker or Auth integration. No migration,
hosted write, publishing or production-data deletion was performed here.

## Compatible rollout remains blocked

The published server still contains direct Auth account mutation paths. Applying
the demotion restriction now would break its caller expectations; enabling the
new external execution flag while old direct paths remain would invalidate the
reservation's concurrency guarantee. Publishing is prohibited in the approved
task, so compatible hosted rollout is blocked.

Once a separate compatible-deployment approval exists:

1. Preserve and verify the existing restoration copy and read-only catalog state.
2. Create **one new additive migration** through the approved migration tool.
   Do not edit the snapshot or earlier migrations; do not manually register SQL
   in migration history. Review grants for every added table/function.
3. Deploy all callers with the new contract before enabling external identity
   execution. Re-audit every role, suspension, reactivation and credential path
   so no old Auth mutation can bypass the reservation.
4. Add the explicit new client RPC signatures to the security-definer allowlist
   and regenerate client types via the migration tool; replace generic staged
   client access with generated types. Run old/new compatibility and hosted
   server-function checks in an isolated deployment.
5. Verify email/notification delivery, recovery, MFA/session policy and retries
   with a designated disposable Auth account, not production users.
6. Only then enable `admin_identity_rollout.execution_enabled` with an audited,
   separately authorized action. No ordinary UI control changes this flag.

## Failure reconciliation

Never steal a timed-out claim or release an uncertain reservation automatically.
An Auth request may still be in flight. An authorized operator must determine
the actual account and session state, preserve the claim evidence and audit the
resolution. The restricted rehearsal procedure still needs operational evidence review
and isolated hosted acceptance before external execution is enabled. No account
deletion is authorized by this procedure; any deletion needs separate approval.
