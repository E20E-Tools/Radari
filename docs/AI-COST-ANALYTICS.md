# AI financial analytics

## Accounting definitions

- Actual means validated, provider-reported USD usage cost, **not an invoice or cash payment**.
- Estimated means cost calculated from token counts and the admission-time price snapshot. Missing token usage is estimated and flagged independently.
- Unknown means no defensible cost is available; NULL is never converted into a zero cost.
- Legacy rows retain their recorded cost but have unknown provenance and provider. No historical costs are recomputed from today's prices.
- A budgeted job is one ledger row. Multi-call reviews keep one reservation and settlement; provider call counts and available request IDs are attached to that row, not counted as additional spending rows. Child-call costs are not separately itemized.

## Scope and safety

The application has one existing organization budget, not multi-organization billing. The monthly budget always represents the current UTC month; report date filters affect the investigation, not the budget window. Reserved holds are displayed separately from settled spend. The existing atomic committed-spend calculation counts each once.

Admission snapshots bind immutable price revisions; edits add audited versions, leaving historical usage unchanged. Unpriced models are refused when a dollar limit applies and otherwise retain unknown cost. Future effective prices apply only once effective. Pricing is per model as in the existing reservation system, not independently per provider/model pair.

Financial reads and pricing/threshold changes require active-admin access, the existing session/MFA policy, and the AI feature gate, including direct database calls. Security viewers receive no financial access. Usage settlement and attribution are service-only. Reports exports additionally require the Reports activity feature and record an audit event.

Only accounting metadata is retained: provider/model, account UUID, timestamps, status, tokens, latency and bounded sanitized provider request IDs. No prompts, response bodies, email addresses or secrets are added. CSV uses the common formula-safe encoder.

## Bounds and warnings

Reports allow at most 366 days, pages of 100 rows and offsets up to 10,000. Group results are bounded at 400; exports refuse truncated groups rather than silently omit data. Dates are UTC with an exclusive upper boundary. Warning thresholds default to 70%, 85%, 95% and use committed spend, including pending holds. Warnings are in-app only; no automatic emails or jobs are introduced.

## Verification limitations

The local draft browser cannot authenticate because the existing production CSP excludes the generated draft proxy hostname, which also contains an underscore rejected by CSP source grammar. Authentication and CSP were not weakened to bypass this. Dashboard end-to-end visual verification remains blocked until the platform provides a compatible preview connection. Database and unit checks verify financial rules independently.
