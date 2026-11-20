# Request workspace candidate — not activated

The full-field request UI is gated by `request_workspace_access().installed`. Absent candidate RPCs preserve the current request workspace. All writes are feature/auth guarded; no hosted migration or permission change is included.

## Implemented locally

- Complete new/change draft, controlled license, protected Cybersecurity field, request reason and optional existing AI opinion.
- Visible request list, status/department/search filters, admin/security review panels, request statistics and formula-safe CSV export.
- Disposable SQL rehearsal: trusted request-only department grants, version checks, revoked-requester checks, baseline technology revision, admin-first Adopt review, explicit Cybersecurity grant, same authorized admin approvals, non-Adopt automatic apply, approval invalidation on edit, legacy apply denial and audit records.
- Existing request history and legacy admin review remain available; direct radar permissions are unchanged.

## Must finish before activation

- Private non-admin Cybersecurity application now derives the locked approved request and uses an exact transaction-bound OLD/NEW capability. No impersonation or direct-edit role changes. Independent static review found no blocking issue in this path; isolated SQL and real UI Adopt approval passed.
- Protected department/security delegation and conditional Permission Matrix entries are implemented locally; browser delegation acceptance remains pending.
- Full browser new/edit save, cancel, failure retention, admin edit/approve/info/reject, scoped report exports and six-theme desktop/mobile acceptance.
- Saved-edit read-back failure was a test race against the temporary “Saving…” label; waiting for the editor to unmount fixes synchronization. Final isolated run: 15 SQL cases + 1 browser test pass. Browser covers all visible field edits, Strategy Objective, cancel, save/reload/reopen, reports on desktop/phone, and admin/editor/department/security role flows including existing-item move and two-stage Adopt apply.
- Owner/same-department edits, parallel revisions, versioned replies/attachments, canonical ownership/review-date projection and private cross-user eligibility checks need further verification. Revocation, invalidation, duplicate apply, legacy submit retirement and admin delegation now have isolated tests.
- Private capability, item key allowlisting/base merge and first approval revision preservation implemented. Same-person separately authorized approvals remain permitted as explicitly approved by the user. Further canonical ownership/review projection and comprehensive reply/attachment/concurrency coverage remain before promotion.
- Preview-only new/edit/status email content and audience tests implemented; no dispatch call sites. Sender domain remains unconfigured and no actual test recipient is supplied; setup and integration remain blocked. Do not send or queue live notices.
- Convert only the approved and fully tested candidate into a new forward-only migration after separate approval. Preserve baseline historic data and direct-edit policies.

No publication, scheduling, paid AI or hosted data writes occurred during local preparation. Passing a small subset of tests is not rollout readiness.
