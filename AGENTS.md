# Agent instruction index

- Subdirectories have their own AGENTS.md; read before changing files there.
- Read the relevant topic below before editing; specialised rules live there, not in this index.
- Adoption uses one home-only Radix tour and private reminder RPCs with a separate delivery hold; see [integration rules](docs/agents/integrations.md). Why: entry/auth stays unobstructed and scheduling cannot bypass activation approval.
- Preserve authorization, features, branding and production data; no publishing or hosted changes without owner approval. See [operations](docs/OPERATIONS.md).
- Database process and protected mutation paths: [database rules](docs/agents/database.md).
- Authentication, authorization, credentials, CSP and monitoring: [security rules](docs/agents/security.md).
- Provider calls, AI budgets and assistant lifecycle: [AI rules](docs/agents/ai.md).
- Feature registration, prerequisites and outage handling: [feature rules](docs/agents/features.md).
- Tests, network isolation and quality commands: [testing rules](docs/agents/testing.md).
- Home visual/font acceptance runs in its own disposable DB alongside lifecycle acceptance; preserve pixel thresholds and CDP glyph checks. Why: lifecycle repairs must not remove active visual/font coverage.
- Settings, drafts, navigation and saved appearance: [Settings rules](docs/agents/settings-appearance.md).
- Radar geometry, styles and relationships: [radar rules](docs/agents/radar.md).
- Accessible shared English-only (LTR) UI, details and reports: [interface rules](docs/agents/interface.md).
- Requests, assessments and committee: [workflow rules](docs/agents/requests-committee.md).
- APIs, notifications, webhooks and dependencies: [integration rules](docs/agents/integrations.md).

## Operational references

- Tabs detect a newer build only by comparing the bundled build ID with `/version.json` (focus, ≤10-minute visible poll, failed server calls) and show a dismissible notice; never auto-reload. Why: server-function IDs change on publish, so stale tabs must be told to reload without losing work.

- All app emails and app-triggered Auth recovery delivery pass through the central server sender recipient policy; public recovery is rate-limited and reveals no recipient state. Why: one Auth Admin metadata check protects every app delivery path without affecting in-app notices.

- Public uptime checks use projected anonymous reads, a two-second deadline, and a fifteen-second per-worker result cache with concurrent coalescing. Why: external monitors need a minimal status without generating unbounded database traffic.

- Review scheduling uses the radar item's date as canonical and stewardship as a transactional mirror; sync rehearsals run on their own disposable database. Why: preserve existing displayed dates and prevent cross-suite schema contamination.

- Each batch/review gets a short dated [changelog](docs/CHANGELOG.md) entry; its detailed record goes to docs/archive/, and owner-gated work stays in [open items](docs/OPEN-ITEMS.md). Why: agents read one short history and one gate list instead of every report.

- [Operations](docs/OPERATIONS.md), [deployment](docs/DEPLOYMENT.md), [security audit](docs/SECURITY-AUDIT.md).
- [Outbound HTTP](docs/OUTBOUND-HTTP.md), [E2E security](docs/E2E-SECURITY.md), [data cleanup](docs/DATA-CLEANUP.md).
- [Dependency audit](docs/DEPENDENCY-AUDIT.md), [dependency monitoring](docs/DEPENDENCY-MONITORING.md).
- [Home builder](docs/HOME-BUILDER.md), [changelog](docs/CHANGELOG.md), [open items](docs/OPEN-ITEMS.md).
- [Archive index](docs/archive/README.md): historical evidence only; never activation authority.
