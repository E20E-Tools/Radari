#!/usr/bin/env python3
"""Adds "## VERSION — DATE" to CHANGELOG.md for an automatic release after an upstream sync.

Usage: release-changelog.py VERSION SYNC_PR CHANGES_FILE
CHANGES_FILE holds the upstream commit subjects, one per line; "(#123)" becomes
"(tech-radar-v2#123)" since those numbers are upstream pull requests. Merges and the sync's own
commits are skipped. Called by .github/workflows/auto-release.yml.
"""
import datetime
import pathlib
import re
import sys

version, sync_pr, changes_file = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
log = pathlib.Path("CHANGELOG.md")
text = log.read_text(encoding="utf-8")
if re.search(rf"^## {re.escape(version)} ", text, re.M):
    sys.exit(f"CHANGELOG.md already has {version}")

subjects = []
for line in changes_file.read_text(encoding="utf-8").splitlines():
    line = line.strip()
    if not line or line.lower().startswith(("merge ", "upstream sync")) or line in subjects:
        continue
    subjects.append(line)
items = [re.sub(r"\(#(\d+)\)", r"(tech-radar-v2#\1)", s)[:300] for s in subjects[:25]]
if not items:
    items = [f"Upstream sync #{sync_pr}."]

date = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
entry = f"## {version} — {date}\n\nAutomatic release after upstream sync #{sync_pr}.\n\n"
entry += "".join(f"- [changed] {item}\n" for item in items) + "\n"
head = "# Changelog — Tech Radar self-hosted\n\n"
if not text.startswith(head):
    sys.exit("CHANGELOG.md does not start with the expected title")
log.write_text(head + entry + text[len(head):], encoding="utf-8", newline="\n")
print(f"CHANGELOG.md: {version}, {len(items)} changes")
