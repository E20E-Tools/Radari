# R04 signup confirmation rehearsal

## Boundary

Local disposable PostgreSQL only. No hosted reads/writes, auth configuration,
activation, publication, migration installation or existing account changes.
`supabase/tests/r04-signup-confirmation.sql` is a rehearsal, not a migration.
The ordinary regression runner excludes this changed signup model.

## Rules rehearsed

- Unconfirmed emails never receive automatic roles, including in open mode.
- Open and exact-domain modes grant viewer on first email confirmation.
- Invite-only trusts only the Auth-owned `invited_at` field, never user metadata.
- Absent mode defaults to allowed domains when a nonempty array exists, otherwise
  invitation-only. Missing settings and invalid explicit modes fail closed.
- Existing roles are preserved; a private first-confirmation receipt prevents
  cleared/reconfirmed or changed email from recreating a revoked automatic role.
  Existing confirmed accounts get only a receipt baseline, never new roles.
- Suspended accounts receive no automatic role; existing admin roles and suspension
  remain intact, with active-admin access denied.
- Missing/malformed settings, null/invalid mode and mixed-type domain lists deny
  eligibility without aborting email confirmation.
- Confirmation and policy writes share a settings-row lock; real overlapping
  connections verify both lock orders and duplicate confirmation.
- Internal helpers remain service-only; trigger functions use `pg_temp` last.

## Repeatable verification

```sh
bun run test:db src/lib/signup-confirmation.db.test.ts
bun run test:db src/lib/signup-confirmation.db.test.ts src/lib/signup-concurrency.db.test.ts
bun run test:db
```

The fixture adds `invited_at` only to the local Auth stand-in. The runner enforces
the disposable marker, Unix socket and TCP-disabled database. Each test transaction
rolls back. No hosted sessions, credentials, provider calls or mail are involved.

## Results

Before correction, expanded coverage reproduced **8 failures / 17 passes**:
five malformed whole-settings values bypassed denial for invitations, explicit null
mode fell back to allowed domains, a mixed-type domain list was accepted and
clearing confirmation restored a revoked viewer role.

Final rerun: **49 R04 tests passed**, zero failed/skipped, **68 assertions**, including
three overlapping-session cases and three installation-baseline checks. Fresh
unchanged-model regression: **280 passed**, zero failed/skipped, **570 assertions**,
including U12. Total: **329 isolated tests**, zero failures/skips. Edited ESLint passed.

The initial installation-baseline fixture accidentally inherited the legacy open
signup rule and already had a viewer before R04 installation. The fixture now uses
the existing domain restriction to establish a genuine preexisting no-role account;
no role deletion/cleanup is used to manufacture that baseline.

Concurrency cases clone separate local databases, use an explicit transaction
barrier and observe the second connection waiting on a PostgreSQL lock before
releasing the first. Final role, receipt, confirmation and policy values read back
from each isolated database. The successful regression run also exercises U12's
real isolated browser flow. R04 itself does not claim hosted/browser signup acceptance.

## Remaining ordered work and blockers

1. R04 is **not fully complete**: actual isolated hosted invitation/confirmation
   acceptance is unavailable. The locally simulated Auth invitation marker is not
   evidence of hosted settings, signup availability or email delivery.
2. Signup mode controls and an additive migration are intentionally not connected
   to the shared backend yet. R05 must first protect security settings from ordinary
   settings writes, validate reasons and independently review opening registration.
   Adding a live selector now would imply enforcement by SQL that is not installed.
   Ordered installation/contract/acceptance handoff: `docs/r04-installation-readiness.md`.
3. A compatible rollout must preserve current-account roles and explicitly account
   for the legacy open-registration behavior. No automatic hosted default changes.
4. R03 still needs durable direct-operation serialization, independently evidenced
   worker drain and real isolated Auth/mail/session acceptance; no activation.
5. R01 platform authority, R20 sender domain, R23 approved repository connection and
   R24 destructive scheduling remain external/approval blockers. No per-step
   confirmation is requested for safe local implementation or tests.
