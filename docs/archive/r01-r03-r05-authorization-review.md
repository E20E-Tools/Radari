# R01 and R03–R05 authorized execution review — 2026-11-01 10:11 UTC request

## Verified this turn

- Read-only live catalog: the platform creator still has one effective global PUBLIC EXECUTE default and public-schema anon/authenticated EXECUTE defaults. R01 operator work is not applied.
- All six existing R01 internal functions deny anon/authenticated EXECUTE and allow service_role. No existing function privileges were changed.
- Live public catalog has no `admin_identity*`, `security_settings*`, `r04*` or confirmation-named functions, and no matching operational tables from the staged candidates. R03–R05 remain uninstalled. Name-pattern inventory was used in addition to preliminary exact-signature probes; the latter alone are not installation proof.
- Fresh disposable tests: R01 75; R03 concurrent workers 7, shared account flow 12, approval/third-admin 71; R05 security settings 23; R04 signup/confirmation races 49. Total **237 pass, 0 fail/skip**. These are focused suites, not a fresh full regression or hosted Auth certification. The R03 approval suite includes real component/local RPC read-back; Auth transport remains a local stand-in.
- No production migration, setting/role/account write, outbound mail/notification, GitHub change or publication performed.

## R01: platform authority, not an application permission

Runbook: `r01-authorized-default-privileges.md`. The operator must review the global future-function impact across managed schemas, preserve existing function ACLs, apply the two default-privilege statements atomically and independently verify the result with a rollback-only probe.

The available project tools do not provide that platform-creator authority. Owner approval cannot grant it. The execution-channel request was forwarded through platform feedback this turn; receipt is not assignment, approval or execution. No privileged role, wrapper RPC or ownership workaround is authorized.

Owner input before execution: approving owner, change window and independent reviewer; platform approval must separately cover global managed-schema compatibility. No passwords or private database credentials are needed or requested.

## R03: unresolved engineering and operational gates

Approval alone is insufficient. Remaining work: durable treatment of legacy/direct account operations, a compatible drain/cutover of old callers, protected credential status read-back, reset-origin checks, combined contracts/allowlist, independent operational evidence and hosted Auth/MFA/session acceptance. PostgreSQL cannot cancel an already-dispatched remote Auth operation. Uncertain requests stay held, with no automatic replay, unlock, mail resend or deletion.

Separate approvals: isolated hosted setup with disposable accounts; later additive live installation/compatible caller rollout; later audited execution-flag activation. Each requires its preceding evidence. Publishing existing code does not install rehearsal SQL or authorize these steps.

## R05 before R04

R05's compatible Settings screen is present, but uses legacy compatibility while the protected functions are absent. Review and test the combined contract before installing R05; preserve current settings, appearance and access. Real MFA/SSO behavior is not established by local SQL tests.

Only after R05 protects security-setting writes may R04's receipt baseline and lifecycle handlers be installed. Verify real hosted invitation/confirmation transitions and a race-safe baseline transaction; do not assign roles to existing accounts or reopen signup. Connect signup controls through R05 only after installed-contract checks.

Separate approvals: isolated hosted setup, reviewed additive installation, and any change to signup/SSO/MFA policy. A second independent admin remains required for protected security-weakening decisions. Identity-provider configuration must be supplied by its owner where applicable.

## Safe next phase

Prepare an isolated draft/setup and combined acceptance specification, then verify actual backend isolation before any draft migration or account creation. Draft creation supports a parallel code version; the creation tool does not itself certify copied Auth/provider settings or backend isolation. Stop if independent backend identity cannot be established. Use synthetic records only; request the actual designated test email before any delivery. Do not accept the draft, publish, migrate production or activate account execution/signup without a later explicit decision.

Current blocker list remains open: platform operator authority (R01); unfinished operational/engineering safeguards (R03); verified isolated hosted setup and actual Auth/MFA evidence (R03–R05); reviewed installation/activation approvals. No background work is assumed after this turn.

## Approved phase — draft isolation gate result

After plan approval, created the separate code draft `R03–R05 isolated authorization` with an explicit instruction to stop before migrations/accounts if isolation cannot be established. The creation tool explicitly reports **the project's live database; draft data changes affect the live app**. Therefore this draft is NOT an isolated hosted test backend and must not run migrations, account mutations or Auth acceptance against it. The prompt permits read-only/local review but forbids backend writes under this condition. Do not describe it as an isolated database, assume backend cloning, or accept/publish it.

The hosted execution phase is blocked on a genuinely separate approved test backend/project, not just a code draft. Existing local disposable SQL tests remain valid within their documented scope. Owner input is needed to designate/authorize a separate test project with synthetic data only; hosted signup/MFA/mail/session acceptance cannot be completed in the shared draft. No project-wide restore/export or copied production account data was requested or performed.
