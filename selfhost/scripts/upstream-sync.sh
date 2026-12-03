#!/bin/sh
# Tech Radar self-hosted: brings in the newest Tech Radar (upstream) code.
#   selfhost/scripts/upstream-sync.sh [upstream-ref]     default: upstream/main
# Creates the branch upstream-sync/<date> from main, merges the upstream ref, then:
#   - points selfhost/db/baseline.json at the migration the upstream schema snapshot contains
#   - removes upstream workflows that target the hosted service (staging smoke test, diagram pull requests)
#   - runs the checks (typecheck, unit tests, build, migration check)
# The app's code is never edited here: self-host code lives in src/selfhost/, selfhost/, deploy/
# and the files listed in docs/en/upstream-sync.md. Open a pull request with the result.
set -eu
cd "$(dirname "$0")/../.."
say() { printf '[sync] %s\n' "$*"; }
die() { say "Error: $*" >&2; exit 1; }

ref="${1:-upstream/main}"
git diff --quiet && git diff --cached --quiet || die "commit or set aside your changes first"
git remote get-url upstream >/dev/null 2>&1 ||
  git remote add upstream https://github.com/E20E-Tools/tech-radar-v2.git
git remote set-url --push upstream DISABLED
git fetch --quiet upstream
git fetch --quiet origin main 2>/dev/null || true

before=$(git rev-parse "$ref")
if git merge-base --is-ancestor "$before" HEAD; then say "already up to date with $ref ($(git rev-parse --short "$before"))"; exit 0; fi

branch="upstream-sync/$(date -u +%Y-%m-%d)"
base=main
git rev-parse --verify --quiet origin/main >/dev/null && base=origin/main
git checkout --quiet -B "$branch" "$base"
say "merging $ref ($(git rev-parse --short "$before")) into $branch"
# Files this repository replaces keep its version (the upstream originals stay in upstream).
OURS="README.md .gitattributes"
# Upstream workflows that reach the hosted service or open pull requests upstream have no place here
# (the diagrams come with each sync; selfhost/scripts/diagrams.py draws the self-host ones).
REMOVED=".github/workflows/staging-smoke.yml .github/workflows/architecture-diagrams.yml"
if ! git merge --no-ff --no-edit -m "Upstream sync: merge $ref ($(git rev-parse --short "$before"))" "$ref"; then
  # Upstream workflows this repository removed stay removed even when upstream edits them.
  for f in $REMOVED; do
    if git diff --name-only --diff-filter=U | grep -qx "$f"; then git rm --quiet -- "$f"; fi
  done
  for f in $OURS; do
    if git diff --name-only --diff-filter=U | grep -qx "$f"; then git checkout --ours -- "$f" && git add -- "$f"; fi
  done
  if [ -z "$(git diff --name-only --diff-filter=U)" ]; then
    git commit --no-edit --quiet
  else
  say "merge conflicts in:"
  git diff --name-only --diff-filter=U | sed 's/^/  /'
  die "resolve them (keep the app's code from upstream, self-host files from this repository), commit, then re-run the checks"
  fi
fi

# The snapshot (supabase/tests/schema-current.sql) contains every migration that existed when it
# was last regenerated; a new installation loads it and then applies the newer migrations.
snap_commit=$(git log -1 --format=%H "$ref" -- supabase/tests/schema-current.sql)
through=$(git ls-tree --name-only "$snap_commit" drizzle/migrations/ | sed 's#.*/##' | grep -oE '^[0-9]{4}' | sort | tail -n 1)
[ -n "$through" ] || die "cannot tell which migration the schema snapshot contains"
node -e '
const fs = require("fs"); const p = "selfhost/db/baseline.json";
const b = JSON.parse(fs.readFileSync(p, "utf8"));
if (b.through !== process.argv[1]) { b.through = process.argv[1]; fs.writeFileSync(p, JSON.stringify(b, null, 2) + "\n"); console.log("[sync] baseline now through migration " + b.through); }
' "$through"

for f in $REMOVED; do
  [ -f "$f" ] && git rm --quiet "$f" && say "removed $f"
done
git add selfhost/db/baseline.json
git diff --cached --quiet || git commit --quiet -m "Upstream sync: baseline through migration $through"

if [ "${SYNC_CHECKS:-1}" = 0 ]; then say "checks skipped (SYNC_CHECKS=0)"; exit 0; fi
say "running checks"
bun install --frozen-lockfile --ignore-scripts >/dev/null
bun run typecheck
bun run test:unit
bun run check:migrations
env -u VERCEL bun run build >/dev/null
say "done: push $branch and open a pull request; then run selfhost/tests/smoke.mjs on a test installation"
