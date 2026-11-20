# Technology policy — ACTIVE on the live database (migration 0088_technology_policy, 2026-11-06)

The candidate SQL is `supabase/tests/technology-policy-rehearsal.sql`, loaded only by explicitly selecting `src/lib/technology-policy.db.test.ts` in the disposable runner. It is not a hosted migration. No historical data is seeded or converted. The Settings permission section reports pending activation while its RPC is absent.

## License classification proposal (read-only inventory, 2026-11-05)

| Existing license | Technologies                                                                                                                  | Proposed category                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Apache-2.0       | Apache Iceberg, Apache Kafka, Argo CD, Backstage, Dagger, dbt, Docker, Falco, Istio, Keycloak, MLflow, Sigstore Cosign, Trivy | Opensource — confirm exact product/version, notably Docker product vs engine and dbt edition                  |
| MIT              | Jenkins, LangChain                                                                                                            | Opensource                                                                                                    |
| AGPL-3.0         | Grafana, Renovate                                                                                                             | Opensource — confirm product/edition                                                                          |
| Proprietary      | AWS Lambda, VMware vSphere                                                                                                    | Commercial — confirm applicable contract                                                                      |
| BUSL-1.1         | HashiCorp Vault, HashiCorp Nomad, Terraform                                                                                   | Needs review: source-available license is not automatically open source or proof of a paid commercial license |
| SSPL             | MongoDB 4.x                                                                                                                   | Needs review: confirm exact version/distribution and contract                                                 |
| N/A              | SHA-1 & TLS 1.0/1.1                                                                                                           | Needs review: protocols/algorithms are not a licensed product; no guessed category                            |

No stored license was changed. The two categories cannot fully describe source-available licenses or unlicensed standards without a human decision.

## Historical prerequisites

All 24 inspected technologies have no stewardship owner account, no recorded `create` change event, and no completed-review date. This does not prove they were never created/reviewed; the available records do not establish those facts. Do not substitute `updated_at`, the candidate installation date, importer identity or free-text Owner for missing evidence.

## Candidate implementation and verification (2026-11-05)

- Ordinary adds record authenticated creator/owner and database date; imports and historical restores never infer missing provenance. Access state survives delete/re-add. Explicit quadrant guards cover item-table transitions including imports/request/committee writes.
- Existing mutation RPC remains the UI path; a private base retains validation/CAS/audit for staff, while owners/security-only delegates use a guarded changed-field patch. No broad can_edit_items changes.
- Protected private transaction-bound completion receipts prevent alternate stewardship writes from fabricating a completed review. Completion, extension, stewardship and assessment schedules enforce calendar-month limits. Existing dates/licenses remain unchanged.
- Technology edit buttons and review actions use item capabilities; matrix reconciles default broad descriptions at display time. Ownership assignment is admin-only and synchronizes existing stewardship ownership. Legacy historical ownership is never inferred.
- 36 candidate database tests pass; 8 real editor save/cancel/read-back flows pass (admin, scoped Modify, owner and cybersecurity-only delegate at 1280px/390px); title Owner & Department inspected in detail/editor screenshots. 879+88 unit tests and 393 baseline disposable permission tests pass. Preview build reports OK.
- Candidate browser uses synthetic auth and local HTTP stand-in backed by real SQL/RLS, blocks nonlocal traffic. No hosted writes, grants, migrations, notifications, AI requests or publication.

## Remaining activation gates and unverified cases

- Review final forward migration and obtain separate hosted-application approval. Rehearsal SQL is intentionally NOT a migration or automatically applied.
- Approve legacy license classification, provide trustworthy missing historic provenance, and review explicit quadrant assignments before activation.
- Full admin permission-management UI round-trips, historical restore/replace compatibility and request/committee application under the candidate need further scenario coverage; do not claim production readiness yet.
- Hosted Auth/MFA/SSO acceptance and real-account save/read-back intentionally not performed because preview shares production.

## Activation (2026-11-06)

Applied live after 36 policy + 398 database + unit tests passed. Owner decisions: existing licence values left unchanged (each item picks Commercial/Opensource on next licence edit); missing review baselines fail safely; editors without assigned sections lose metadata editing until an admin assigns sections.
