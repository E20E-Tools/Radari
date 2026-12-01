# Unused indexes review (1 Dec 2026, read-only)

Source: `pg_stat_user_indexes` on production (statistics since 13 Nov 2026, 18 days), public schema.

- 35 indexes are not unique, back no constraint and were never scanned in that window: 408 KB in total, none above 16 KB.
- 22 of them cover a foreign key. Dropping them would bring back the "unindexed foreign key" advisor finding and slow deletes on the referenced tables.
- The rest serve pages and jobs that are rare or not used yet: governance (`gov_*`), exit plans, ticket queue, usage discovery, monitoring history (`ops_*`), AI usage analytics, feedback. Their tables are small today, so the planner reads them sequentially; the indexes matter once they grow.
- Unique and primary-key indexes with no scans were left out: they enforce rules, not speed.

Decision: drop none. The space is negligible and every one has a purpose. Look again after a few months of statistics, before dropping any index that still shows zero scans and has no foreign key behind it.
