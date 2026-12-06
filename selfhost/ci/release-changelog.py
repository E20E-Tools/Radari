#!/usr/bin/env python3
"""Adds "## VERSION — DATE" to CHANGELOG.md for an automatic release.

Usage: release-changelog.py VERSION INTRO CHANGES_FILE [--upstream]
INTRO is the entry's first sentence (what the release follows). CHANGES_FILE holds commit
subjects, one per line. With --upstream they are tech-radar-v2 commits, so "(#123)" becomes
"(tech-radar-v2#123)"; otherwise the numbers are this repository's pull requests and stay as
they are. Merges, sync commits and earlier release commits are skipped.
Called by .github/workflows/auto-release.yml.
"""
import datetime
import pathlib
import re
import sys

args = [a for a in sys.argv[1:] if a != "--upstream"]
upstream = "--upstream" in sys.argv[1:]
version, intro, changes_file = args[0], args[1].strip(), pathlib.Path(args[2])
log = pathlib.Path("CHANGELOG.md")
text = log.read_text(encoding="utf-8")
if re.search(rf"^## {re.escape(version)} ", text, re.M):
    sys.exit(f"CHANGELOG.md already has {version}")

skip = ("merge ", "upstream sync", "release ")
subjects = []
for line in changes_file.read_text(encoding="utf-8").splitlines():
    line = line.strip()
    if not line or line.lower().startswith(skip) or line in subjects:
        continue
    subjects.append(line)
if upstream:
    subjects = [re.sub(r"\(#(\d+)\)", r"(tech-radar-v2#\1)", s) for s in subjects]
items = [s[:300] for s in subjects[:25]]
if len(subjects) > 25:
    items.append(f"{len(subjects) - 25} more changes; see the commit history.")
if not items:
    items = [intro.rstrip(".") + "."]

date = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
entry = f"## {version} — {date}\n\n{intro}\n\n"
entry += "".join(f"- [changed] {item}\n" for item in items) + "\n"
head = "# Changelog — Tech Radar self-hosted\n\n"
if not text.startswith(head):
    sys.exit("CHANGELOG.md does not start with the expected title")
log.write_text(head + entry + text[len(head):], encoding="utf-8", newline="\n")
print(f"CHANGELOG.md: {version}, {len(items)} changes")
