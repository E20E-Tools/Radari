# AI Cost Monitoring and Analytics

## Scope

Add an admin-only **AI Cost Analytics** view within **Settings → AI**, with aggregated CSV reports in the existing **Settings → Reports** section. Preserve Security, Governance, existing providers, the emerald theme, and all AI safeguards.

This work stays in the current isolated draft. No publishing, deployment, production data changes, or external AI calls for testing.

## Existing architecture and important limits

- Reuse the existing AI usage ledger, pricing snapshots, admission checks, reservations, and settlement. Do not create another budget mechanism.
- Existing records do not reliably identify historical providers or distinguish provider-reported cost from token-calculated cost. Preserve those records and label missing provenance **Legacy / unknown basis**; never infer history from current settings.
- **Actual** means a reliably reported USD cost from a supported provider response, not an invoice-confirmed payment. Other priced usage is **Estimated**; unpriced usage stays **Unknown**, not zero.
- Financial access is active-admin-only with the existing MFA requirement. Security viewers do not gain financial access.

## Deliverables

1. Provider/model attribution, request identifiers, timings, status, token counts and cost provenance, recorded through the existing server-side AI paths.
2. Dashboard totals, provider/model comparisons, daily/weekly/monthly trends, successful/failed requests, average known cost, and unknown-usage coverage.
3. Filters for provider, model, dates, user, organization scope and status, with bounded pagination and accessible chart tables.
4. Versioned input/output pricing with effective dates and audited admin updates.
5. Existing budget limits, settled consumption, pending holds, remaining budget, and configurable warning thresholds initially set to 70%, 85% and 95%.
6. Safe aggregated CSV exports in Reports, tests and an exact verification report.
