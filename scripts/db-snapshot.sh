#!/usr/bin/env bash
# Refreshes the structure-only (no data) snapshot used by the throwaway test database.
set -euo pipefail
out="$(dirname "$0")/../supabase/tests/schema.sql"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
# Dump to a temp file first so a failed connection never wipes the existing snapshot.
pg_dump --schema-only --no-owner -n public "$@" \
  | grep -v '^\\restrict\|^\\unrestrict\|^CREATE SCHEMA public;\|sandbox_exec' > "$tmp"
mv "$tmp" "$out"
echo "wrote $out"
