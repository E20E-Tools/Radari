#!/bin/sh
# Prints the CHANGELOG.md section of a version (without its heading), for the GitHub Release.
#   selfhost/ci/release-notes.sh 0.1.13
set -eu
v="${1:?usage: release-notes.sh X.Y.Z}"
awk -v h="## $v" '
  index($0, h " ") == 1 || $0 == h { found = 1; next }
  found && /^## / { exit }
  found { print }
  END { if (!found) exit 1 }
' "$(dirname "$0")/../../CHANGELOG.md"
