# Unused indexes review (1 Dec 2026, read-only)

Source: `pg_stat_user_indexes` on production (statistics since 13 Nov 2026, 18 days), public schema.

- 35 indexes are not unique, back no constraint and were never scanned in that window: 408 KB in total, none above 16 KB.
- 22 of them cover a foreign key. Dropping them would bring back the "unindexed foreign key" advisor finding and slow deletes on the referenced tables.
- The rest serve pages and jobs that are rare or not used yet: governance (`gov_*`), exit plans, ticket queue, usage discovery, monitoring history (`ops_*`), AI usage analytics, feedback. Their tables are small today, so the planner reads them sequentially; the indexes matter once they grow.
- Unique and primary-key indexes with no scans were left out: they enforce rules, not speed.

Decision: drop none. The space is negligible and every one has a purpose. Look again after a few months of statistics, before dropping any index that still shows zero scans and has no foreign key behind it.

## Recheck later on 1 Dec 2026 (after 0165 and 0166)

The advisor now lists 37 (was 35); 424 KB in total, none above 16 KB, every table under 130 rows.

- **The 2 new entries are the indexes 0165 created today:** `request_comments_parent_id_idx` and `usage_aliases_item_id_idx`. Both cover a foreign key and are hours old, so zero scans is expected. Keep.
- **24 cover a foreign key** (the 22 above plus those 2). Keep for the same reason as before.
- **13 do not cover a foreign key.** Each matches a query the app runs:
  - `technology_requests_stage`: overdue-request checks on `stage` / `stage_due_at`.
  - `radar_events_created_idx`: newest-first history.
  - `ai_usage_analytics_idx` and `ai_suggestions_period_idx`: AI usage reports and monthly suggestions.
  - `ops_error_groups_last_seen_idx` and `ops_incidents_started_idx`: monitoring lists.
  - `tech_feedback_*`: feedback lists and per-voter limits.
  - `ticket_queue_*`, `usage_findings_package_idx`, `exit_plan_events_plan` and `lifecycle_licence_notice_queue_pending_idx`: features switched on recently, with empty tables.
    On tables this small the planner reads the table directly, which is why the scan counts are zero.

Decision unchanged: drop none. Recheck in March 2027 with three months of statistics. By then, drop only an index with zero scans, no foreign key behind it, and a table large enough for the planner to choose an index. Dropping one is a database change that needs owner approval.
