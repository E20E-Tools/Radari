# R01 — authorized default EXECUTE procedure

## Status and boundary

### Approval/execution recheck — 2026-10-31 11:41:23 UTC

No approval record, operator response or execution confirmation is available through the project's tools; the feedback receipt is not approval. Approval status is therefore **unverified**, not rejected or approved.

Read-only live catalog evidence confirms the requested change is **not applied**: no explicit global function-default ACL exists for the platform creator, so the effective global ACL still includes one PUBLIC EXECUTE grant; public-schema defaults retain two EXECUTE grants for anon/authenticated. All six existing R01 internal functions still deny EXECUTE to anon/authenticated and allow service_role.

Re-ran `bun scripts/db-test.ts src/lib/rls.db.test.ts`: **73 passed, zero failures or skips, 137 assertions**. The rollback-only operator rehearsal, actual user-call denials, explicit signature allowlist, RLS helpers and credential/recovery/weekly/ring-move notification continuity passed on the disposable database. This run did not include U12 and does not establish live operator execution. Only this document and the roadmap changed; no migration, live write, publishing or production data deletion occurred. R01 remains blocked on authorized execution evidence and the documented independent verification.

### Coordination result — 2026-10-31, requested at 11:38 UTC

The owner's execution request was submitted through the available platform feedback channel, asking for routing to the authorized operator with the approval and verification controls below. The channel confirmed receipt only: it supplied no operator assignment, approval, execution confirmation or tracking identifier. Therefore platform execution remains pending; no background execution is assumed.

The isolated verification was re-run after submission: **73 passed, zero failures or skips, 137 assertions**. It confirms the rollback-only operator rehearsal, user-call denials and service continuity in the disposable database only. No live ACL change, publishing or production data deletion occurred.

### Live status recheck — 2026-10-31 11:39:44 UTC

Read-only catalog verification shows the requested final state has **not been applied**: two explicit public-schema default EXECUTE grants remain (anon and authenticated), and the creator still inherits global PUBLIC EXECUTE through PostgreSQL's default ACL. This establishes the database state, not whether a team member has reviewed the request. No operator response or execution evidence is available through the feedback channel.

The isolated verification was re-run: **73 passed, zero failures or skips, 137 assertions**. The result is a local rehearsal only; the platform execution item remains open. No publishing, deletion or live write was performed.

Migration 0038 already makes the six R01 internal functions service-only and makes functions created by `postgres` private by default. The platform-managed creator still has permissive defaults. This document is a runbook, **not an applied migration or a claim that the platform defaults are fixed**.

Only an authorized platform database operator acting as `supabase_admin`, or an operator already authorized to manage that role's defaults, may perform the remaining step. Project administrators must not obtain role membership, change role ownership, install privileged event triggers, or use existing definer functions to bypass this boundary. No credentials should be requested, stored, or included in the change record.

## Operator procedure

### Approval path and required dependency

Project owner → platform change approval → authorized database operator → independent verification → close the R01 platform-default item.

The missing dependency is **a platform-authorized execution channel with authority over the creator's default ACLs**, not another application endpoint or a new secret. No such channel is currently available through this project's tools. Owner approval alone does not grant that database authority; do not repeatedly retry the rejected migration or add a privileged RPC to simulate it.

The approval record must identify:

- The approving project owner, authorized operator, reviewer and change window.
- The exact two statements below and the global future-function impact, including managed-schema compatibility approval.
- The before/after ACL evidence, existing-function ACL baseline and rollback-only probe results.
- A rollback decision owned by the operator: restore captured default ACLs only if necessary; never delete data or widen existing function access.
- Explicit exclusions: no publishing, data deletion, role elevation, existing RPC grant changes or unrelated repairs.

If approval or operator authority is missing, status is **blocked on platform execution**, not complete. After authorized execution, read-only live evidence must be attached; an isolated rehearsal alone cannot close this item.

1. Record approval and use a new platform-authorized change record. Do not edit migration 0038 or publish the application.
2. Capture the existing default ACLs and existing function ACLs with read-only catalog queries. Check all schemas' defaults for this creator before execution.
3. Review the global-default impact: PostgreSQL grants PUBLIC EXECUTE implicitly at the global level. A schema-local REVOKE cannot subtract a global grant. The global REVOKE below affects **future functions created by this role in any schema**, not existing functions. The platform operator must verify that managed-schema creation explicitly grants required access, or preserve reviewed schema-local grants. If that impact cannot be approved, stop; do not substitute an ineffective schema-only fix.
4. In the authorized session, apply the following grant-only statements as one atomic operation through the platform's authorized change mechanism:

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
```

These statements neither remove data nor alter existing function bodies or grants. Do not revoke the existing RLS helpers (`has_role`, `is_active_admin`, `can_edit_items`, `is_role_holder`, `is_not_suspended`). Future client RPCs and service helpers need explicit grants in their own migrations.

5. Verify global and public-schema ACLs no longer grant EXECUTE to PUBLIC, anon or authenticated:

```sql
SELECT d.defaclnamespace::regnamespace AS schema,
       a.grantee::regrole AS grantee, a.privilege_type
FROM pg_default_acl d
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
WHERE d.defaclrole = 'supabase_admin'::regrole
  AND d.defaclobjtype = 'f'
  AND d.defaclnamespace IN (0, 'public'::regnamespace)
  AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)
  AND a.privilege_type = 'EXECUTE';
```

Expected: zero rows. Also compare existing function ACLs with the captured baseline; they must remain unchanged.

6. In a separate **rollback-only authorized transaction**, create a harmless public integer-returning probe as that creator; assert anon/authenticated have no EXECUTE and actual calls fail with SQLSTATE 42501. Grant EXECUTE to service_role explicitly and confirm its call returns the expected integer. Roll back the probe; never leave it on production.
7. Run `bun scripts/db-test.ts` on the disposable database, including U12 and the R01 signature allowlist, six-function ACL/denial checks, RLS helper grants and notification continuity checks. Record the authorized execution and live read-only verification separately from isolated results.

## Until the operator step is verified

### Automated verification rehearsal

`bun scripts/db-test.ts src/lib/rls.db.test.ts` runs the operator SQL against the disposable database inside a rolled-back transaction. Its local test owner is authorized to manage the synthetic platform creator; this is not a production privilege workaround. The test creates a harmless probe as that creator, verifies actual anon/authenticated calls fail, explicitly grants service access, checks its result and rolls everything back. The following baseline test verifies the original platform defaults are still present in the isolated fixture.

The live acceptance gate remains separate: authorized operator execution, zero inappropriate global/public default grants, unchanged existing function ACLs, rollback-only live probe and passing isolated tests. The SQL catalog query above only checks explicit ACLs; the actual probe also catches PostgreSQL's implicit global PUBLIC EXECUTE.

Keep R01's platform-default item open. All app functions must remain `postgres`-owned; CI checks this boundary. The catalog allowlist catches newly exposed authenticated definer functions, and explicit ACL tests keep all six R01 helpers inaccessible to users, including admins using a normal authenticated connection. Service operations and owner-executed triggers remain allowed. Neither CI nor this runbook changes platform defaults.
