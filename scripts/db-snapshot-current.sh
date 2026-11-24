#!/usr/bin/env bash
# Refreshes the current-schema snapshot (structure only) and its reference rows from a database
# that has every migration applied — normally a local throwaway database, never one with company data.
# Usage: bun run test:db:current:snapshot -h <host> -p <port> -U <user> -d <db>
set -euo pipefail
dir="$(dirname "$0")/../supabase/tests"
tmp="$(mktemp)"; ref="$(mktemp)"
trap 'rm -f "$tmp" "$ref"' EXIT
pg_dump --schema-only --no-owner -n public "$@" \
  | grep -v '^\\restrict\|^\\unrestrict\|^CREATE SCHEMA public;\|sandbox_exec' > "$tmp"
args=()
for t in feature_registry governance_policy gov_settings perm_groups perm_group_quadrants perm_services \
  integration_connectors ops_services request_tracking_settings evaluation_reminder_settings \
  dependency_monitor_settings tech_feedback_settings ai_trends_state public_holidays \
  admin_identity_rollout; do args+=(-t "public.$t"); done
{ echo "-- Reference rows the migrations insert (system settings, registry, built-in groups). No company data."
  pg_dump --data-only --no-owner --inserts "${args[@]}" "$@" \
    | grep -v '^\\restrict\|^\\unrestrict\|^--\|^$\|^SET \|^SELECT pg_catalog'; } > "$ref"
mv "$tmp" "$dir/schema-current.sql"; mv "$ref" "$dir/reference-data.sql"
echo "wrote $dir/schema-current.sql and $dir/reference-data.sql"
