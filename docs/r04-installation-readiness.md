# R04 staged installation and acceptance checklist

## Status: not installable or enabled yet

The authoritative SQL candidate remains `supabase/tests/r04-signup-confirmation.sql`.
It is loaded only by explicitly selected disposable tests. It is **not** registered
in the migration journal or applied to the shared backend. The database migration
tool applies immediately; invoking it would violate this task's no-activation
boundary. Do not manually insert a staged candidate into applied migration history.

## Ordered handoff

1. Review the candidate's added private confirmation receipts and service-only
   policy resolver. Confirm explicit grants, RLS, safe search paths and no role
   assignment during installation. Its additive receipt baseline stores existing
   confirmed user IDs only; no email, password or role is copied or changed.
2. Before installing, protect the security-setting write path under R05. A normal
   appearance/settings save must not open signup or change authentication policy.
   Opening signup needs independently reviewed administrative authorization and
   the existing reason/MFA safeguards. This task does not implement R05.
3. Verify `auth.users.invited_at` and actual insert/confirmation transitions in an
   approved isolated hosted deployment with disposable accounts. The local fixture
   is not a substitute for real provider behavior, MFA, sessions or email delivery.
4. Review a compatible installation transaction. Prevent Auth lifecycle and policy
   writes racing with creation of the confirmation baseline and new triggers.
   Existing insert trigger must continue to call the updated handler. No current
   roles are changed; baseline receipts protect revoked/no-role confirmed accounts.
5. Prepare a **new additive migration** using the reviewed SQL through the managed
   migration tool only once installation is separately allowed. Do not edit old
   migrations, generated clients/types, Auth-owned columns or Auth configuration.
6. Only after installed contract verification, connect the three signup-mode
   controls through the protected R05 path; preserve appearance/navigation.
7. Perform isolated hosted acceptance: unconfirmed signup, confirmation, invitation,
   exact-domain/invalid-domain behavior, suspended account, existing role, revoked
   role, concurrent confirmation/policy update, provider delivery/session failures.
8. Leave activation and publishing stopped until an explicit compatible rollout.

## Semantics to preserve

Eligibility is evaluated once on first email confirmation. A rejected or revoked
account is not automatically reinstated by clearing/reconfirming email, changing
email or opening signup later. Deliberate role grants remain separate existing
administrative operations. No account deletion or automatic role re-enablement.

Concurrent policy updates and confirmation serialize on the settings row: a
confirmation queued behind a writer reads its committed policy, while a writer
queued behind the confirmed decision cannot retroactively change the granted role.
This does not claim serialization of all R03 external account operations or prevent
service operators bypassing reviewed write protocols.
