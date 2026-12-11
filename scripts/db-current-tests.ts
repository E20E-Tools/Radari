// Shared by both DB runners: these files run on today's schema (test:db:current) and are
// therefore skipped by the older snapshot suite (test:db).
/**
 * Long browser files that CI runs as their own jobs (named by the key); with
 * RADAR_CI_SPLIT_DESKTOP=1 the "current" job leaves them out. The UI gate (~30 min) moved here on
 * 11 Dec 2026: with it, "current" took 36-41 minutes against a 40-minute limit.
 */
export const DESKTOP_BROWSER_TESTS = {
  "desktop-settings": "src/lib/settings-shell-audit-browser.db.test.ts",
  "quarterly-pdf": "src/lib/quarterly-pdf-browser.db.test.ts",
  "ui-quality": "src/lib/ui-quality-browser.db.test.ts",
} as const;

/** Tests that run on the current schema. Add a file here once it targets the current model. */

export const CURRENT_TESTS = [
  "src/lib/adopt-flow.db.test.ts",
  "src/lib/adopt-request-notify.db.test.ts",
  "src/lib/backup-restore-drill.db.test.ts",
  "src/lib/adopt-security-recheck.db.test.ts",
  "src/lib/escalation-cleanup.db.test.ts",
  "src/lib/public-holidays.db.test.ts",
  "src/lib/request-sla-freeze.db.test.ts",
  "src/lib/history-cap.db.test.ts",
  "src/lib/request-stage-entered.db.test.ts",
  "src/lib/job-alerts.db.test.ts",
  "src/lib/feature-controls.db.test.ts",
  // R03 admin approval (installed 0146, execution off).
  "src/lib/admin-action-approval.db.test.ts",
  // Staged lifecycle data (drizzle/migrations/0152_lifecycle_data.sql), rehearsed in a rolled-back transaction.
  "src/lib/lifecycle-data.db.test.ts",
  "src/lib/identity-concurrency.db.test.ts",
  "src/lib/identity-account-flow.db.test.ts",
  // Staged committee service grants (drizzle/migrations/0147_perm_committee_services.sql) need today's
  // governance functions, which the older snapshot lacks.
  "src/lib/perm-committee-services.db.test.ts",
  // Staged ticketing connector and chat bot (drizzle/migrations/0149_ticketing_chat_integrations.sql).
  "src/lib/ticketing-chat.db.test.ts",
  // Staged quarterly report schedule (drizzle/migrations/0153_quarterly_report_schedule.sql).
  "src/lib/quarterly-report-schedule.db.test.ts",
  DESKTOP_BROWSER_TESTS["quarterly-pdf"],
  DESKTOP_BROWSER_TESTS["desktop-settings"],
  // Architecture snapshots (0167, applied 2026-12-03), as installed in the snapshot; rolled back.
  "src/lib/architecture-snapshots.db.test.ts",
  // Architecture drift notice (0168, applied 2026-12-03), as installed in the snapshot; rolled back.
  "src/lib/architecture-drift-notice.db.test.ts",
  // UI quality gate: key pages in light, dark and phone (see docs/agents/testing.md).
  "src/lib/ui-quality-browser.db.test.ts",
  // Older suites that also hold on today's schema (checked 21 Nov 2026).
  "src/lib/admin-bootstrap.db.test.ts",
  "src/lib/ai-protection.db.test.ts",
  "src/lib/dependency-monitoring.db.test.ts",
  "src/lib/direct-radar-writes.db.test.ts",
  "src/lib/ops-monitoring.db.test.ts",
  "src/lib/public-allowlist.db.test.ts",
  "src/lib/r10-least-privilege.db.test.ts",
  "src/lib/r11-role-privacy.db.test.ts",
  "src/lib/r24-retention.db.test.ts",
  "src/lib/requests-rebuild.db.test.ts",
  "src/lib/retention-alignment.db.test.ts",
  "src/lib/roles.db.test.ts",
  "src/lib/security-audit.db.test.ts",
  "src/lib/security-settings.db.test.ts",
  "src/lib/teams-read-boundary.db.test.ts",
  "src/lib/webhook-enqueue-gate.db.test.ts",
  // Staged tracked exit plans: uses technology_metadata_allowed, which only today's schema has.
  "src/lib/exit-plan-tracking.db.test.ts",
  // Staged usage discovery rehearsal (drizzle/migrations/0151_usage_discovery.sql, not applied).
  "src/lib/usage-discovery.db.test.ts",
  // Staged AI architecture assistant switches (supabase/pending), rehearsed in a rolled-back transaction.
  "src/lib/ai-architecture-assistants.db.test.ts",
  // AI report/dashboard builder: switches plus the ai_dashboard_panels table (migration 0156).
  "src/lib/ai-view-builder.db.test.ts",
  // Its browser acceptance (Linux disposable database + isolated app, like ui-quality-browser).
  "src/lib/ai-view-builder-browser.db.test.ts",
  // The snapshot includes migrations up to 0168 (refreshed 2026-12-06). Files below whose migration is
  // idempotent still re-apply it (twice) to prove that; the others check the installed state.
  // Committee vote lock (0158, review M2), installed: two real sessions.
  "src/lib/gov-vote-lock.db.test.ts",
  // Request comments (0163) and reply notice (0164), re-applied idempotently, rolled back.
  "src/lib/request-comments.db.test.ts",
  // Trends-late notice once per late period (0162), re-applied idempotently, rolled back.
  "src/lib/trends-late-notice.db.test.ts",
  // Held licence-notice queue (0159, review M3), re-applied idempotently.
  "src/lib/lifecycle-licence-queue.db.test.ts",
  // Per-person pins for shared AI panels (0160, review L5), re-applied idempotently.
  "src/lib/ai-panel-pins.db.test.ts",
  // Least-privilege follow-up to 0148 (0161), re-applied idempotently.
  "src/lib/revoke-extra-table-privileges.db.test.ts",
  // Merge of duplicate permissive read policies (0166), installed: same reads as before the merge, rolled back.
  "src/lib/merge-read-policies.db.test.ts",
];
