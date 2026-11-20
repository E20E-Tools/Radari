## Technical implementation

- Add forward-only changes to the draft’s data structure: missing ledger attribution/provenance, immutable pricing revisions, and warning configuration attached to the existing AI settings. Preserve historical migrations and existing usage rows.
- Keep current atomic reservation and settlement functions authoritative. Bind provider, actual model and price revision on admission; retain the row’s price snapshot even if pricing changes mid-request. Do not count settled cost and its former hold together.
- For multi-call jobs, capture bounded per-call metadata under the existing single reservation when needed for accurate request statistics. Child records are analytics only, never extra budget admissions or an additional source of spend totals.
- Capture trusted provider response identifiers and validated nonnegative USD costs server-side. Record no prompts, response text, credentials or provider URLs containing secrets. Legacy rows retain their existing values without invented provenance.
- Use authenticated server functions with `assertActiveAdmin`, feature registration/guards and database-enforced access. Privileged writes remain service-only; definer functions keep `pg_temp` last; revoke default function execution and grant only intended callers.
- Aggregate in the database with bounded date ranges, grouped-result caps and paginated investigation. Calculate averages with an explicit known-cost denominator; show missing-cost coverage alongside totals. Organization scope represents the existing app-wide budget, not a new team budget.
- Reuse existing charts, PageHeading, shared controls and formula-safe CSV encoding. Pricing updates require validated values and an audit entry; effective dates cannot rewrite past usage.

## Verification and handoff

- Unit tests: token counts, provider attribution, cost provenance, price versions/effective dates, missing cost, aggregation, warnings and safe CSV.
- Isolated database tests: admin/MFA access, denied viewer/editor/guest access, private helpers, pricing audit, historical immutability, concurrent admissions, settlement idempotency and batch reservation accounting.
- Run lint, unit tests, migration validation and isolated database suites. Check the automatically generated typecheck/build results; report any check that could not run.
- Verify signed-in dashboard filtering, pricing update/read-back and CSV download in the draft; check narrow and desktop layouts without calling paid providers.
- Stop with changed files, pending data-structure changes, exact test results and remaining limitations. Accepting the draft later brings its data-structure changes into the app automatically; this draft’s own data never moves into the app. Publishing remains a separate approval.
